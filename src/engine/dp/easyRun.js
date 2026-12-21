// ══ EASY RUN — the "this load is too light" signal of the find-your-weight climb ═══
import { isEnabled } from '../../util/featureFlags.js';

/** Reps left in the tank at an "usor" (6.5) rating. */
const EASY_RESERVE = 3.5;

const rpeOf = (/** @type {any} */ l) => Number(l?.rpe) || 7;
const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10);

/**
 * Did the set reach the rep target? dp_easy_hit_reserve_v1: a pre-fatigued slot is
 * prescribed fewer reps than the lift's own range (Triceps Press Machine 10-15 shown as 8
 * after the chest presses), so doing exactly what was asked, easily, read as a miss and the
 * load never moved again. An usor set counts its reserve.
 * @param {number} reps @param {number} rpe @param {number} rMin @returns {boolean}
 */
export function easyHit(reps, rpe, rMin) {
  if (reps >= rMin) return true;
  return rpe <= 6.5 && reps + EASY_RESERVE >= rMin && isEnabled('dp_easy_hit_reserve_v1');
}

/**
 * Newest sets in a row that were not hard and reached the target.
 * @param {Array<any>} rows newest-first SET rows @param {number} rMin @returns {number}
 */
export function easyHitRun(rows, rMin) {
  const end = rows.findIndex((l) => !(rpeOf(l) < 8.5 && easyHit(repsOf(l), rpeOf(l), rMin)));
  return end < 0 ? rows.length : end;
}
