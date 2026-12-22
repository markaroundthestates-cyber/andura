// ══ FAILED LOAD — what follows a set he could not lift ═══════════════════════════
// Pure; dp.js feeds the ladder and the strength helpers.

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;

/** Done at most this share of the target = the set failed, not just hard. */
const FAILED_SHARE = 0.6;

/**
 * dp_failed_set_lighten_v1 (2026-12-22, probe edge1222) — the next set after a hard set that
 * fell short at the load it was prescribed. 72 kg x 3 of 8 was followed by 72 again, while a
 * set that only felt hard was lightened: a failed one goes down to the load it says he can do
 * for the target. On the lightest pin there is nothing to drop to: ask for the reps he did.
 * @param {{ kg: number, recKg: number, reps: number|null, recReps: number, rpe: number }} s
 * @param {{ prev: (kg: number) => number, ableKg: (kg: number, reps: number) => number, t: (key: string, vars: object) => string }} h
 * @returns {{ adjust: boolean, dir: string, newKg?: number, newReps?: number, holdKg?: number, msg: string } | null}
 */
export function failedSetTarget({ kg, recKg, reps, recReps, rpe }, { prev, ableKg, t }) {
  if (!(rpe >= 9.5) || !reps || !(reps < recReps) || Math.abs(kg - recKg) > 1e-9) return null;
  const oneStep = prev(kg);
  if (!(oneStep < kg)) return { adjust: true, dir: 'down', newReps: reps, holdKg: kg, msg: t('workout.adjust.greuReps', { reps }) };
  if (reps > FAILED_SHARE * recReps) return null; // hard, not failed: the one-pin ease below
  const able = ableKg(kg, reps);
  const newKg = able > 0 ? Math.min(oneStep, able) : oneStep;
  return { adjust: true, dir: 'down', newKg, msg: t('workout.adjust.greuWeight', { kg: newKg }) };
}
