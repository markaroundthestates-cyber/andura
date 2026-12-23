// ══ FIRST BACK SET — one lighter set on the day he comes back (dp_first_back_set_v1) ═════
// After three weeks off (DP._returnDeload) the load is already lowered and one set trimmed, but
// a main lift still opened on its working load. One of its sets becomes a lighter one at the
// start, with the reps that keep kg x reps where it was: the comeback gets no longer and no
// lighter. Only from three sets up: of two, both stay working sets, the load is cut already.
// The day's first lift has its warm-up ramp and keeps it. That set is not read back: it is no
// habit and no strength.

import { isEnabled } from '../../util/featureFlags.js';

/** Lighter by about a tenth, on a real pin; a coarse stack may give up to this much less. */
const LIGHTER = 0.9;
const LEAST = 0.7;
const MORE_REPS = 3;
const MIN_SETS = 3;
/** DP.RETURN_GAP_MIN_WEEKS. */
const GAP_MS = 21 * 86400000;

/**
 * @param {number} kg today's working load @param {number} reps
 * @param {(kg: number) => number} prev one pin down
 * @returns {{kg: number, reps: number}|null} null = no fitting lighter load
 */
export function firstBackSet(kg, reps, prev) {
  if (!isEnabled('dp_first_back_set_v1') || !(kg > 0) || !(reps > 0)) return null;
  let to = kg;
  do {
    const down = prev(to);
    if (!(down > 0 && down < to)) break;
    to = down;
  } while (to > kg * LIGHTER + 1e-9);
  if (!(to < kg) || to < kg * LEAST) return null;
  return { kg: to, reps: Math.min(reps + MORE_REPS, Math.ceil((kg * reps) / to)) };
}

/**
 * The planned lift with its lighter first set, or as it was, without the mark, when it gets none.
 * @template {{ sets: number, targetKg: number, targetReps: number, setTargets?: ReadonlyArray<{kg: number, reps: number}>, firstBack?: true }} T
 * @param {T} ex marked `firstBack`, on its final sets @param {(kg: number) => number} prev @param {boolean} ramped it has the warm-up ramp
 * @returns {T}
 */
export function openLighter(ex, prev, ramped) {
  const first = !ramped && ex.sets >= MIN_SETS ? firstBackSet(ex.targetKg, ex.targetReps, prev) : null;
  if (!first) {
    const { firstBack: _mark, ...plain } = ex;
    return /** @type {T} */ (/** @type {unknown} */ (plain));
  }
  return ex.setTargets
    ? { ...ex, setTargets: [first, ...ex.setTargets.slice(0, ex.sets - 1)] }
    : { ...ex, openKg: first.kg, openReps: first.reps };
}

/**
 * Is `rows[i]` that set: the first one after the break, asked lighter than the next and done as
 * asked? @param {ReadonlyArray<any>} rows one lift's rows, newest first @param {number} i @returns {boolean}
 */
export function isFirstBackSet(rows, i) {
  const l = rows[i], next = rows[i - 1], before = rows[i + 1];
  return !!next && !!before && Number(l.ts) - Number(before.ts) >= GAP_MS
    && l.session === next.session && Number(l.rk) < Number(next.rk) && Number(l.w) <= Number(l.rk) + 0.01
    && Number(l.w) < Number(next.w) && isEnabled('dp_first_back_set_v1');
}
