// ══ BODYWEIGHT NEXT SET — the target follows the set he just did ══════════════════
// dp_bodyweight_next_set_v1 (2026-12-22, probe follow1222) — both workout screens skip
// DP.checkInSessionAdjust on a bodyweight move (it steps a stack), so nothing moved at all:
// Glute-Ham Raise asked for 8 again after sets of 4 and 3. Here the reps are the load: hard
// asks for less than he did, easy for more, in between for what he did. Added weight comes
// off first. Pure.

import { isEnabled } from '../../util/featureFlags.js';
import { lastWasRushed, withoutShortRest } from './shortRest.js';

/** The smallest plate he can take off a belt. */
const PLATE_KG = 2.5;
/** A target under this only when his best set was. */
const FEW = 5;

/**
 * @param {{ reps: number, recReps: number, rpe: number, addedKg: number, maxReps: number, plates?: ReadonlyArray<number> }} s
 *   the set just logged, its target, the added weight, the top of the rep range, the weights he has (lightest first)
 * @param {(key: string, vars?: Record<string, number>) => string} t
 * @returns {{ adjust: boolean, dir?: 'up'|'down', newKg?: number, newReps?: number, msg?: string }}
 */
export function bodyweightNextSet({ reps, recReps, rpe, addedKg, maxReps, plates = [] }, t) {
  if (!(reps > 0) || !(recReps > 0)) return { adjust: false };
  if (rpe >= 9.5) {
    if (addedKg > 0) {
      const short = reps < recReps;
      const left = addedKg - PLATE_KG * (short ? 2 : 1);
      const newKg = Math.max(0, plates.length ? plates.filter((p) => p <= left).pop() ?? 0 : left); // under his smallest one: the body alone
      const msg = newKg > 0 ? t('workout.adjust.greuWeight', { kg: newKg }) : t('workout.adjust.greuNoAdded');
      return { adjust: true, dir: 'down', newKg, newReps: short ? Math.min(recReps, reps + 1) : recReps, msg };
    }
    const newReps = Math.max(1, reps - 1);
    if (newReps === recReps) return { adjust: false };
    // 12 of 8, hard: 11 next is still more than the 8 asked, not a drop.
    if (newReps > recReps) return { adjust: true, dir: 'up', newReps, msg: t('workout.adjust.overPerformReps', { reps: newReps }) };
    return { adjust: true, dir: 'down', newReps, msg: t('workout.adjust.greuReps', { reps: newReps }) };
  }
  if (rpe <= 6.5) {
    // Stopped early with reps left: nothing learned, the target stands.
    const newReps = reps < recReps ? recReps : Math.max(reps, Math.min(maxReps, reps + 1));
    if (newReps <= recReps) return { adjust: false };
    return { adjust: true, dir: 'up', newReps, msg: t('workout.adjust.usorReps', { reps: newReps }) };
  }
  if (reps === recReps) return { adjust: false };
  return reps < recReps
    ? { adjust: true, dir: 'down', newReps: reps, msg: t('workout.adjust.taperReps', { reps }) }
    : { adjust: true, dir: 'up', newReps: reps, msg: t('workout.adjust.overPerformReps', { reps }) };
}

/**
 * dp_bodyweight_reps_progress_v1 — the rep target of the next WORKOUT on a lift logged at
 * 0 kg, from the last one: the middle set, one rep more until the top of the range. A last
 * set that was hard holds the reps (rested, he can do them again; taking one off every time
 * would only walk him down). More than the range stays what he does. Pure.
 * dp_bodyweight_hard_holds_v1 — bodyweightNextSet asks for one rep less after each hard set, so
 * 12, 11, 10, 9 all done and all hard is a day of 12s: that easing is put back first. Never under
 * the few reps (`FEW`) his best set shows he has.
 * @param {ReadonlyArray<any>} rows newest-first SET rows of the lift
 * @param {number} maxReps
 * @returns {{ reps: number, last: number }|null} null = nothing usable logged
 */
export function bodyweightNextSession(rows, maxReps) {
  const all = rows.filter((l) => l.dl !== true && parseInt(String(l.reps), 10) > 0);
  if (!all.length) return null;
  const done = withoutShortRest(all);
  const key = (/** @type {any} */ l) => l.session ?? new Date(Number(l.ts)).toDateString();
  const sets = done.filter((l) => key(l) === key(done[0]));
  const middle = (/** @type {number[]} */ r) => /** @type {number} */ (r.sort((a, b) => a - b)[Math.floor((r.length - 1) / 2)]);
  const did = sets.map((l) => parseInt(String(l.reps), 10));
  const best = Math.max(...did);
  const last = middle([...did]);
  const hard = Number(done[0].rpe) >= 8.5 || lastWasRushed(all);
  const next = hard ? last : Math.max(last, Math.min(maxReps, last + 1));
  if (!isEnabled('dp_bodyweight_hard_holds_v1')) return { reps: next, last };
  const day = all.filter((l) => key(l) === key(done[0]));
  const eased = (/** @type {any} */ l) => day.slice(day.indexOf(l) + 1).filter((b) => Number(b.rpe) >= 8.5 && !(Number(b.addedKg) > 0)).length;
  const held = Math.max(middle(sets.map((l, i) => Math.min(best, /** @type {number} */ (did[i]) + eased(l)))), Math.min(FEW, best));
  return { reps: Math.max(next, held), last: Math.max(last, held) };
}
