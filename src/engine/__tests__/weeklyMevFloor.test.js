// Weekly minimum floor (dp_weekly_mev_floor_v1) - the pure steps + the composed week.
import { describe, it, expect } from 'vitest';
import {
  fullbodyDayNeeds, fullbodySlotPlan, seatNeeds, setsByWeekday, shortDayNeeds, weekDayNeeds, weeklyMinimums,
} from '../schedule/weeklyMevFloor.js';

const ORDER = ['piept', 'spate', 'umeri', 'picioare-quads', 'picioare-hamstrings', 'fese', 'gambe', 'biceps', 'triceps'];
const groupsFor = (maintenanceDose) => {
  const m = weeklyMinimums({ maintenanceDose });
  return ORDER.map((g) => ({ g, min: m[g] }));
};
const NONE = new Set();

describe('weeklyMinimums', () => {
  it('is the MEV table, or 4 sets a week on the maintenance dose', () => {
    expect(weeklyMinimums()).toMatchObject({ spate: 10, piept: 8, fese: 6, gambe: 8, triceps: 6 });
    expect(new Set(Object.values(weeklyMinimums({ maintenanceDose: true })))).toEqual(new Set([4]));
  });
});

describe('weekDayNeeds', () => {
  const week = [{ day: 0, cluster: 'push' }, { day: 2, cluster: 'pull' }, { day: 4, cluster: 'legs' }];
  const minimums = weeklyMinimums();

  it('a single leg day needs the whole weekly minimum of the leg groups', () => {
    const n = weekDayNeeds({ week, today: 4, minimums, logged: {} });
    expect(n).toMatchObject({ 'picioare-quads': 8, fese: 6, gambe: 8 });
    expect(n.piept).toBeUndefined();
  });

  it('two days share the minimum; a short first day is made up, a skipped one is not', () => {
    const two = [{ day: 0, cluster: 'legs' }, { day: 3, cluster: 'legs' }];
    const first = weekDayNeeds({ week: two, today: 0, minimums, logged: {} });
    const skipped = weekDayNeeds({ week: two, today: 3, minimums, logged: {} });
    expect(first.gambe + skipped.gambe).toBe(8);
    const short = weekDayNeeds({ week: two, today: 3, minimums, logged: { 0: { gambe: 2 } } });
    expect(short.gambe).toBe(6);
    const done = weekDayNeeds({ week: two, today: 3, minimums, logged: { 0: { gambe: 8 } } });
    expect(done.gambe).toBeUndefined();
  });
});

describe('setsByWeekday', () => {
  it('counts this week before today only', () => {
    const wed = new Date(2026, 11, 23, 18);
    const at = (d) => new Date(2026, 11, d, 18).getTime();
    const rows = [{ ex: 'a', ts: at(20) }, { ex: 'a', ts: at(21) }, { ex: 'a', ts: at(21) }, { ex: 'a', ts: at(23) }];
    expect(setsByWeekday(rows, wed, 2, () => 'piept')).toEqual({ 0: { piept: 2 } });
  });
});

describe('fullbodySlotPlan', () => {
  const plan = (o) => fullbodySlotPlan({
    groups: groupsFor(o.maintenanceDose), slots: 5, n: 3, maxDaySets: 18, beginner: true, maintenanceDose: false, emphasized: NONE, ...o,
  });
  const load = (p, n) => Array.from({ length: n }, (_, d) => Object.values(p.days).filter((x) => x.includes(d)).length);

  it('maintenance, 3 days x 5 slots: every group trains, no day over its slots', () => {
    const p = plan({ maintenanceDose: true });
    expect(Object.keys(p.days).sort()).toEqual([...ORDER].sort());
    expect(Math.max(...load(p, 3))).toBeLessThanOrEqual(5);
  });

  it('beginner who builds, 3 days: the big groups reach MEV, calves get a day', () => {
    const p = plan({});
    for (const g of ORDER.slice(0, 6)) expect(p.weekly[g]).toBe(weeklyMinimums()[g]);
    expect(p.days.gambe).toHaveLength(1);
    expect(Math.max(...load(p, 3))).toBeLessThanOrEqual(5);
  });

  it('60+ with 15 sets a session: the big groups first, no slot for calves and arms', () => {
    const p = plan({ maxDaySets: 15 });
    for (const g of ORDER.slice(0, 6)) expect(p.days[g].length).toBeGreaterThanOrEqual(2);
    expect(p.days.gambe).toBeUndefined();
  });

  it('2 days x 5 slots: one day for every group', () => {
    const p = plan({ n: 2 });
    for (const g of ORDER) expect(p.days[g].length).toBeGreaterThanOrEqual(1);
  });

  it('a focus on 8 slots leaves room for the groups outside it', () => {
    const p = plan({ slots: 8, beginner: false, emphasized: new Set(['piept', 'umeri']) });
    for (const g of ORDER) expect(p.weekly[g]).toBe(weeklyMinimums()[g]);
  });

  it('the day asks for what earlier days left', () => {
    const p = { days: { fese: [0, 2] }, perDay: { fese: 3 }, weekly: { fese: 6 } };
    expect(fullbodyDayNeeds({ ...p, k: 1, logged: [null, null, null] })).toEqual({});
    expect(fullbodyDayNeeds({ ...p, k: 2, logged: [null, null, null] })).toEqual({ fese: 3 });
    expect(fullbodyDayNeeds({ ...p, k: 2, logged: [{ fese: 2 }, null, null] })).toEqual({ fese: 4 });
  });
});

describe('shortDayNeeds', () => {
  it('arms and calves wait; the glutes too while a glute day and squats are still to come', () => {
    const plan = { days: { fese: [0, 2], 'picioare-quads': [1, 2], piept: [0, 1] }, waits: ['gambe', 'biceps'] };
    const needs = { piept: 4, fese: 3, gambe: 3, biceps: 3 };
    const wait = { gambe: 0, biceps: 0 }; // 0 = not named as left for next time either, the glutes are
    expect(shortDayNeeds(needs, plan, 0, false)).toEqual({ piept: 4, ...wait });
    expect(shortDayNeeds(needs, plan, 2, false)).toEqual({ piept: 4, fese: 3, ...wait });
    expect(shortDayNeeds(needs, plan, 0, true)).toEqual({ piept: 4, fese: 3, ...wait });
  });
});

describe('seatNeeds', () => {
  const G = { press: 'piept', fly: 'piept', curl: 'biceps', calf: 'gambe' };
  const run = (exercises, cap, held = () => false) => seatNeeds({
    exercises, cap, needs: { piept: 4, gambe: 4 }, groupOf: (n) => G[n], isHeld: held,
    isIsolation: (n) => n !== 'press', pickFor: (g) => (g === 'gambe' ? 'calf' : null),
  });
  const day = [{ name: 'press', sets: 4 }, { name: 'fly', sets: 3 }];

  it('swaps a second exercise its group can spare', () => {
    expect(run(day, 8)).toEqual({ exercises: [day[0], { name: 'calf', sets: 3 }], added: [] });
  });
  it('adds one only when nothing can give way, never past the cap', () => {
    expect(run(day, 8, () => true).added).toEqual(['calf']);
    expect(run(day, 2, () => true).exercises).toEqual(day);
  });
  it('dp_focus_keeps_minimum_v1: a second lift when one cannot hold the need, paid by a spare focus lift', () => {
    const M = { squat: 'quads', ext: 'quads', press: 'piept', fly: 'piept', cable: 'piept' };
    const legs = [{ name: 'squat', sets: 4 }, { name: 'press', sets: 4 }, { name: 'fly', sets: 3 }, { name: 'cable', sets: 2 }];
    const seat = (need, isFocus) => seatNeeds({
      exercises: legs, cap: 4, needs: { quads: need, piept: 6 }, groupOf: (n) => M[n], isHeld: (n) => M[n] === 'piept',
      isIsolation: (n) => n !== 'press' && n !== 'squat', pickFor: (g) => (g === 'quads' ? 'ext' : null), isFocus,
    }).exercises.map((e) => e.name);
    const focus = (n) => M[n] === 'piept';
    expect(seat(8, focus)).toEqual(['squat', 'press', 'fly', 'ext']);
    expect(seat(6, focus)).toEqual(['squat', 'press', 'fly', 'cable']); // one set short is no reason for a lift
    expect(seat(8, null)).toEqual(['squat', 'press', 'fly', 'cable']);
  });
});
