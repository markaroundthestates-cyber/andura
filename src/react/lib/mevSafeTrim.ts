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
// dp_rotation_day_floor_v1 (probe sim12w 2026-12-22): on a rotated full-body week a group is
// trained 2-3 times, so its day dose is always under the weekly MEV and every set was held:
// Lat Pulldown stayed at 6 sets (14 a week, MEV 10) and the day ran 81 min. Those groups are
// held only down to what they need today (MEV / their days).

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
 * @param dayFloors - RO group -> sets it needs today on a rotated week (plan.__dayFloors)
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
  dayFloors?: Readonly<Record<string, number>>,
): T[] {
  if (!(fatigueCapMin < personaCapMin) || !loneDayGroups?.length) return fatigueTrimmed;
  const before = setsByGroup(untrimmed);
  const after = setsByGroup(fatigueTrimmed);
  const held = new Set(Object.keys(before).filter((g) => loneDayGroups.includes(g) && mevOf(g) > 0 && before[g]! <= mevOf(g)));
  if (![...held].some((g) => (after[g] ?? 0) < Math.min(before[g]!, dayFloors?.[g] ?? Infinity))) return fatigueTrimmed;
  const ownPace = Number.isFinite(pace) && pace > 0 ? pace : 1;
  const cap = Math.max(fatigueCapMin, personaCapMin / ownPace);
  let out = untrimmed.map((e) => ({ ...e }));
  /** Would losing `lose` sets of this row take a held group under what it needs? */
  const isHeld = (e: T, lose: number): boolean => {
    const g = groupOf(e) ?? '';
    return held.has(g) && !((setsByGroup(out)[g] ?? 0) - lose >= (dayFloors?.[g] ?? Infinity));
  };
  while (duration(out) > cap) {
    let i = out.length - 1;
    while (i >= 0 && (isHeld(out[i]!, 1) || out[i]!.sets <= setFloor(out[i]!, i))) i--;
    if (i >= 0) { out[i] = { ...out[i]!, sets: out[i]!.sets - 1 }; continue; }
    let d = out.length - 1;
    while (d >= MIN_EXERCISES && isHeld(out[d]!, Number(out[d]!.sets) || 0)) d--;
    if (d < MIN_EXERCISES) break;
    out = out.filter((_, j) => j !== d);
  }
  return out;
}
