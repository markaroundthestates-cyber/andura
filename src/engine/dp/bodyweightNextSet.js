// ══ BODYWEIGHT NEXT SET — the target follows the set he just did ══════════════════
// dp_bodyweight_next_set_v1 (2026-12-22, probe follow1222) — both workout screens skip
// DP.checkInSessionAdjust on a bodyweight move (it steps a stack), so nothing moved at all:
// Glute-Ham Raise asked for 8 again after sets of 4 and 3. Here the reps are the load: hard
// asks for less than he did, easy for more, in between for what he did. Added weight comes
// off first. Pure.

/** The smallest plate he can take off a belt. */
const PLATE_KG = 2.5;

/**
 * @param {{ reps: number, recReps: number, rpe: number, addedKg: number, maxReps: number }} s
 *   the set just logged, its target, the added weight, the top of the rep range
 * @param {(key: string, vars?: Record<string, number>) => string} t
 * @returns {{ adjust: boolean, dir?: 'up'|'down', newKg?: number, newReps?: number, msg?: string }}
 */
export function bodyweightNextSet({ reps, recReps, rpe, addedKg, maxReps }, t) {
  if (!(reps > 0) || !(recReps > 0)) return { adjust: false };
  if (rpe >= 9.5) {
    if (addedKg > 0) {
      const short = reps < recReps;
      const newKg = Math.max(0, addedKg - PLATE_KG * (short ? 2 : 1));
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
