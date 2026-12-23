// dp_beginner_upper_one_each_v1 (plan check 2026-12-23): a beginner's upper day has five lifts and 18 sets.
// Two back lifts a day left the biceps with 0 sets for weeks; three presses left the shoulders with 0.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek, groupOf, weekSets } from './plan-check/person.js';
import { focusUpperNeed, needsWithin, noneAboveNeed, oneLiftEach, upperDayOf } from '../../src/engine/schedule/weeklyMevFloor.js';

const OFF = { dp_beginner_upper_one_each_v1: false };
const person = (focusPreset) => ({ days: 4, sex: 'f', data: { experience: 'incepator', age: 25, focusPreset } });
const MIN = { piept: 8, spate: 10, umeri: 8, triceps: 6, biceps: 8 };
const short = (week) => Object.entries(MIN).filter(([g, min]) => (weekSets(week)[g] ?? 0) < min).map(([g]) => g);
const total = (week) => week.reduce((s, w) => s + w.exercises.reduce((n, e) => n + e.sets, 0), 0);
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('beginner, 4 days, first week', () => {
  it('no focus: only the biceps are under their minimum, and not at zero', async () => {
    const off = await firstWeek(person('balanced'), OFF);
    const on = await firstWeek(person('balanced'));
    expect(short(on)).toEqual(['biceps']);
    expect(short(off).length).toBeGreaterThan(1);
    expect(weekSets(on).biceps).toBeGreaterThanOrEqual(4);
    expect(on.map((w) => w.exercises.length)).toEqual(off.map((w) => w.exercises.length));
    expect(total(on)).toBeLessThanOrEqual(total(off));
    const back = on.flatMap((w) => w.exercises).filter((e) => groupOf(e) === 'spate').map((e) => e.engineName);
    expect(new Set(back).size).toBe(2);
  }, 30000);

  it.each([['chest', 'piept'], ['shoulders', 'umeri'], ['back', 'spate']])('%s focus: every upper group is trained, the focus two sets above a week without one', async (focus, group) => {
    const off = weekSets(await firstWeek(person(focus), OFF));
    expect(Object.keys(MIN).some((g) => !off[g])).toBe(true);
    const week = await firstWeek(person(focus));
    for (const g of Object.keys(MIN)) expect(weekSets(week)[g]).toBeGreaterThanOrEqual(2);
    const plain = weekSets(await firstWeek(person('balanced')));
    expect(weekSets(week)[group]).toBeGreaterThanOrEqual(plain[group] + 2);
    const upper = week.filter((w) => w.sessionType === 'UPPER').map((w) => w.exercises.filter((e) => groupOf(e) === group).length);
    expect(upper).toEqual([2, 1]);
  }, 30000);

  it('maintenance: a row was logged on the first upper day, the second one is a pulldown', async () => {
    const p = person('balanced');
    const week = await firstWeek({ ...p, data: { ...p.data, goal: 'mentenanta' } }, undefined, { log: true });
    const back = week.flatMap((w) => w.exercises).filter((e) => groupOf(e) === 'spate').map((e) => e.engineName);
    expect(back.map((n) => (/pulldown/i.test(n) ? 'pulldown' : 'row'))).toEqual(['row', 'pulldown']);
  }, 30000);
});

describe('the pieces', () => {
  const G = { row: 'spate', pulldown: 'spate', press: 'piept', fly: 'piept', raise: 'umeri', pushdown: 'triceps', curl: 'biceps', crunch: 'core' };
  const each = (names, focus, keepFocusPair, keepSecond, done = [], compound = []) => oneLiftEach({
    exercises: names.map((name) => ({ name, sets: 3 })), groupOf: (n) => G[n], isFocus: (g) => g === focus, keepFocusPair, keepSecond, isDone: (n) => done.includes(n), isCompound: (n) => compound.includes(n),
    pickFor: (g, taken) => Object.keys(G).find((n) => G[n] === g && !taken.has(n)) ?? null,
  }).map((e) => e.name);
  it('a second lift gives way, a missing major goes in front of the arms', () => {
    expect(each(['row', 'press', 'pulldown', 'raise', 'pushdown'], null, true)).toEqual(['row', 'press', 'raise', 'pushdown', 'curl']);
    expect(each(['press', 'row', 'pulldown', 'pushdown', 'curl'], null, true)).toEqual(['press', 'row', 'raise', 'pushdown', 'curl']);
    expect(each(['press', 'fly', 'row', 'raise', 'pushdown'], 'piept', true)).toEqual(['press', 'fly', 'row', 'raise', 'pushdown']);
    expect(each(['press', 'fly', 'row', 'raise', 'pushdown'], 'piept', false)).toEqual(['press', 'row', 'raise', 'pushdown', 'curl']);
    expect(each(['press', 'row', 'raise', 'crunch'], null, true)).toEqual(['press', 'row', 'raise', 'crunch']);
  });
  it('the focus pair stays and a missing big group takes the place of an arm, biceps first', () => {
    expect(each(['press', 'fly', 'pushdown', 'row', 'curl'], 'piept', true)).toEqual(['press', 'fly', 'raise', 'pushdown', 'row']);
  });
  it('of two back lifts the first day keeps the row, the later one the pulldown', () => {
    const day = ['row', 'press', 'pulldown', 'raise', 'pushdown'];
    expect(each(day, null, true, false)).toEqual(['row', 'press', 'raise', 'pushdown', 'curl']);
    expect(each(day, null, false, true)).toEqual(['press', 'pulldown', 'raise', 'pushdown', 'curl']);
  });
  it('on the later day the movement of the first day gives way, also when it is the only back lift', () => {
    expect(each(['pulldown', 'press', 'row', 'raise', 'pushdown'], null, false, true, ['row'])).toEqual(['pulldown', 'press', 'raise', 'pushdown', 'curl']);
    expect(each(['press', 'row', 'raise', 'pushdown', 'curl'], null, false, true, ['row'])).toEqual(['press', 'pulldown', 'raise', 'pushdown', 'curl']);
    expect(each(['press', 'row', 'raise', 'pushdown', 'curl'], null, false, true, ['row', 'pulldown'])).toEqual(['press', 'row', 'raise', 'pushdown', 'curl']);
  });
  it('a triceps press goes in front of the raise and the curl', () => {
    expect(each(['press', 'row', 'raise', 'curl', 'pushdown'], null, false, true, [], ['press', 'row', 'pushdown'])).toEqual(['press', 'row', 'pushdown', 'raise', 'curl']);
  });
  it('what the session cannot hold waits, biceps first', () => {
    expect(needsWithin({ piept: 4, spate: 5, umeri: 4, biceps: 4, triceps: 3 }, 18)).toEqual({ piept: 4, spate: 5, umeri: 4, biceps: 2, triceps: 3 });
    expect(needsWithin({ piept: 4, biceps: 4 }, 0)).toEqual({ piept: 4, biceps: 4 });
  });
  it('the focus takes its extra sets on the first upper day; logged sets count, a missed day is not made up', () => {
    const need = (pos, logged) => focusUpperNeed({ clusters: ['upper', 'lower', 'upper', 'lower'], pos, min: 8, logged });
    expect(need(0, [])).toBe(6);
    expect(need(2, [6])).toBe(4);
    expect(need(2, [4])).toBe(6);
    expect(need(2, [null])).toBe(4);
  });
  it('sets above a need are given up only when the day is full', () => {
    const day = [{ name: 'row', sets: 5 }, { name: 'press', sets: 4 }];
    const sets = (needs, cap) => noneAboveNeed(day, needs, cap, (n) => G[n]).map((e) => e.sets);
    expect(sets({ spate: 4, piept: 4 }, 8)).toEqual([4, 4]);
    expect(sets({ spate: 4, piept: 4 }, 18)).toEqual([5, 4]);
  });
  it('counts the upper days of the week', () => {
    expect([0, 1, 2].map((k) => upperDayOf(['upper', 'lower', 'upper'], k))).toEqual([0, null, 1]);
    expect(upperDayOf(['push', 'pull', 'upper'], 2)).toBeNull();
  });
});
