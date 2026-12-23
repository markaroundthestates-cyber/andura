// ══ EASY RUN — the "this load is too light" signal of the find-your-weight climb ═══
import { isEnabled } from '../../util/featureFlags.js';
import { failRisk } from './failRisk.js';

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

/** Longer than this between two sets = a break: what he lifted before it comes back in part. */
const BREAK_MS = 21 * 86400000;
const AFTER_BREAK = 0.85;
/** Sets this close to the newest one belong to the same session. */
const LAST_SESSION_MS = 6 * 3600000;
/** A set under this share of the target reps failed: it does not show the load is his. */
const FAILED_SHARE = 0.6;

/**
 * dp_climb_known_limit_v1 (2026-12-22, probe follow1222) — the find-your-weight step (+20-50%)
 * is for a lifter whose limit nobody has seen: all sets easy. Once a set at some load was no
 * longer easy, a run of easy sessions (a deload, a comeback, a lighter day) is not news about
 * the loads above it: DB Shrug worked at 27.5-30 went 27.5 -> 40 and came out as 1 rep. The
 * step then stops at the heaviest load he really did; past it, one pin at a time.
 * With easy sets only, it stops where his best set of the last session no longer predicts a
 * set: Hip Thrust 95 x 11 easy went to 125 and came out as 3-4 reps.
 * dp_trapped_step_by_reps_v1 (founder 2026-12-23) — under a bar that can land on him the button is
 * no proof: 60 x 8 "easy" went to 70 in two sessions. There the reps he really did must cover the
 * new load for the reps asked, with one to spare (60 x 15 does: 70 x 6); else one pin.
 * @param {Array<any>} rows newest-first SET rows
 * @param {number} climbKg the step's load
 * @param {{ lastW: number, next: number, rMin: number, prev: (kg: number) => number, trapped?: boolean }} o next = one pin up
 * @returns {number} the load to climb to
 */
export function climbWithinKnown(rows, climbKg, { lastW, next, rMin, prev, trapped = false }) {
  if (!(next > lastW) || climbKg <= next || !isEnabled('dp_climb_known_limit_v1')) return climbKg;
  let known = 0;
  let seen = false;
  let share = 1;
  rows.forEach((l, i) => {
    if (i > 0 && Number(rows[i - 1].ts) - Number(l.ts) >= BREAK_MS) share = AFTER_BREAK;
    if (rpeOf(l) > 6.5) seen = true;
    if (repsOf(l) >= rMin * FAILED_SHARE) known = Math.max(known, Number(l.w) * share);
  });
  if (!seen) {
    const e1 = Math.max(...rows.filter((l) => Number(rows[0].ts) - Number(l.ts) < LAST_SESSION_MS)
      .map((l) => Number(l.w) * (1 + (repsOf(l) + (trapped ? 0 : EASY_RESERVE)) / 30)));
    known = Math.max(known, e1 / (1 + (trapped ? rMin + 1 : rMin * FAILED_SHARE) / 30));
  }
  let to = climbKg;
  while (to > next && to > known + 0.25) {
    const down = prev(to);
    if (!(down < to)) break;
    to = down;
  }
  return Math.max(next, to);
}

/**
 * climbWithinKnown onto a CATCH UP recommendation, after the calibration and the look-ahead
 * (they add pins of their own); a hard set never snaps up (snapDownAfterHard).
 * @param {any} result @param {{ lastW: number, lastReps: number, lastRPE: number }} last
 * @param {Array<any>} rows
 * @param {{ ex: string, rMin: number, next: (kg: number) => number, prev: (kg: number) => number }} o
 */
export function limitClimb(result, last, rows, { ex, rMin, next, prev }) {
  if (!rows.length) return;
  snapDownAfterHard(result, last, prev);
  if (result.status !== 'CATCH UP') return;
  result.kg = climbWithinKnown(rows, result.kg, { lastW: last.lastW, next: next(last.lastW), rMin, prev,
    trapped: failRisk(ex) === 'trapped' && isEnabled('dp_trapped_step_by_reps_v1') });
}

/**
 * dp_climb_known_limit_v1 — a load that is not on today's machine (30 kg at the other gym,
 * pins 27.5 / 32 here) snaps to the nearer pin. After a hard set short of its target that pin
 * may not be the heavier one.
 * @param {any} result @param {{ lastW: number, lastReps: number, lastRPE: number }} last
 * @param {(kg: number) => number} prev
 */
export function snapDownAfterHard(result, { lastW, lastReps, lastRPE }, prev) {
  if (!(lastRPE >= 8.5) || !(lastReps < result.repsTarget) || !(result.kg > lastW)) return;
  const down = prev(result.kg);
  if (down > 0 && down < lastW && isEnabled('dp_climb_known_limit_v1')) result.kg = down;
}

/**
 * Did he already lift this load (or more)? Then a climb is a return to it, whatever the last
 * set felt like: 60x8, a hard 80x6, then light sets at 60 read as "easy, so up to 80 kg".
 * @param {ReadonlyArray<any>} rows SET rows @param {number} kg @returns {boolean}
 */
export function liftedBefore(rows, kg) {
  return rows.some((l) => Number(l.w) >= kg && repsOf(l) > 0);
}
