// ══ SET EDIT — what a corrected set may hold (live session + Istoric, web + native) ══
// The same limits as logging a set: loaded 1-500 kg, bodyweight from 0, 1-100 whole reps.
// A weight left as it was logged always passes, so an old row can still get its reps or
// rating fixed. Returns the message to show instead of the edit when something is wrong.
// A number that looks like a typo is asked about once, as when a set is logged: saving again
// with the question on the screen keeps it.

import { t } from '../../i18n/index.js';
import { isBodyweightExercise } from '../../engine/bodyweightLoad.js';
import { resolveCanonical } from '../../engine/exerciseAliases.js';
import { DP } from '../../engine/dp.js';
import { sanityCheckSet, ownLoadsForGuard } from '../../engine/dp/anomalyGuard.js';
import { getCurrentWeightKg } from './userProfile';

// Number('') is 0: an emptied field is a missing value, not a zero.
const read = (text: string): number => (text.trim() === '' ? NaN : Number(text.replace(',', '.')));

/** The question to ask about an edited number that looks like a typo, or null. */
function typoQuestion(ex: string, kg: number, reps: number, loggedKg: number): string | null {
  const last = (DP.getLogs(ex, 1) as Array<{ w?: number }>)[0]?.w ?? 0;
  const check = sanityCheckSet({
    ex, w: kg, reps,
    lastLoggedW: Math.max(last, loggedKg),
    ownLoads: ownLoadsForGuard(ex),
    maxKg: (DP.MAX_KG as Record<string, number>)[ex] ?? null,
    bwKg: Number(getCurrentWeightKg()) || null,
    sex: 'm',
  });
  if (check.ok) return null;
  const question = check.field === 'reps'
    ? t('anomalyGuard.reps', { value: reps })
    : t('anomalyGuard.weight', { value: kg, plausible: check.plausible ?? 0 });
  return `${question} ${t('setLog.saveAgain')}`;
}

/** @param shown the message on the screen now: the same question twice is a yes */
export function readSetEdit(
  kgText: string,
  repsText: string,
  set: { exercise: string; loggedKg: number; loggedReps: number },
  shown: string | null = null,
): { kg: number; reps: number; error?: undefined } | { error: string } {
  const kg = read(kgText);
  const reps = read(repsText);
  const ex = resolveCanonical(set.exercise);
  const bodyweight = isBodyweightExercise(ex);
  if (kg !== set.loggedKg && !(kg >= (bodyweight ? 0 : 1) && kg <= 500)) {
    return { error: t(bodyweight ? 'setLog.kgErrorBodyweight' : 'setLog.kgError') };
  }
  if (!Number.isInteger(reps) || reps < 1 || reps > 100) return { error: t('setLog.repsError') };
  // Only what he changed: 0 kg and 1 rep are never asked about.
  const question = typoQuestion(ex, bodyweight || kg === set.loggedKg ? 0 : kg, reps === set.loggedReps ? 1 : reps, set.loggedKg);
  if (question !== null && question !== shown) return { error: question };
  return { kg, reps };
}

type Slot = { kg: number; reps: number };

/** The target of the set to do now, after set `setIdx` of the `logged` ones was deleted.
 *  The last set deleted: it is done again, on the load it had been offered. An earlier one:
 *  the coach's current target stands, unless the plan asks something else at that place. */
export function targetAfterDelete(
  setIdx: number,
  logged: ReadonlyArray<{ recKg?: number }>,
  slotAt: (k: number) => Slot,
  current: Slot,
): Slot {
  const from = slotAt(logged.length);
  const to = slotAt(logged.length - 1);
  if (setIdx === logged.length - 1) return { kg: logged[setIdx]?.recKg ?? to.kg, reps: to.reps };
  return from.kg === to.kg && from.reps === to.reps ? current : to;
}
