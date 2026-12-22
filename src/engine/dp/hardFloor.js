// ══ HARD FLOOR — the proven-strength floor after a hard session ══════════════
import { isEnabled } from '../../util/featureFlags.js';

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;

/**
 * dp_hard_no_raise_v1 (2026-12-23) — DP.recommend's floor is his strength at the BOTTOM of
 * the rep range, put next to a target that may sit higher: Converging Chest Press 95 x 8,
 * hard, was held at 95 x 9 and the floor made it 100 x 9. After a hard session the floor
 * lifts no higher than the load he just did, or than what his recent sets prove at the reps
 * now asked for (a lighter hard day still goes back up towards his real level), never past
 * a load he has lifted and never rounded up.
 * The one step up left: the top of the range done at this load in two of his recent sessions
 * takes the next pin at the bottom of the range. Somebody who rates everything hard climbs
 * these lifts through the floor alone, and would stay on one load for good. A stall's own
 * plan (one more set, a drop set) comes first.
 * @param {any} dp @param {string} ex
 * @param {number} floorKg the floor, on a rung
 * @param {any} rec what was decided before the floor (rewritten when the next pin is taken)
 * @param {number[]} range the active rep range
 * @param {{ next: (kg: number, ex: string) => number, prev: (kg: number, ex: string) => number, upLabel: string }} step
 *   upLabel the status label of a load increase (dp.js holds the copy)
 * @returns {number}
 */
export function floorAfterHard(dp, ex, floorKg, rec, range, { next, prev, upLabel }) {
  if (!isEnabled('dp_hard_no_raise_v1')) return floorKg;
  const { lastW, lastReps, lastRPE } = dp.getState(ex);
  if (!(lastRPE >= 8.5) || !(lastW > 0) || floorKg <= lastW) return floorKg;
  const rMin = range[0] ?? 8;
  const rMax = range[1] ?? 12;
  const target = rec.repsTarget ?? rMin;
  const oneRm = dp._e1rmEligible(ex);
  const filled = new Set();
  let heaviest = 0;
  let proven = 0;
  for (const l of dp._demoLogs(ex)) {
    const w = Number(l.w);
    const reps = repsOf(l);
    const rpe = Number(l.rpe) || 7;
    if (!(w > 0) || !(reps > 0) || (rpe >= 8.5 && reps < rMin)) continue;
    if (reps >= rMax && Math.abs(w - lastW) <= 0.25) filled.add(l.session ?? l.date ?? Math.floor(Number(l.ts) / 86400000));
    heaviest = Math.max(heaviest, w);
    // Epley without the 12-rep stop; the target is asked with one rep in reserve.
    const atTarget = oneRm ? (w * (30 + reps + dp._rirFromRpe(rpe, ex))) / (30 + target + dp.RATING_TO_RIR.potrivit) : 0;
    proven = Math.max(proven, reps >= target ? w : 0, atTarget);
  }
  const up = next(lastW, ex);
  const plainHold = rec.status === 'EASE BACK' || rec.status === 'ON TARGET';
  if (plainHold && lastReps >= rMax && filled.size >= 2 && up > lastW && up <= floorKg) {
    Object.assign(rec, {
      repsTarget: rMin, rir: 3, status: 'INCREASE', statusColor: 'var(--green)', statusLabel: upLabel,
      progressionNote: `Ai atins varful de reps → urcam la ${up} kg, revenim la ${rMin} reps.`, progressionStage: 2,
    });
    return up;
  }
  const limit = Math.max(lastW, Math.min(proven, heaviest));
  let kg = Math.min(floorKg, dp.roundToStep(limit, ex));
  for (let down = prev(kg, ex); kg > limit + 0.01 && down < kg; down = prev(kg, ex)) kg = down;
  // The rung his own load reads as (18.9 on a 14 / 19 stack) is not a raise.
  return Math.max(kg, rec.kg, Math.min(floorKg, dp.roundToStep(lastW, ex)));
}
