// dp_lone_day_mev_time_v1 (2026-12-21, founder: no group under MEV — non-negotiable —
// and max ~75 min/day in his own pace). A LEGS/LOWER/FULL day trims to the persona cap ×
// the cluster fatigue factor (75 × 0.8 = 60): on his lone Sunday leg day that cut Seated
// Calf Raise and a calf set (calves 2 of MEV 8) although the whole day ran 68 min in his
// pace. When the fatigue-scaled trim takes sets from a group whose planned day dose does
// not exceed its weekly MEV and that is trained only on this day of the week (no later
// day makes the sets up), the day is trimmed again from the plan to the persona cap in
// the user's own minutes (cap / pace), taking only from groups ABOVE their MEV (tail
// first: one set off the last such exercise above its floor, else drop it). Groups at/
// below MEV keep their planned sets, so the day is bounded by the sum of their MEV doses.
// Nothing is added. Pure.

import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { BIG11_RO_TO_EN_MAP, ISRAETEL_BASELINES } from '../../engine/periodization/constants.js';

interface SetsRow { name: string; engineName?: string; sets: number }

const MIN_EXERCISES = 4; // the trim never drops the front four (compose MIN_EXERCISES_FLOOR)

const groupOf = (e: SetsRow): string | undefined =>
  (getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string } | null)?.muscle_target_primary;

function setsByGroup(xs: ReadonlyArray<SetsRow>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of xs) {
    const g = groupOf(e);
    if (g) out[g] = (out[g] ?? 0) + (Number(e.sets) || 0);
  }
  return out;
}

function mevOf(ro: string): number {
  const en = BIG11_RO_TO_EN_MAP[ro as keyof typeof BIG11_RO_TO_EN_MAP] ?? ro;
  return ISRAETEL_BASELINES[en as keyof typeof ISRAETEL_BASELINES]?.MEV ?? 0;
}

/**
 * @param untrimmed - the day before the time trim (priority order)
 * @param fatigueTrimmed - the day trimmed to `fatigueCapMin`
 * @param duration - session minutes of a list (standard estimate, warm-up included)
 * @param setFloor - the trim's set floor for a row at an index
 * @param loneDayGroups - RO groups trained once a week (plan.__loneDayGroups)
 * @returns `fatigueTrimmed` when no group at/below MEV lost sets there; else the MEV-safe day
 */
export function mevSafeTrim<T extends SetsRow>(
  untrimmed: ReadonlyArray<T>,
  fatigueTrimmed: T[],
  duration: (xs: ReadonlyArray<T>) => number,
  setFloor: (e: T, idx: number) => number,
  fatigueCapMin: number,
  personaCapMin: number,
  pace: number,
  loneDayGroups: ReadonlyArray<string> | undefined,
): T[] {
  if (!(fatigueCapMin < personaCapMin) || !loneDayGroups?.length) return fatigueTrimmed;
  const before = setsByGroup(untrimmed);
  const after = setsByGroup(fatigueTrimmed);
  const held = new Set(Object.keys(before).filter((g) => loneDayGroups.includes(g) && mevOf(g) > 0 && before[g]! <= mevOf(g)));
  if (![...held].some((g) => (after[g] ?? 0) < before[g]!)) return fatigueTrimmed;
  const ownPace = Number.isFinite(pace) && pace > 0 ? pace : 1;
  const cap = Math.max(fatigueCapMin, personaCapMin / ownPace);
  const isHeld = (e: T): boolean => held.has(groupOf(e) ?? '');
  let out = untrimmed.map((e) => ({ ...e }));
  while (duration(out) > cap) {
    let i = out.length - 1;
    while (i >= 0 && (isHeld(out[i]!) || out[i]!.sets <= setFloor(out[i]!, i))) i--;
    if (i >= 0) { out[i] = { ...out[i]!, sets: out[i]!.sets - 1 }; continue; }
    let d = out.length - 1;
    while (d >= MIN_EXERCISES && isHeld(out[d]!)) d--;
    if (d < MIN_EXERCISES) break;
    out = out.filter((_, j) => j !== d);
  }
  return out;
}
