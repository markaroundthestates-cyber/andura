// ══ ZERO TRY — "I could not do even one" (dp_zero_reps_v1, founder 2026-12-22) ════════
// A load he could not lift once is not a set: it never enters the session history or the
// `logs` rows, so nothing that counts, sums or imitates logged reps can ever see it. It is
// kept here, apart, only as evidence that the load was too heavy.
// dp-zero-tries = { [engineName]: [ { ts, kg, g? } ] } newest first; synced like the
// quarantine ledger.

import { DB } from '../../db.js';
import { isEnabled } from '../../util/featureFlags.js';
import { now as clockNow } from '../clock.js';
import { repsReachedAt } from './followRecent.js';
import { scopedGymId } from './gymProfile.js';

export const ZERO_TRIES_KEY = 'dp-zero-tries';
const MAX_PER_EX = 10;
/** The failed load stays out this long, unless his sets earn it earlier (as dp/failedLoad.js). */
const WINDOW_MS = 45 * 86400000;
/** This many reps at the load answer the failed try. */
const DONE_REPS = 4;
/** Estimated reps that make the load worth trying again. */
const READY_REPS = 5;
const SESSION_MS = 3 * 3600000;

/** @typedef {{ts: number, kg: number, g?: string}} ZeroTry */

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;

/** @returns {Record<string, ZeroTry[]>} */
function all() {
  const raw = DB.get(ZERO_TRIES_KEY);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { .../** @type {any} */ (raw) } : {};
}

/** @param {string} ex @param {number} kg @param {number} ts */
export function recordZeroTry(ex, kg, ts) {
  if (!ex || !(kg > 0)) return;
  const map = all();
  const gym = scopedGymId();
  map[ex] = [{ ts, kg, ...(gym ? { g: gym } : {}) }, ...(Array.isArray(map[ex]) ? map[ex] : [])].slice(0, MAX_PER_EX);
  DB.set(ZERO_TRIES_KEY, map);
}

/** Stands for the load where his body is the load: only that he could not do one counts. */
export const BODY_KG = 0.01;

/** Drop the tries `gone` picks (a mistyped 0, a deleted session). @param {(t: ZeroTry, ex: string) => boolean} gone */
export function dropZeroTries(gone) {
  const map = all();
  let changed = false;
  for (const ex of Object.keys(map)) {
    const kept = (Array.isArray(map[ex]) ? map[ex] : []).filter((x) => !gone(x, ex));
    if (kept.length === map[ex]?.length) continue;
    changed = true;
    if (kept.length) map[ex] = kept;
    else delete map[ex];
  }
  if (changed) DB.set(ZERO_TRIES_KEY, map);
}

/** When he last could not do one rep with only his body, 0 = never. @param {string} ex @returns {number} */
export function bodyZeroAt(ex) {
  const list = isEnabled('dp_zero_reps_v1') ? all()[ex] : null;
  return (Array.isArray(list) ? list : []).reduce((at, x) => (x?.kg === BODY_KG ? Math.max(at, Number(x.ts) || 0) : at), 0);
}

/** This lift's tries at this gym, newest first (none with the flag off). @param {string} ex @returns {ZeroTry[]} */
export function zeroTries(ex) {
  if (!isEnabled('dp_zero_reps_v1')) return [];
  const list = all()[ex];
  const gym = scopedGymId();
  return (Array.isArray(list) ? list : []).filter((x) => Number(x?.kg) > BODY_KG && Number(x.ts) > 0 && !(gym && x.g && x.g !== gym));
}

/**
 * The load to try right after a zero: his one-rep best is under `kg`, so the load that best
 * would carry for `reps` with two to spare, on a real pin, at least one below.
 * @param {number} kg @param {number} reps @param {(kg: number) => number} prev one pin down
 * @returns {number} `kg` itself on the lightest pin
 */
export function lighterAfterZero(kg, reps, prev) {
  const able = kg / (1 + (Math.max(1, reps) + 2) / 30);
  let to = kg;
  do {
    const down = prev(to);
    if (!(down > 0 && down < to)) break;
    to = down;
  } while (to > able);
  return to;
}

/**
 * The lightest load he could not lift once and has not answered yet: enough reps there later,
 * or just before it (then he was only tired), answer the try.
 * @param {ReadonlyArray<any>} rows SET rows of the lift @param {ReadonlyArray<ZeroTry>} tries @param {number} now
 * @param {boolean} [help] an assisted lift: the kg is help, so less of it is the harder load (dp/assistedLift.js)
 * @returns {ZeroTry | undefined}
 */
export function openZero(rows, tries, now, help = false) {
  const asHard = (/** @type {number} */ w, /** @type {number} */ kg) => (help ? w <= kg + 0.25 : w >= kg - 0.25);
  const answered = (/** @type {ZeroTry} */ z) => rows.some((l) => asHard(Number(l.w), z.kg) && repsOf(l) >= DONE_REPS && Number(l.ts) > z.ts - SESSION_MS);
  return tries.filter((z) => now - z.ts <= WINDOW_MS && !answered(z)).sort((a, b) => (help ? b.kg - a.kg : a.kg - b.kg))[0];
}

/**
 * The lightest load of the ladder, when he could not lift even that one: nothing lighter is
 * left to offer, only an easier exercise. @returns {number} 0 when there is a lighter load
 * @param {ReadonlyArray<any>} rows @param {ReadonlyArray<ZeroTry>} tries @param {number} now @param {(kg: number) => number} prev
 */
export function zeroAtLightest(rows, tries, now, prev) {
  const kg = openZero(rows, tries, now)?.kg ?? 0;
  const down = kg > 0 ? prev(kg) : 0;
  return down > 0 && down < kg ? 0 : kg;
}

/**
 * Next session: a load he could not lift once does not come back until his sets since then say
 * he can do a real set there.
 * @param {ReadonlyArray<any>} rows SET rows of the lift @param {number} kg the load about to be prescribed
 * @param {ReadonlyArray<ZeroTry>} tries
 * @param {{ now: number, rMin: number, rMax: number, rirOf: (rpe: number) => number, prev: (kg: number) => number }} o
 * @returns {{ kg: number, reps: number, failedKg: number } | null} null → prescribe `kg`
 */
export function holdBelowZero(rows, kg, tries, { now, rMin, rMax, rirOf, prev }) {
  const live = openZero(rows, tries, now);
  if (!live || kg < live.kg - 0.25) return null;
  const since = rows.filter((l) => Number(l.ts) > live.ts && Number(l.w) > 0 && repsOf(l) > 0);
  if (!since.length) {
    const to = lighterAfterZero(live.kg, rMin, prev);
    return to < kg ? { kg: to, reps: rMin, failedKg: live.kg } : null;
  }
  const max = Math.max(...since.map((l) => Number(l.w) * (1 + (repsOf(l) + rirOf(Number(l.rpe) || 7)) / 30)));
  const repsAt = (/** @type {number} */ w) => 30 * (max / w - 1);
  if (repsAt(kg) >= Math.min(READY_REPS, rMin)) return null;
  let to = kg;
  while (to >= live.kg - 0.25 || repsAt(to) < rMin) {
    const down = prev(to);
    if (!(down > 0 && down < to)) break;
    to = down;
  }
  if (!(to < kg)) return null;
  const reps = Math.max(rMin, Math.min(rMax, repsReachedAt(since, to) + 1, Math.floor(repsAt(to))));
  return { kg: to, reps, failedKg: live.kg };
}

/** holdBelowZero onto the recommendation. @param {any} result @param {ZeroTry[]} tries @param {() => Array<any>} rows @param {Parameters<typeof holdBelowZero>[3]} o */
export function holdAfterZero(result, tries, rows, o) {
  const hold = tries.length ? holdBelowZero(rows(), result.kg, tries, o) : null;
  if (!hold) return;
  Object.assign(result, {
    kg: hold.kg, repsTarget: hold.reps, status: 'CONSOLIDATE', statusColor: 'var(--accent)', statusLabel: '🟡 Consolidam',
    progressionNote: `${hold.failedKg} kg a fost prea greu · ramanem la ${hold.kg} kg si tintim ${hold.reps} reps.`,
  });
}

/** The seed of a lift with no logged set yet, below a load he could not lift once. @param {string} ex @param {number} kg @param {number} reps @param {(kg: number) => number} prev @returns {number} */
export function startBelowZero(ex, kg, reps, prev) {
  const o = { now: clockNow(), rMin: reps, rMax: reps, rirOf: () => 0, prev };
  return holdBelowZero([], kg, zeroTries(ex), o)?.kg ?? kg;
}
