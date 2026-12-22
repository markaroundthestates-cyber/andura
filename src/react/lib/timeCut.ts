// The mark a slot carries after "Plec in X minute" (timeLeft.ts): the sets it had before.
// A shortened slot has fewer sets, a dropped one only those already logged (0 = never
// started), so the screen skips it like any finished slot. It travels with the exercise
// through every reorder and reload, and it is all an undo needs.

interface Slot { sets: number; timeCutFrom?: number }

/** What a cut slot becomes when another exercise takes its place: still cut. */
export function keepTimeCut<T extends Slot>(was: Slot, now: T): T {
  return was.timeCutFrom === undefined ? now : { ...now, sets: Math.min(was.sets, now.sets), timeCutFrom: was.timeCutFrom };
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
