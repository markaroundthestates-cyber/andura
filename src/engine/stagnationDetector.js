// ══ STAGNATION DETECTOR — Saptamani consecutive de stagnare ══════════════
// Grupeaza logurile pe saptamani ISO, calculeaza 1RM mediu per saptamana,
// si numara cate saptamani consecutive nu au progresat.

import { brzycki1RM } from './weaknessDetector.js';
import { isoWeek } from '../util/isoWeek.js';
import { isAssisted } from './dp/assistedLift.js';
import { loggedNameMatchesCI } from './dp/logIdentity.js';
import { withoutFinishers } from './dp/finishers.js';
import { withoutShortRest } from './dp/shortRest.js';
import { enteredStackTop } from '../config/weights.js';
import { isEnabled } from '../util/featureFlags.js';

/**
 * @typedef {Object} StagnationLog
 * @property {string} [ex]
 * @property {number} [w]
 * @property {number | string} [reps]
 * @property {number} [ts]
 * @property {string} [date]
 */

/**
 * Calculeaza 1RM mediu pentru logs date (un singur exercitiu).
 * @param {Array<StagnationLog>} logs
 */
function avg1RM(logs) {
  const orms = /** @type {number[]} */ (logs
    .map((l) => brzycki1RM(l.w, typeof l.reps === 'string' ? parseInt(l.reps, 10) : l.reps))
    .filter((v) => typeof v === 'number' && v > 0));
  if (orms.length === 0) return null;
  return orms.reduce((a, b) => a + b, 0) / orms.length;
}

/**
 * Grupeaza logurile unui exercitiu pe saptamani si calculeaza 1RM mediu/saptamana.
 * @param {string} exerciseName
 * @param {Array<StagnationLog>} logs
 * @returns {Array<{ week: string, avg1RM: number }>} cronologic
 */
export function weeklyProgression(exerciseName, logs) {
  if (isAssisted(exerciseName)) return []; // less help over the weeks would read as a decline
  /** @type {Map<string, Array<StagnationLog>>} */
  const byWeek = new Map();
  // Phase-2b read-side: match rows by CANONICAL identity, not the raw display name.
  // Without this a renamed lift's old-named rows (logs are append-only history) fall
  // out of the window → a false "no progression" right after a rename — the same
  // stranding bug getLogs fixed. Unknown/already-canonical query → case-insensitive
  // exact match (byte-identical to the prior behavior).
  const matches = loggedNameMatchesCI(exerciseName);
  for (const log of logs) {
    if (!matches(log.ex)) continue;
    const ts = log.ts ?? (log.date ? new Date(log.date).getTime() : null);
    if (!ts) continue;
    const week = isoWeek(ts);
    if (!byWeek.has(week)) byWeek.set(week, []);
    byWeek.get(week)?.push(log);
  }

  return /** @type {Array<{ week: string, avg1RM: number }>} */ ([...byWeek.entries()]
    // Same-shape 'YYYY-Www' keys order by code point exactly as by localeCompare, which
    // on Android Hermes is a JNI collator call per comparison (~500 per compose).
    .sort((a, b) => (a[0].length === b[0].length ? (a[0] < b[0] ? -1 : 1) : a[0].localeCompare(b[0])))
    .map(([week, wLogs]) => ({ week, avg1RM: avg1RM(wLogs) }))
    .filter((w) => w.avg1RM !== null));
}

/**
 * dp_stack_top_v1 — his newest session has a set of 12+ on the last pin of the stack he entered:
 * the load cannot rise, and the estimate above does not read more than 12 reps.
 * @param {string} exerciseName @param {Array<StagnationLog>} logs
 */
function fullAtStackTop(exerciseName, logs) {
  const top = isEnabled('dp_stack_top_v1') ? enteredStackTop(exerciseName) : 0;
  if (!(top > 0)) return false;
  const matches = loggedNameMatchesCI(exerciseName);
  const mine = logs.filter((l) => matches(l.ex) && Number(l.ts) > 0);
  const day = new Date(Math.max(...mine.map((l) => Number(l.ts)))).toDateString();
  return mine.some((l) => new Date(Number(l.ts)).toDateString() === day
    && Math.abs(Number(l.w) - top) <= 0.25 && parseInt(String(l.reps), 10) >= 12);
}

/**
 * Numara saptamanile consecutive de stagnare la final de serie.
 * Stagnare = crestere < 1% fata de saptamana precedenta.
 * @param {string} exerciseName
 * @param {Array<StagnationLog>} logs
 * @returns {{ stagnationWeeks: number, progression: Array<{ week: string, avg1RM: number }> }}
 */
export function detectStagnation(exerciseName, logs) {
  logs = withoutFinishers(logs);
  const found = stagnationOf(weeklyProgression(exerciseName, logs));
  if (found.stagnationWeeks && fullAtStackTop(exerciseName, logs)) return { ...found, stagnationWeeks: 0 };
  // dp_short_rest_v1 — a week is not flat because he rushed a rest (dp/shortRest.js).
  const rested = withoutShortRest(logs);
  if (rested === logs || !found.stagnationWeeks) return found;
  const calm = stagnationOf(weeklyProgression(exerciseName, rested));
  return calm.stagnationWeeks < found.stagnationWeeks ? calm : found;
}

/** @param {Array<{ week: string, avg1RM: number }>} progression @returns {{ stagnationWeeks: number, progression: Array<{ week: string, avg1RM: number }> }} */
function stagnationOf(progression) {
  if (progression.length < 2) return { stagnationWeeks: 0, progression };

  let consecutive = 0;
  // Walk backwards from latest week
  for (let i = progression.length - 1; i >= 1; i--) {
    const cur = progression[i];
    const prev = progression[i - 1];
    if (!cur || !prev || prev.avg1RM === 0) break;
    const change = (cur.avg1RM - prev.avg1RM) / prev.avg1RM;
    if (change < 0.01) {
      consecutive++;
    } else {
      break;
    }
  }

  return { stagnationWeeks: consecutive, progression };
}

/**
 * Gaseste numarul maxim de saptamani de stagnare across all exercises.
 * @param {Array<StagnationLog>} logs
 * @returns {{ maxStagnationWeeks: number, byExercise: Record<string, number> }}
 */
export function detectGlobalStagnation(logs) {
  if (!logs || logs.length === 0) return { maxStagnationWeeks: 0, byExercise: {} };

  const exercises = /** @type {string[]} */ ([...new Set(logs.map((l) => l.ex).filter(Boolean))]);
  /** @type {Record<string, number>} */
  const byExercise = {};
  let maxStagnationWeeks = 0;
  const byName = groupRowsByName(logs);

  for (const ex of exercises) {
    const { stagnationWeeks } = detectStagnation(ex, rowsMatchingName(ex, logs, byName));
    byExercise[ex] = stagnationWeeks;
    if (stagnationWeeks > maxStagnationWeeks) maxStagnationWeeks = stagnationWeeks;
  }

  return { maxStagnationWeeks, byExercise };
}

// Perf (2026-12-19, A13): a row's match depends on its stored name alone, so each lift
// reads only the rows stored under the names it matches instead of scanning the whole
// log once per lift (detectGlobalStagnation, DP's stagnation memo). Same rows, same order.

/**
 * Rows grouped by their stored name (`l.ex`), each group in the log's order.
 * @param {ReadonlyArray<StagnationLog>} logs
 * @returns {Map<string|undefined, Array<StagnationLog>>}
 */
export function groupRowsByName(logs) {
  /** @type {Map<string|undefined, Array<StagnationLog>>} */
  const groups = new Map();
  for (const l of logs) {
    let g = groups.get(l.ex);
    if (!g) { g = []; groups.set(l.ex, g); }
    g.push(l);
  }
  return groups;
}

/**
 * The rows of `logs` that weeklyProgression keeps for `exerciseName`, in the log's order.
 * @param {string} exerciseName
 * @param {ReadonlyArray<StagnationLog>} logs
 * @param {Map<string|undefined, Array<StagnationLog>>} groups groupRowsByName(logs)
 * @returns {Array<StagnationLog>}
 */
export function rowsMatchingName(exerciseName, logs, groups) {
  const matches = loggedNameMatchesCI(exerciseName);
  /** @type {Array<StagnationLog>|null} */
  let hit = null;
  for (const [name, rows] of groups) {
    if (!matches(name)) continue;
    // Several stored names for one lift (a rename / an alias): keep the log's order.
    if (hit) return logs.filter((l) => matches(l.ex));
    hit = rows;
  }
  return hit ?? [];
}
