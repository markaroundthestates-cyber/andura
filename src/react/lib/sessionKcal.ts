// Calories of one gym session, shown on the summary only (nothing stores or reads them).
// It was volume x 0.03, which paid heavy legs like a run: 27 minutes showed 515 kcal.

// 2024 Adult Compendium of Physical Activities, code 02054: resistance (weight) training,
// multiple exercises, 8-15 reps, 3.5 METs. The rest between sets is part of the activity.
const RESISTANCE_MET = 3.5;

/** MET x kg x hours, like the aerobic classes. Null when the duration or weight is unknown. */
export function sessionKcal(minutes: number, weightKg: number | null): number | null {
  if (!(minutes > 0) || weightKg === null || !(weightKg > 0)) return null;
  return Math.round(RESISTANCE_MET * weightKg * (minutes / 60));
}
