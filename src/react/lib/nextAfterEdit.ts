// A logged set was corrected (edit_recomputes_next_v1): what the next one opens on now.

import type { PlannedExercise } from './engineWrappers';
import type { ExerciseHistoryEntry } from '../stores/workoutStore.types';
import { zeroTriedSince } from '../hooks/useZeroTry';
import { isEnabled } from '../../util/featureFlags.js';
import { differsFromRec, nextAfterSet, type NextSet, type SetDone } from './nextAfterSet';
import { relearn } from './setLearning';

interface Edited extends Pick<SetDone, 'slotAt' | 'shaped' | 'plainDay' | 'sessionStart' | 'userConfirmed'> {
  exercise: PlannedExercise;
  /** The sets of the lift, the correction in. */
  logged: readonly ExerciseHistoryEntry[];
  setIdx: number;
}

/** null = the target on the screen stands: no set follows, or he already found this load too heavy. */
export function nextAfterEdit({ exercise, logged, setIdx, ...rest }: Edited): NextSet | null {
  const engineKey = exercise.engineName ?? exercise.name;
  const lastIdx = logged.length - 1;
  const last = logged[lastIdx];
  if (!last || logged.length >= exercise.sets || !isEnabled('edit_recomputes_next_v1')) return null;
  if (zeroTriedSince(engineKey, last.timestamp ?? null)) return null;
  const slot = rest.slotAt(lastIdx);
  const recKg = last.recKg ?? slot.kg;
  const recReps = last.recReps ?? slot.reps;
  return relearn(setIdx === lastIdx ? last.timestamp : undefined, () => nextAfterSet({
    ...rest, exercise, setIdx: lastIdx, rated: logged, recKg, recReps, kg: last.kg, effKg: last.kg,
    wasManualOverride: differsFromRec(engineKey, last.kg, recKg, last.reps, recReps),
  }));
}
