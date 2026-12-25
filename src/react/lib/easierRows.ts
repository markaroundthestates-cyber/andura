// 0 reps on the lightest load of a lift: its replacement list, opened on lifts he can do.
import { DP } from '../../engine/dp.js';
import { isAssisted } from '../../engine/dp/assistedLift.js';
import { easierThan } from '../../engine/dp/tooHeavyFloor.js';
import { zeroTries } from '../../engine/dp/zeroTry.js';
import { useWorkoutStore } from '../stores/workoutStore';
import { toExerciseDisplay } from './exerciseDisplay';
import { buildSwappedExercise } from './scheduleAdapterAggregate';
import { mayOfferExercise, ownGear, type SwapPickRow } from './substitution';

const EASIER_ROWS = 2;

/**
 * The best lifts of the same movement whose own lightest load he can work with, then `rows`.
 * They are built here because the short list keeps five rows and may have cut them.
 */
export function easierFirst(
  rows: readonly SwapPickRow[],
  engineName: string,
  exIdx: number,
  excludeNames: readonly string[],
  sets: number,
): readonly SwapPickRow[] {
  // His one-rep best is under the load that did not move.
  const kg = zeroTries(engineName)[0]?.kg ?? 0;
  if (!(kg > 0) || isAssisted(engineName) || useWorkoutStore.getState().sessionBodyweightOnly) return rows;
  const gear = ownGear();
  const easier = easierThan(engineName, kg, {
    minReps: (n: string) => DP.getPhaseAwareRepRange(n, false)[0] ?? 8,
    allowed: (n: string) => mayOfferExercise(n) && gear?.(n) !== false && !excludeNames.includes(n),
  }).slice(0, EASIER_ROWS).map((n: string): SwapPickRow => rows.find((r) => r.engineName === n) ?? {
    exercise: buildSwappedExercise(n, exIdx, 'Schimbat la cerere', sets),
    engineName: n,
    displayName: toExerciseDisplay(n).name,
    prePick: false,
    isBodyweight: false,
  });
  if (easier.length === 0) return rows;
  const rest = rows.filter((r) => !easier.some((e) => e.engineName === r.engineName));
  return [...easier, ...rest].map((r, i) => ({ ...r, prePick: i === 0 }));
}
