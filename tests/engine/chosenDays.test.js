// dp_chosen_days_kept_v1 (founder 2026-12-23): the days he chose are respected. 60+ was held to three
// days, maintenance and beginners to four, and the days over that had no workout behind them.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { composeOn, finish, firstWeek, groupOf, seed, weekSets } from './plan-check/person.js';
import { getTodayWorkout } from '../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../src/react/lib/planCache';
import { recordPainReport } from '../../src/engine/injuredDayCap.js';
import { useScheduleStore, weekStartIso } from '../../src/react/stores/scheduleStore';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';

const OLD = { dp_chosen_days_kept_v1: false };
const MIN = { piept: 8, spate: 10, 'picioare-quads': 8, 'picioare-hamstrings': 6, umeri: 8, biceps: 8, triceps: 6, gambe: 8 };
const PEOPLE = {
  'woman of 65, 4 days': { days: 4, sex: 'f', limit: 3, data: { age: 65, experience: 'incepator' } },
  'man of 65, 5 days': { days: 5, sex: 'm', limit: 3, data: { age: 65, experience: 'incepator' }, min: 1 },
  'woman of 65, maintenance, 5 days': { days: 5, sex: 'f', limit: 3, data: { age: 65, goal: 'mentenanta' } },
  'man of 65 without equipment, 5 days': { days: 5, sex: 'm', limit: 3, data: { age: 65, equipmentProfile: ['bodyweight'] } },
  'maintenance at 45, 5 days': { days: 5, sex: 'm', limit: 4, data: { age: 45, goal: 'mentenanta' }, min: 1 },
  'beginner of 45, 5 days': { days: 5, sex: 'f', limit: 4, data: { age: 45, experience: 'incepator' }, min: 1 },
  'woman of 65, shoulders and back focus, no equipment, 4 days': { days: 4, sex: 'f', limit: 3, data: { age: 65, experience: 'incepator', goal: 'slabire', focusPreset: 'v-taper', equipmentProfile: ['bodyweight'] } },
  'woman of 65, 6 days': { days: 6, sex: 'f', limit: 3, data: { age: 65, experience: 'incepator' }, min: 1 },
};
const setsOf = (w) => w.exercises.reduce((n, e) => n + e.sets, 0);
const heavy = (w) => new Set(Object.entries(weekSets([w])).filter(([g, n]) => g !== 'core' && n >= 3).map(([g]) => g));
const START = { 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };

afterAll(() => { vi.useRealTimers(); localStorage.clear(); });

describe('every chosen day has a workout', () => {
  it.each(Object.entries(PEOPLE))('%s', async (_n, p) => {
    const before = await firstWeek(p, OLD);
    const week = await firstWeek(p);
    expect(before.length).toBe(p.limit);
    expect(week.length).toBe(p.days);
    for (const w of week) {
      expect(w.exercises.length).toBeGreaterThanOrEqual(4);
      expect(setsOf(w)).toBeGreaterThanOrEqual(8);
    }
    // More days, shorter ones.
    const longest = (/** @type {any[]} */ x) => Math.max(...x.map((w) => w.estimatedDuration));
    expect(longest(week)).toBeLessThanOrEqual(longest(before) + 3);
    // No group worked hard two days in a row.
    week.forEach((w, i) => {
      if (i === 0 || START[p.days][i] - START[p.days][i - 1] !== 1) return;
      const last = heavy(week[i - 1]);
      expect(w.exercises.map(groupOf).filter((g) => last.has(g) && heavy(w).has(g))).toEqual([]);
    });
    const sets = weekSets(week);
    if (p.min) for (const [g, n] of Object.entries(MIN)) expect([g, sets[g] >= n]).toEqual([g, true]);
  }, 60000);

  it.each([[3, 65, 'masa'], [4, 45, 'mentenanta']])('%i days at %i (%s), within the old limit: the same week', async (days, age, goal) => {
    const p = { days, sex: 'f', data: { age, goal, experience: 'incepator' } };
    const brief = (/** @type {any[]} */ x) => JSON.stringify(x.map((w) => w.exercises.map((e) => [e.engineName, e.sets, e.targetReps, e.targetKg])));
    expect(brief(await firstWeek(p))).toBe(brief(await firstWeek(p, OLD)));
  }, 60000);

  it('a severe pain still frees days; training there anyway gives a workout, not an empty plan', async () => {
    await seed({ days: 5, sex: 'm', data: { age: 45 } });
    recordPainReport('lombar', 3);
    const plans = [];
    for (const d of START[5]) plans.push([d, await composeOn(d)]);
    const free = plans.find(([, x]) => x === null);
    expect(plans.filter(([, x]) => x !== null).length).toBe(3);
    await composeOn(free[0]);
    invalidatePlanCache();
    expect((await getTodayWorkout({ trainOnRestDay: true })).exercises.length).toBeGreaterThan(0);
  }, 60000);
});

// dp_kept_days_minimum_v1 (final review 2026-12-23): the four days kept the sets and minutes of a day of
// the three-day week: strength at 65 was at chest 5 of 8 and back 6 of 10, then 4 and 4 from the second week.
describe('over 60 on four days: the weekly minimum of the big groups', () => {
  const FEW = { dp_kept_days_minimum_v1: false };
  const BIG = { piept: 8, spate: 10, umeri: 8, 'picioare-quads': 8, 'picioare-hamstrings': 6 };
  const man = (/** @type {object} */ data) => ({ days: 4, sex: 'm', data: { age: 65, weight: 80, ...data } });
  const under = (/** @type {any[]} */ week) => {
    const sets = weekSets(week);
    return Object.entries(BIG).filter(([g, n]) => (sets[g] ?? 0) < n).map(([g]) => `${g} ${sets[g] ?? 0}`);
  };
  const longest = (/** @type {any[]} */ week) => Math.max(...week.map((w) => w.estimatedDuration));

  it.each([
    ['strength, intermediate', { goal: 'forta', experience: 'intermediar' }],
    ['muscle gain, advanced', { goal: 'masa', experience: 'avansat' }],
  ])('%s', async (_n, data) => {
    const week = await firstWeek(man(data), undefined, { log: true });
    expect(under(week)).toEqual([]);
    expect(under(await firstWeek(man(data), FEW, { log: true }))).not.toEqual([]);
    for (const w of week) expect(setsOf(w)).toBeLessThanOrEqual(22);
    expect(longest(week)).toBeLessThanOrEqual(90);
  }, 60000);

  // Strength rests are over four minutes; from the second week, in his own pace, a leg day was 100 minutes
  // and an upper one 105 (112 for a slower man).
  it.each([
    ['man of 75, lower focus', 'm', 'lower', { 'picioare-quads': 8, 'picioare-hamstrings': 6, fese: 6, piept: 8, umeri: 8 }],
    ['woman of 75, lower focus', 'f', 'lower', { 'picioare-quads': 8, 'picioare-hamstrings': 6, fese: 6 }],
    ['man of 75, upper focus', 'm', 'upper', { piept: 8, spate: 9, umeri: 6, 'picioare-quads': 8, 'picioare-hamstrings': 6 }],
  ])('strength, %s: no day over 90 minutes in his own pace', async (_n, sex, focusPreset, min) => {
    const first = await firstWeek({ days: 4, sex, data: { age: 75, weight: sex === 'm' ? 82 : 68, goal: 'forta', focusPreset } }, undefined, { log: true });
    useWorkoutStore.setState((s) => ({ sessionsHistory: s.sessionsHistory.map((x, i) => ({ ...x, durationMin: first[i].estimatedDuration })) }));
    vi.setSystemTime(new Date(2026, 8, 14, 8));
    useScheduleStore.setState({ weekStartISO: weekStartIso(), days: useScheduleStore.getState().days });
    const week = [];
    for (const d of START[4]) { const w = await composeOn(7 + d); week.push(w); finish(w); }
    expect(longest(week)).toBeLessThanOrEqual(90);
    expect(longest(week)).toBeGreaterThan(80);
    const sets = weekSets(week);
    for (const [g, n] of Object.entries(min)) expect([g, sets[g] >= n]).toEqual([g, true]);
    for (const g of ['spate', 'biceps', 'triceps', 'gambe', 'core']) expect([g, sets[g] > 0]).toEqual([g, true]);
  }, 60000);

  it.each([
    ['a beginner of 65, muscle gain, keeps 17 sets', { days: 4, sex: 'm', data: { age: 65, experience: 'incepator' } }],
    ['three days at 65', { days: 3, sex: 'm', data: { age: 65, goal: 'forta' } }],
    ['four days at 45', { days: 4, sex: 'm', data: { age: 45, goal: 'forta' } }],
  ])('%s: the same week', async (_n, p) => {
    const brief = (/** @type {any[]} */ x) => JSON.stringify(x.map((w) => w.exercises.map((e) => [e.engineName, e.sets, e.targetReps, e.targetKg])));
    expect(brief(await firstWeek(p))).toBe(brief(await firstWeek(p, FEW)));
  }, 60000);
});
