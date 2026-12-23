// ══ TOO HEAVY AT THE BOTTOM (dp_bottom_rung_swap_v1, founder 2026-12-22) ═════════
// When the lightest load of a machine is still too heavy, there is nothing left to ease to:
// the plan kept the lift and asked for the 4-5 reps he managed, session after session. After
// two such sessions in a row the plan names an easier lift of the same movement in that slot
// (same sets), one whose own lightest load his strength does reach. Three sessions when the
// ladder shows a lighter load he keeps passing on (`rk`, the load offered): his machine
// starts higher than the app thinks. The lift returns to the pool after RETRY_DAYS.

import { EXERCISE_METADATA, getExerciseMetadata } from '../exerciseLibrary.js';
import { getChainSubstitutes } from '../exerciseChains.js';
import { getSimilarityMultiplier } from '../exerciseMapping.js';
import { movementKey } from '../sessionBuilder.js';
import { tierSelectScore } from '../exerciseTierRank.js';
import { consensusScore } from '../exerciseConsensus.js';
import { isEnabled } from '../../util/featureFlags.js';
import { classifyPattern, transferCompatibleLifts } from './ceiling.js';
import { lightLiftTransfer } from './populationPrior.js';
import { sharesScale } from './movementLoad.js';
import { matchedLogs } from './logIdentity.js';
import { isAssisted } from './assistedLift.js';
import { getPrevWeightGym } from '../../config/weights.js';

const RETRY_DAYS = 45;
const BOTTOM_SESSIONS = 2;
const PASSED_SESSIONS = 3;
/** Reps over the floor the easier lift must allow at its lightest load. */
const ROOM_REPS = 2;

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;
const atOrAbove = (/** @type {number} */ a, /** @type {number} */ b) => a >= b - 1e-9;

/**
 * His estimated max on a lift whose lightest load beat him in the last sessions, else 0. PURE.
 * @param {ReadonlyArray<any>} rows newest-first SET rows of the lift
 * @param {{ now: number, minReps: number, prev: (kg: number) => number }} o
 */
export function stuckAtBottom(rows, { now, minReps, prev }) {
  /** @type {Map<unknown, any[]>} */
  const byDay = new Map();
  for (const l of rows) {
    if (l.dl === true || l.calibration === true || !(repsOf(l) > 0) || !(now - Number(l.ts) <= RETRY_DAYS * 86400000)) continue;
    const key = l.session ?? new Date(Number(l.ts)).toDateString();
    if (!byDay.has(key) && byDay.size === PASSED_SESSIONS) break;
    (byDay.get(key) ?? byDay.set(key, []).get(key))?.push(l);
  }
  const sessions = [...byDay.values()];
  const kg = Number(sessions[0]?.[0]?.w);
  if (!(kg > 0)) return 0;
  // Every set on that same load, under the reps, and not because he stopped early.
  const missed = (/** @type {any[]} */ s) => s.every((l) => Math.abs(Number(l.w) - kg) <= 0.25 && repsOf(l) < minReps)
    && s.some((l) => l.rpe == null || Number(l.rpe) >= 8.5);
  const passed = (/** @type {any[]} */ s) => s.some((l) => Number(l.rk) > 0 && Number(l.rk) < kg - 0.25);
  const bottom = atOrAbove(prev(kg), kg);
  const need = bottom ? BOTTOM_SESSIONS : PASSED_SESSIONS;
  const last = sessions.slice(0, need);
  if (last.length < need || !last.every((s) => missed(s) && (bottom || passed(s)))) return 0;
  return kg * (1 + Math.max(...last.flat().map(repsOf)) / 30);
}

/** Lightest load on the ladder of `name` (walked down from above any bottom). @param {string} name */
export function lightest(name) {
  let w = 60;
  for (let i = 0; i < 80; i++) {
    const p = getPrevWeightGym(w, name);
    if (!(p > 0 && p < w)) break;
    w = p;
  }
  return w;
}

/**
 * The easier lifts of the same movement, best first.
 * @param {string} name @param {number} max his estimated max on it
 * @param {{ minReps: (name: string) => number, allowed: (name: string) => boolean }} o
 */
export function easierThan(name, max, { minReps, allowed }) {
  const meta = getExerciseMetadata(name);
  const chain = getChainSubstitutes(name);
  const move = movementKey(name, meta, true);
  const quality = isEnabled('dp_lift_scores_v1') ? consensusScore : (/** @type {string} */ n) => tierSelectScore(n, {});
  const rank = (/** @type {string} */ n) => {
    const i = chain.indexOf(n);
    return i < 0 ? chain.length : i;
  };
  return Object.entries(EXERCISE_METADATA).filter(([n, m]) => {
    if (n === name || m.status !== 'CORE_AUTO' || m.tier !== meta.tier || m.muscle_target_primary !== meta.muscle_target_primary) return false;
    if (m.equipment_type === 'bodyweight' || m.equipment_type === 'band' || isAssisted(n)) return false;
    if (!chain.includes(n) && movementKey(n, m, true) !== move) return false;
    if (!transferCompatibleLifts(n, name) || !sharesScale(n, name) || !allowed(n)) return false;
    const ratio = getSimilarityMultiplier(n, name, (x) => getExerciseMetadata(x)?.equipment_type, (x) => classifyPattern(x))
      * lightLiftTransfer(n, name);
    const can = (max * ratio) / (1 + (minReps(n) + ROOM_REPS) / 30);
    return atOrAbove(can, lightest(n));
  }).map(([n]) => n).sort((a, b) => rank(a) - rank(b) || quality(b) - quality(a) || a.localeCompare(b));
}

/**
 * Swap each lift stuck at its lightest load for an easier one of the same movement; the slot
 * keeps its sets. `easierOf` names the lift it replaces. Same array when nothing is stuck.
 * @template {{name: string}} T
 * @param {ReadonlyArray<T>} exercises
 * @param {{ now: number, minReps: (name: string) => number, allowed: (name: string) => boolean }} o
 * @returns {ReadonlyArray<T & {easierOf?: string}>}
 */
export function onEasierLifts(exercises, { now, minReps, allowed }) {
  const taken = new Set(exercises.map((e) => e.name));
  /** @type {ReadonlyArray<T & {easierOf?: string}>} */
  let out = exercises;
  exercises.forEach((e, i) => {
    const type = getExerciseMetadata(e.name)?.equipment_type;
    if (!type || type === 'bodyweight' || type === 'band' || isAssisted(e.name)) return;
    const max = stuckAtBottom(matchedLogs(e.name) ?? [], { now, minReps: minReps(e.name), prev: (kg) => getPrevWeightGym(kg, e.name) });
    if (!(max > 0)) return;
    const easier = easierThan(e.name, max, { minReps, allowed: (n) => !taken.has(n) && allowed(n) })[0];
    if (!easier) return;
    taken.add(easier);
    out = out.map((x, j) => (j === i ? { ...x, name: easier, easierOf: e.name } : x));
  });
  return out;
}
