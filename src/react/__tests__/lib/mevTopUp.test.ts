// Weekly minimum floor (dp_weekly_mev_floor_v1) - the set counts, inside his minutes.
import { describe, it, expect } from 'vitest';
import { cutToNeeds, holdToMinutes, mevTopUp } from '../../lib/mevTopUp';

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
  it('dp_focus_keeps_minimum_v1: the focus gives what it has over its need, its first group one set less', () => {
    const full = { ...opts, maxSets: 7, focusGives: true };
    expect(sets(mevTopUp(day, day, { ...full, keepGroups: new Set(['piept']) }))).toEqual({ [CHEST]: 4, [CALF]: 3 });
    expect(sets(mevTopUp(day, day, { ...full, keepGroups: new Set(['spate', 'piept']) }))).toEqual({ [CHEST]: 3, [CALF]: 4 });
  });
  it('brings back a needed group the time trim dropped', () => {
    const out = sets(mevTopUp(day, [day[0]!], { ...opts, capMin: 21 }));
    expect(out[CALF]).toBeGreaterThanOrEqual(2);
  });
  describe('mayLeave: a full day where every lift is at its smallest', () => {
    const [ROW, PULL] = ['T-Bar Row Machine', 'Lat Pulldown'];
    const full: Row[] = [{ name: CHEST, sets: 3 }, { name: ROW, sets: 2 }, { name: PULL, sets: 2 }, { name: CALF, sets: 2 }];
    const o = { ...opts, needs: { piept: 3, spate: 2, gambe: 4 }, maxSets: 9 };
    it('the second back lift leaves and the calves get their sets; without it nothing moves', () => {
      expect(mevTopUp(full, full, o)).toEqual(full);
      expect(sets(mevTopUp(full, full, { ...o, mayLeave: () => true }))).toEqual({ [CHEST]: 3, [ROW]: 2, [CALF]: 4 });
    });
    it('a lift its group needs today, a focus lift and one that may not leave stay', () => {
      expect(mevTopUp(full, full, { ...o, needs: { ...o.needs, spate: 4 }, mayLeave: () => true })).toEqual(full);
      expect(mevTopUp(full, full, { ...o, keepGroups: new Set(['spate']), mayLeave: () => true })).toEqual(full);
      expect(sets(mevTopUp(full, full, { ...o, mayLeave: (e) => e.name === ROW }))).toEqual({ [CHEST]: 3, [PULL]: 2, [CALF]: 4 });
    });
    it('the first lift of the day never leaves', () => {
      const led: Row[] = [{ name: ROW, sets: 2 }, { name: CHEST, sets: 3 }, { name: PULL, sets: 2 }, { name: CALF, sets: 2 }];
      expect(mevTopUp(led, led, { ...o, mayLeave: (e) => e.name === ROW })).toEqual(led);
    });
    it('the last press of a day stays and gives one set, also when Monday already gave the chest its week', () => {
      const upper: Row[] = [
        { name: PULL, sets: 3 }, { name: 'Flat Barbell Bench', sets: 3 }, { name: ROW, sets: 2 }, { name: CHEST, sets: 2 },
        { name: 'Close-Grip Bench Press', sets: 3 }, { name: 'DB Lateral Raise', sets: 3 }, { name: 'Bayesian Curl', sets: 2 },
      ];
      const out = sets(mevTopUp(upper, upper, {
        ...opts, needs: { spate: 5, triceps: 3, umeri: 4, biceps: 4 }, maxSets: 18, setFloor: (e) => e.sets, mayLeave: () => true,
      }));
      expect(out).toEqual({ [PULL]: 3, 'Flat Barbell Bench': 2, [ROW]: 2, 'Close-Grip Bench Press': 3, 'DB Lateral Raise': 4, 'Bayesian Curl': 4 });
    });
    /** A full day: every lift at its smallest, the calves have two sets of `need`. */
    const legs = (need: number, ...rows: Row[]) => {
      const list = [...rows, { name: CALF, sets: 2 }];
      return sets(mevTopUp(list, list, { ...opts, needs: { gambe: need }, maxSets: list.reduce((n, e) => n + e.sets, 0), setFloor: (e) => e.sets, mayLeave: () => true }));
    };
    const [SQUAT, EXTENSION, THRUST, CRUNCH] = ['Barbell Back Squat (High Bar)', 'Leg Extension', 'Hip Thrust', 'Cable Crunch Kneeling'];
    it('a muscle\'s only lift gives sets down to two and leaves last, when nothing else pays for the calves', () => {
      expect(legs(3, { name: EXTENSION, sets: 3 }, { name: THRUST, sets: 3 })).toEqual({ [EXTENSION]: 3, [THRUST]: 2, [CALF]: 3 });
      expect(legs(4, { name: EXTENSION, sets: 3 }, { name: THRUST, sets: 3 })).toEqual({ [EXTENSION]: 3, [CALF]: 4 });
    });
    it('the only glute lift leaves when a squat stays, and abs before the press gives a set', () => {
      expect(legs(3, { name: SQUAT, sets: 3 }, { name: THRUST, sets: 3 })).toEqual({ [SQUAT]: 3, [CALF]: 3 });
      expect(legs(3, { name: SQUAT, sets: 3 }, { name: CHEST, sets: 3 }, { name: CRUNCH, sets: 2 })).toEqual({ [SQUAT]: 3, [CHEST]: 3, [CALF]: 3 });
    });
  });
});

describe('cutToNeeds', () => {
  const ROW = 'T-Bar Row Machine';
  const whole: Row[] = [{ name: CHEST, sets: 4 }, { name: ROW, sets: 5 }, { name: CALF, sets: 4 }];
  const cut = whole.map((e) => ({ ...e, sets: 3 }));
  const o = { ...opts, capMin: 27, needs: { piept: 4, spate: 5 } };
  it('a lift nobody needs today leaves for the ones under their need', () => {
    expect(sets(cutToNeeds(whole, cut, o))).toEqual({ [CHEST]: 4, [ROW]: 5 });
  });
  it('never more sets on a lift than on the whole day, never past his minutes', () => {
    const out = cutToNeeds(whole, cut, { ...o, needs: { piept: 9, spate: 9 } });
    for (const e of out) expect(e.sets).toBeLessThanOrEqual(sets(whole)[e.name]!);
    expect(opts.duration(out)).toBeLessThanOrEqual(27);
  });
  it('the focus group that leads the day keeps its last lift, also with its week done', () => {
    const done = { ...o, needs: { piept: 0, spate: 5, gambe: 4 }, keepGroups: new Set(['piept']), focusGives: true };
    expect(sets(cutToNeeds(whole, cut, done))).toEqual({ [ROW]: 5, [CALF]: 4 });
    expect(sets(cutToNeeds(whole, cut, { ...done, lead: 'piept' }))).toEqual({ [CHEST]: 2, [ROW]: 4, [CALF]: 3 });
  });
  it('a cut that meets the needs stays as it is', () => {
    expect(cutToNeeds(whole, cut, { ...o, needs: { piept: 3, spate: 3, gambe: 3 } })).toEqual(cut);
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
