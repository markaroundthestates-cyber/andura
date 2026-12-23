// Weekly minimum floor (dp_weekly_mev_floor_v1) - the set counts, inside his minutes.
import { describe, it, expect } from 'vitest';
import { holdToMinutes, mevTopUp } from '../../lib/mevTopUp';

interface Row { name: string; sets: number }
const CHEST = 'Incline Barbell Bench';
const CALF = 'Standing Calf Raise Machine';
const day: Row[] = [{ name: CHEST, sets: 5 }, { name: CALF, sets: 2 }];
const opts = {
  needs: { piept: 3, gambe: 4 },
  duration: (xs: ReadonlyArray<Row>) => xs.reduce((n, e) => n + e.sets * 3, 0),
  capMin: 75,
  maxSets: null,
  setFloor: () => 2,
  isLocked: () => false,
  keepGroups: new Set<string>(),
};
const sets = (xs: Row[]) => Object.fromEntries(xs.map((e) => [e.name, e.sets]));

describe('mevTopUp', () => {
  it('adds the missing sets while the day fits', () => {
    expect(sets(mevTopUp(day, day, opts))).toEqual({ [CHEST]: 5, [CALF]: 4 });
  });
  it('moves sets from a group above its need when the day is full', () => {
    expect(sets(mevTopUp(day, day, { ...opts, capMin: 21 }))).toEqual({ [CHEST]: 3, [CALF]: 4 });
    expect(sets(mevTopUp(day, day, { ...opts, maxSets: 7 }))).toEqual({ [CHEST]: 3, [CALF]: 4 });
  });
  it('never lengthens a day already over the cap', () => {
    const out = mevTopUp(day, day, { ...opts, capMin: 10 });
    expect(opts.duration(out)).toBeLessThanOrEqual(opts.duration(day));
  });
  it('leaves the focus and a comeback lift alone', () => {
    expect(mevTopUp(day, day, { ...opts, capMin: 21, keepGroups: new Set(['piept']) })).toEqual(day);
    expect(mevTopUp(day, day, { ...opts, isLocked: () => true })).toEqual(day);
  });
  it('brings back a needed group the time trim dropped', () => {
    const out = sets(mevTopUp(day, [day[0]!], { ...opts, capMin: 21 }));
    expect(out[CALF]).toBeGreaterThanOrEqual(2);
  });
});

describe('holdToMinutes', () => {
  const ABS = 'Cable Crunch Kneeling';
  const LEGS: Row[] = [{ name: 'Smith Hip Thrust', sets: 3 }, { name: 'Glute Walking Lunge', sets: 2 }, { name: 'Pendulum Squat', sets: 4 }, { name: 'Romanian Deadlift', sets: 4 }, { name: CALF, sets: 4 }, { name: ABS, sets: 2 }];
  const o = { needs: { fese: 3, 'picioare-quads': 4, 'picioare-hamstrings': 3, gambe: 4 }, duration: opts.duration, mayGo: (e: Row) => e.name === ABS };
  it('a day that fits is left alone', () => {
    expect(holdToMinutes(LEGS, { ...o, capMin: 57 })).toEqual(LEGS);
  });
  it('sets above the need, then abs, then the small second lift: every need still met', () => {
    expect(sets(holdToMinutes(LEGS, { ...o, capMin: 54 }))).toEqual({ ...sets(LEGS), 'Romanian Deadlift': 3 });
    expect(sets(holdToMinutes(LEGS, { ...o, capMin: 42 }))).toEqual({ 'Smith Hip Thrust': 3, 'Pendulum Squat': 4, 'Romanian Deadlift': 3, [CALF]: 4 });
  });
  it('abs due today stay', () => {
    expect(sets(holdToMinutes(LEGS, { ...o, mayGo: () => false, capMin: 48 }))[ABS]).toBe(2);
  });
  it('very little time: every group and every main lift stays', () => {
    const out = holdToMinutes(LEGS, { ...o, capMin: 15 });
    expect(opts.duration(out)).toBeLessThanOrEqual(15);
    expect(out.map((e) => e.name)).toEqual(['Smith Hip Thrust', 'Pendulum Squat', 'Romanian Deadlift', CALF]);
  });
});
