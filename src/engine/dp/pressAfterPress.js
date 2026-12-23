// ══ PRESS AFTER PRESS — dp_press_after_press_v1 ═════════════════
// Founder 2026-12-23: the incline is too heavy only because it comes after the flat bench,
// the shoulder press sometimes too, after both. The relative pre-fatigue (preFatigue.js)
// takes 1.2 % per extra set. Whichever press comes after other pressing now starts one step
// lighter, UNTIL a load was lifted there after the same work: from then on it is not cut
// again, it only climbs one step at a time from it.
//
// ONE reduction with the relative rule: the step is counted from the load before that rule,
// the larger of the two cuts holds.
//
// PURE given the rows + the ladder passed in (no dp.js import → no cycle).

import { getExerciseMetadata } from '../exerciseLibrary.js';
import { isEnabled } from '../../util/featureFlags.js';
import { getNextWeightGym, getPrevWeightGym } from '../../config/weights.js';
import { PREFATIGUE_CAP, fatiguedReps, priorWorkOn, referencePrior, sessionsOf } from './preFatigue.js';

/** Sessions older than this say nothing about the load he holds there now. */
const LEARNED_DAYS = 42;
/** One set more or less before the lift is the same work. */
const SAME_WORK_SETS = 1;
/** On a stack where one step is a bigger cut than any fatigue asks for: about two reps instead. */
const COARSE_STEP_CUT = 0.06;

const FLY = /\bfly\b|pec deck|crossover|pullover/i;
/** A chest or overhead press. @param {string} name @returns {boolean} */
export function isPress(name) {
  const group = getExerciseMetadata(name)?.muscle_target_primary;
  return group === 'piept' ? !FLY.test(name) : group === 'umeri' && /press/i.test(name);
}

/** @typedef {{ prev: (kg: number) => number, next: (kg: number) => number, nowMs: number }} Rack */
/** @typedef {ReadonlyArray<{name?: string, sets?: number}>} Prior */

/** The pressing done before the lift, in its own weighted sets. @param {string} ex @param {Prior} prior */
const pressing = (ex, prior) => priorWorkOn(ex, prior.filter((p) => isPress(p.name ?? '')));

/** The heavier of his last two sessions of the lift (one can be a bad day), 0 when there is none.
 *  @param {string} ex @param {ReadonlyArray<any>} rows @param {number} nowMs
 *  @param {(before: number) => boolean} [counts] by the pressing done before it */
function lately(ex, rows, nowMs, counts = () => true) {
  return Math.max(0, ...sessionsOf(ex, rows)
    .filter((s) => !s.dl && nowMs - s.ts <= LEARNED_DAYS * 86400000 && counts(pressing(ex, s.prior)))
    .slice(0, 2).map((s) => s.top));
}

/**
 * Mutates the recommendation of a press that follows other presses.
 * @param {any} result @param {string} ex
 * @param {Prior|undefined} prior what comes before it today
 * @param {ReadonlyArray<any>} rows all log rows @param {Rack} rack
 */
export function lightenPressAfterPress(result, ex, prior, rows, rack) {
  if (!(result.kg > 0) || !isPress(ex)) return;
  const work = pressing(ex, prior ?? []);
  // Never done: its first load is priced elsewhere, from the reps asked (fewer reps = more kg).
  if (!(work > 0) || sessionsOf(ex, rows).length === 0) return;
  const learned = lately(ex, rows, rack.nowMs, (before) => before > 0 && before >= work - SAME_WORK_SETS);
  const from = Number(result.preFatigueKgBefore ?? result.kg);
  const to = Math.max(rack.prev(from), learned > 0 ? rack.next(learned) : 0);
  if (!(to > 0) || to >= result.kg) return;
  result.pressAfterPress = true;
  const reps = Number(result.preFatigueRepsBefore ?? result.repsTarget);
  if (learned === 0 && (from - to) / from > PREFATIGUE_CAP) {
    const fewer = Math.min(Number(result.repsTarget), fatiguedReps({ preFatigueReps: COARSE_STEP_CUT }, reps));
    if (fewer < reps) result.preFatigueRepsBefore = reps;
    result.repsTarget = fewer;
    return;
  }
  // The lighter load is the whole reduction: reps the relative rule took off come back.
  result.repsTarget = reps;
  delete result.preFatigueRepsBefore;
  result.preFatigueKgBefore = from;
  result.kg = to;
}

/**
 * dp_incline_first_v1 — a press with clearly less pressing before it than in its last session
 * (the incline now opens the day) is fresh: at most one step above what he did lately.
 * @param {any} result @param {string} ex @param {Prior|undefined} prior
 * @param {ReadonlyArray<any>} rows @param {Rack} rack
 */
export function limitFreshPress(result, ex, prior, rows, rack) {
  if (!(result.kg > 0) || !isPress(ex)) return;
  const ref = referencePrior(ex, rows);
  if (!ref || pressing(ex, ref) - pressing(ex, prior ?? []) <= SAME_WORK_SETS) return;
  const done = lately(ex, rows, rack.nowMs);
  const limit = rack.next(done);
  if (!(done > 0) || result.kg <= limit) return;
  result.kg = limit;
  result.pressAfterPress = true;
}

/** Both rules on the real rungs of the lift. @param {any} result @param {string} ex
 *  @param {Prior|undefined} prior @param {ReadonlyArray<any>} rows @param {number} nowMs */
export function adjustPress(result, ex, prior, rows, nowMs) {
  const rack = { nowMs, prev: (/** @type {number} */ k) => getPrevWeightGym(k, ex), next: (/** @type {number} */ k) => getNextWeightGym(k, ex) };
  if (isEnabled('dp_press_after_press_v1')) lightenPressAfterPress(result, ex, prior, rows, rack);
  if (isEnabled('dp_incline_first_v1')) limitFreshPress(result, ex, prior, rows, rack);
}
