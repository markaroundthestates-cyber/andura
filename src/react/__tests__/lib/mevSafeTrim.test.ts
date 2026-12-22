// dp_lone_day_mev_time_v1 — the leg-day fatigue cap (75 x 0.8 = 60) may not take a group
// under its weekly MEV. Fixture = the founder's real Sunday leg day (probe wk1221,
// 2026-12-27, focus upper, CUT): rests and set counts as the engine planned them.

import { describe, it, expect } from 'vitest';
import { trimSessionToTimeBudget, computeEstimatedDurationMin } from '../../lib/scheduleAdapterAggregate';
import { mevSafeTrim } from '../../lib/mevSafeTrim';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { isEnabled } from '../../../util/featureFlags.js';
import type { PlannedExercise } from '../../lib/engineWrappers';

const row = (engineName: string, sets: number, restSec: number): PlannedExercise =>
  ({ id: engineName, name: engineName, engineName, sets, restSec, targetKg: 0, targetReps: 10 } as unknown as PlannedExercise);

const SUNDAY_LEGS: PlannedExercise[] = [
  row('Barbell Back Squat (High Bar)', 5, 150),
  row('Romanian Deadlift', 4, 150),
  row('Plate-Loaded Hip Thrust Machine', 3, 150),
  row('Leg Extension', 3, 60),
  row('Leg Curl', 2, 60),
  row('Leg Press Calf Raise', 4, 60),
  row('Hip Abduction Machine', 2, 60),
  row('Seated Calf Raise Machine', 4, 60),
];
const WARMUP_MIN = 0;
// plan.__loneDayGroups that Sunday: every leg group + core is trained once a week.
const LONE = ['picioare-quads', 'picioare-hamstrings', 'fese', 'gambe', 'core'];
const PACE = 0.9796081567373051; // his personalPaceFactor on 2026-12-27

const setsOf = (xs: ReadonlyArray<PlannedExercise>, ro: string): number =>
  xs.filter((e) => (getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string })?.muscle_target_primary === ro)
    .reduce((n, e) => n + e.sets, 0);
const trim = (cap: number) => trimSessionToTimeBudget(SUNDAY_LEGS, WARMUP_MIN, cap, undefined, false);
const dur = (xs: ReadonlyArray<PlannedExercise>) => computeEstimatedDurationMin(xs, WARMUP_MIN) ?? 0;
const floor = (_e: PlannedExercise, i: number) => (i === 0 ? 3 : 2);

describe('mevSafeTrim (dp_lone_day_mev_time_v1)', () => {
  it('is on by default', () => {
    expect(isEnabled('dp_lone_day_mev_time_v1')).toBe(true);
  });

  it('the 60-min leg cap alone cuts calves under MEV 8 (the bug)', () => {
    expect(setsOf(trim(60), 'gambe')).toBeLessThan(8);
  });

  it('keeps every group at/below MEV whole: quads 8, hams 6, calves 8', () => {
    const out = mevSafeTrim(SUNDAY_LEGS, trim(60), dur, floor, 60, 75, PACE, LONE);
    expect(setsOf(out, 'picioare-quads')).toBe(8);
    expect(setsOf(out, 'picioare-hamstrings')).toBe(6);
    expect(setsOf(out, 'gambe')).toBe(8);
    expect(out.map((e) => e.engineName)).toEqual(SUNDAY_LEGS.map((e) => e.engineName));
  });

  it('adds nothing: no exercise and no set beyond the plan', () => {
    const out = mevSafeTrim(SUNDAY_LEGS, trim(60), dur, floor, 60, 75, PACE, LONE);
    out.forEach((e, i) => expect(e.sets).toBeLessThanOrEqual(SUNDAY_LEGS[i]!.sets));
    expect(out).toHaveLength(SUNDAY_LEGS.length);
  });

  it('still trims surplus: a group above MEV is trimmed to the persona cap', () => {
    const heavy = [...SUNDAY_LEGS.slice(0, 5), row('Leg Press', 4, 150), ...SUNDAY_LEGS.slice(5)];
    const out = mevSafeTrim(heavy, trimSessionToTimeBudget(heavy, WARMUP_MIN, 60, undefined, false), dur, floor, 60, 75, PACE, LONE);
    expect(setsOf(out, 'picioare-quads')).toBeLessThan(12);
    expect(dur(out)).toBeLessThanOrEqual(75 / PACE);
    expect(setsOf(out, 'gambe')).toBe(8);
  });

  it('a group trained on another day too is not held (no lone-day groups → plain trim)', () => {
    const fatigue = trim(60);
    expect(mevSafeTrim(SUNDAY_LEGS, fatigue, dur, floor, 60, 75, PACE, [])).toBe(fatigue);
  });

  // dp_rotation_day_floor_v1: a 3-day FULL week (probe sim12w), groups on 2-3 days each.
  const FULL_DAY = [
    row('Lat Pulldown', 6, 120), row('Incline Chest Press Machine', 6, 120), row('Leg Press', 4, 150),
    row('Leg Curl', 3, 60), row('Cable Lateral Raise', 4, 60), row('Seated Calf Raise Machine', 4, 60),
  ];
  const ROTATED = ['spate', 'piept', 'picioare-quads', 'picioare-hamstrings', 'umeri', 'gambe'];
  const NEED = { spate: 4, piept: 4, 'picioare-quads': 4, 'picioare-hamstrings': 3, umeri: 4, gambe: 4 };

  it('a rotated week: trims back and chest to what they need today, no further', () => {
    const cap = Math.floor(dur(FULL_DAY)) - 8;
    const fatigue = trimSessionToTimeBudget(FULL_DAY, WARMUP_MIN, cap - 10, undefined, false);
    const run = (need?: Record<string, number>) => mevSafeTrim(FULL_DAY, fatigue, dur, floor, cap - 10, cap, 1, ROTATED, need);
    expect(dur(run())).toBeGreaterThan(cap);
    const out = run(NEED);
    expect(dur(out)).toBeLessThanOrEqual(cap);
    expect(out).toHaveLength(FULL_DAY.length);
    for (const [g, n] of Object.entries(NEED)) expect(setsOf(out, g)).toBeGreaterThanOrEqual(n);
  });

  it('a day not capped below the persona cap (upper, factor 1.0) is untouched', () => {
    const fatigue = trim(75);
    expect(mevSafeTrim(SUNDAY_LEGS, fatigue, dur, floor, 75, 75, PACE, LONE)).toBe(fatigue);
  });
});
