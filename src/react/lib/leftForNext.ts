// dp_picked_time_rotates_v1 - the one line that says which groups the picked minutes left for next
// time (preview + the start of the workout, web and native). Null when nothing was left out.
// dp_pain_safer_lift_v1 - the same line for the groups that rest because every lift for them would hurt.

import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { t } from '../../i18n/index.js';
import type { PlannedWorkoutOutput } from './engineWrappers';

const NAMED = 3;

const label = (g: string): string => t(`coachEngine.muscleGroups.${g}`).toLowerCase();

/** `shown` = the running workout's own list, when it is not the plan's: a muscle with a lift there does not rest. */
export function leftForNextText(
  plan: Pick<PlannedWorkoutOutput, 'leftForNext' | 'pickedMin' | 'painLeftOut'> | null | undefined,
  shown: ReadonlyArray<{ name: string; engineName?: string; sets: number }> = [],
): string | null {
  const trained = new Set(shown.filter((e) => e.sets > 0).map((e) => getExerciseMetadata(e.engineName ?? e.name)?.muscle_target_primary));
  const rests = (plan?.painLeftOut ?? []).filter((g) => !trained.has(g));
  const sore = rests.length > 0 ? t('workout.preview.leftForPain', { groups: rests.map(label).join(', ') }) : null;
  return [sore, leftForTime(plan)].filter(Boolean).join(' ') || null;
}

function leftForTime(plan: Pick<PlannedWorkoutOutput, 'leftForNext' | 'pickedMin'> | null | undefined): string | null {
  const groups = plan?.leftForNext ?? [];
  if (groups.length === 0 || !plan?.pickedMin) return null;
  const names = groups.slice(0, NAMED).map(label).join(', ');
  const more = groups.length - NAMED;
  return t(more > 0 ? 'workout.preview.leftForNextMore' : 'workout.preview.leftForNext', { min: plan.pickedMin, groups: names, n: more });
}
