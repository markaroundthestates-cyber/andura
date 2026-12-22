// Weekly minimum floor (dp_weekly_mev_floor_v1) - the set counts, inside his minutes.
import { describe, it, expect } from 'vitest';
import { mevTopUp } from '../../lib/mevTopUp';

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
