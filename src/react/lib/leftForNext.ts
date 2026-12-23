// dp_picked_time_rotates_v1 - the one line that says which groups the picked minutes left for next
// time (preview + the start of the workout, web and native). Null when nothing was left out.

import { t } from '../../i18n/index.js';
import type { PlannedWorkoutOutput } from './engineWrappers';

const NAMED = 3;

export function leftForNextText(plan: Pick<PlannedWorkoutOutput, 'leftForNext' | 'pickedMin'> | null | undefined): string | null {
  const groups = plan?.leftForNext ?? [];
  if (groups.length === 0 || !plan?.pickedMin) return null;
  const names = groups.slice(0, NAMED).map((g) => t(`coachEngine.muscleGroups.${g}`).toLowerCase()).join(', ');
  const more = groups.length - NAMED;
  return t(more > 0 ? 'workout.preview.leftForNextMore' : 'workout.preview.leftForNext', { min: plan.pickedMin, groups: names, n: more });
}
