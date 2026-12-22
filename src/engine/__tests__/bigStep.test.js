// dp_big_step_one_set_v1 — dumbbells that go 20 -> 24: one set there, the others follow.
import { describe, it, expect, beforeEach } from 'vitest';
import { bigStepShape } from '../dp/bigStep.js';
import { buildSwappedExercise } from '../../react/lib/scheduleAdapterAggregate.compose';
import { upsertGym, setActiveGym } from '../dp/gymProfile.js';
import { pinPain } from '../dp/painMemory.js';
import { DB } from '../../db.js';

const DAY = 86400000;
const NOW = Date.now();
const LIFT = 'DB Shoulder Press';
const day = (daysAgo, sets, ex = LIFT, extra = {}) => sets.map(([w, reps, rpe = 7.5], k) => {
  const ts = NOW - daysAgo * DAY + k * 180000;
  return { ex, w, kg: w, reps: String(reps), rpe, set: k + 1, sets: 1, ts, session: NOW - daysAgo * DAY, date: new Date(ts).toISOString().slice(0, 10), rk: w, ...extra };
}).reverse();
const kgs = (shape) => shape?.map((s) => s.kg) ?? null;
const rir = (rpe) => (rpe <= 6.5 ? 3 : rpe <= 7.5 ? 1 : 0);
const shape = (rows, over = {}) => bigStepShape(rows, { kg: 24, reps: 8, sets: 3, rMin: 6, now: NOW, prev: () => 20, rirOf: rir, ...over });
const straight = (d, reps = 11) => day(d, [[20, reps], [20, reps], [20, reps - 1]]);

describe('bigStepShape', () => {
  it('first time: one set at 24, for reps he can do, the others at 20', () => {
    const s = shape([...straight(3), ...straight(6)]);
    expect(kgs(s)).toEqual([24, 20, 20]);
    expect(s[0].reps).toBeGreaterThanOrEqual(3);
    expect(s[0].reps).toBeLessThanOrEqual(6);
  });
  it('the second set moves over once he can do it there, then the third', () => {
    expect(kgs(shape([...day(3, [[24, 6, 8.5], [20, 12], [20, 11]]), ...straight(6)]))).toEqual([24, 20, 20]);
    const two = shape([...day(3, [[24, 8, 7.5], [20, 12], [20, 11]]), ...straight(6)]);
    expect(kgs(two)).toEqual([24, 24, 20]);
    expect(two[1]).toMatchObject({ reps: 7, hold: true });
    expect(kgs(shape([...day(3, [[24, 9], [24, 8], [20, 12]]), ...straight(6)]))).toEqual([24, 24, 24]);
  });
  it('strong enough for all of them at once, or there already: the plan as it is', () => {
    expect(shape(day(3, [[20, 16, 6.5], [20, 16, 6.5], [20, 16, 6.5]]))).toBeNull();
    expect(shape([...day(3, [[24, 8], [24, 8], [24, 7]]), ...day(6, [[24, 8], [24, 7], [24, 7]])])).toBeNull();
  });
  it('a small step (80 -> 85), a break, a deload week, a top-set lifter: not touched', () => {
    expect(shape(day(3, [[80, 8], [80, 8], [80, 8]]), { kg: 85, prev: () => 80 })).toBeNull();
    expect(shape(straight(25))).toBeNull();
    expect(shape(day(3, [[20, 11], [20, 11], [20, 11]], LIFT, { dl: true }))).toBeNull();
    expect(shape([...day(3, [[20, 11], [16, 12], [16, 12]]), ...day(6, [[20, 11], [16, 12], [16, 12]])])).toBeNull();
  });
});

describe('the plan he sees', () => {
  const set = (flags = {}) => {
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify(flags));
    upsertGym({ id: 'g', name: 'G', stacks: { dumbbell: [4, 8, 12, 16, 20, 24, 28, 32] } });
    setActiveGym('g');
    DB.set('logs', [...straight(3), ...straight(6), ...straight(9)]);
  };
  const plan = () => buildSwappedExercise(LIFT, 0, 'x', 3);
  beforeEach(() => set());

  it('20 -> 24: three sets there before, one set now', () => {
    const now = plan();
    expect(now.targetKg).toBe(24);
    expect(kgs(now.setTargets)).toEqual([24, 20, 20]);
    set({ dp_big_step_one_set_v1: false });
    expect(plan()).toMatchObject({ targetKg: 24 });
    expect(plan().setTargets).toBeUndefined();
  });
  it('pain on the lift: today plan', () => {
    pinPain(LIFT, { region: 'shoulder' });
    expect(plan().setTargets).toBeUndefined();
  });
});
