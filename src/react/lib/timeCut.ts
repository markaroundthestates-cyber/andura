// The mark a slot carries after "Plec in X minute" (timeLeft.ts): the sets it had before.
// A shortened slot has fewer sets, a dropped one only those already logged (0 = never
// started), so the screen skips it like any finished slot. It travels with the exercise
// through every reorder and reload, and it is all an undo needs.

interface Slot { sets: number; timeCutFrom?: number }

/** The sets a slot was planned with, cut or not. */
export const plannedSets = (e: Slot): number => e.timeCutFrom ?? e.sets;

/** What a slot becomes when another exercise takes its place: as short as the cut left it,
 *  marked with what the NEW exercise was planned with. A slot that is not cut (any more)
 *  takes it whole, also when it comes back from the time of the cut. */
export function keepTimeCut<T extends Slot>(was: Slot, now: T): T {
  const planned = plannedSets(now);
  const sets = Math.min(was.sets, now.sets);
  if (was.timeCutFrom === undefined || sets >= planned) return withoutTimeCut(now);
  return { ...now, sets, timeCutFrom: planned };
}

/** The slot as planned. Same object when it was not cut. */
export function withoutTimeCut<T extends Slot>(e: T): T {
  if (e.timeCutFrom === undefined) return e;
  const { timeCutFrom, ...rest } = e;
  return { ...rest, sets: timeCutFrom } as T;
}

/** "Exercitiul n din total" without the slots dropped for lack of time. */
export function sessionPosition(list: ReadonlyArray<Slot>, idx: number): { n: number; total: number } {
  const gone = (e: Slot): boolean => e.sets === 0 && e.timeCutFrom !== undefined;
  const total = list.filter((e) => !gone(e)).length;
  const n = list.slice(0, idx + 1).filter((e) => !gone(e)).length;
  return { n: Math.max(1, n), total };
}
