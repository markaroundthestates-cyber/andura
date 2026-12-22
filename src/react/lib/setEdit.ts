// ══ SET EDIT — what a corrected set may hold (live session + Istoric, web + native) ══
// The same limits as logging a set: loaded 1-500 kg, bodyweight from 0, 1-100 whole reps.
// A weight left as it was logged always passes, so an old row can still get its reps or
// rating fixed. Returns the message to show instead of the edit when something is wrong.

import { t } from '../../i18n/index.js';
import { isBodyweightExercise } from '../../engine/bodyweightLoad.js';
import { resolveCanonical } from '../../engine/exerciseAliases.js';

// Number('') is 0: an emptied field is a missing value, not a zero.
const read = (text: string): number => (text.trim() === '' ? NaN : Number(text.replace(',', '.')));

export function readSetEdit(
  kgText: string,
  repsText: string,
  set: { exercise: string; loggedKg: number },
): { kg: number; reps: number; error?: undefined } | { error: string } {
  const kg = read(kgText);
  const reps = read(repsText);
  const bodyweight = isBodyweightExercise(resolveCanonical(set.exercise));
  if (kg !== set.loggedKg && !(kg >= (bodyweight ? 0 : 1) && kg <= 500)) {
    return { error: t(bodyweight ? 'setLog.kgErrorBodyweight' : 'setLog.kgError') };
  }
  if (!Number.isInteger(reps) || reps < 1 || reps > 100) return { error: t('setLog.repsError') };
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
