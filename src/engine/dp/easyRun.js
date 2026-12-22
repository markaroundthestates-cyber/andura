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

/**
 * How much the climb step grows with the length of the easy run.
 * dp_easy_run_by_session_v1: rows are SETS, so ONE easy session of 4-5 sets read as a long
 * run and took the biggest step (+50%): Seated Calf Raise 80 -> 120, then 1 rep. The step
 * now grows with the whole easy SESSIONS in the run: +20%, +30%, +40%, +50%.
 * @param {Array<any>} rows newest-first SET rows @param {number} rMin @param {number} run easyHitRun
 * @returns {number} 0..3
 */
export function easyRunGrowth(rows, rMin, run) {
  const bySets = Math.min(3, Math.max(0, run - 2));
  if (!isEnabled('dp_easy_run_by_session_v1')) return bySets;
  const keyOf = (/** @type {any} */ l) => l?.session ?? l?.date ?? Math.floor(Number(l?.ts) / 86400000);
  const n = easyHitRun(rows, rMin);
  const sessions = new Set(rows.slice(0, n).map(keyOf));
  if (rows[n]) sessions.delete(keyOf(rows[n]));
  return Math.min(bySets, Math.max(0, sessions.size - 1));
}
