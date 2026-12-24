// dp_focus_keeps_minimum_v1 (2026-12-24): a beginner with a chest focus on 3 full-body days got no glute set and 3
// hamstring sets in the first week. With a focus too, every big group has its weekly minimum before the focus takes more.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeOn, firstWeek, groupOf, seed, weekSets } from './plan-check/person.js';
import { EXERCISE_METADATA } from '../../src/engine/exerciseLibrary.js';
import { gluteShare } from '../../src/engine/schedule/gluteCredit.js';

const OFF = { dp_focus_keeps_minimum_v1: false };
const MINIMUM = { piept: 8, spate: 10, umeri: 8, 'picioare-quads': 8, 'picioare-hamstrings': 6, fese: 6 };
const FOCUS = { chest: ['piept'], shoulders: ['umeri'], 'v-taper': ['umeri', 'spate'], upper: ['piept', 'spate', 'umeri'] };
const LOGGED = { log: true };
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

/** Sets of the week; a squat or a hinge is half a glute set, for at most half of the minimum. */
const counted = (week) => {
  const sets = weekSets(week);
  const credit = week.flatMap((w) => w.exercises).reduce((n, e) => n + e.sets * gluteShare(e.engineName), 0);
  return { ...sets, fese: Math.floor((sets.fese ?? 0) + Math.min(MINIMUM.fese / 2, credit)) };
};
const missing = (week) => {
  const sets = counted(week);
  return Object.entries(MINIMUM).reduce((n, [g, min]) => n + Math.max(0, min - (sets[g] ?? 0)), 0);
};
const longest = (week) => Math.max(...week.map((w) => w.estimatedDuration));

describe('a focus leaves every big group its weekly minimum', () => {
  // [who, the person, sets under the minimums that still do not fit]
  it.each([
    ['beginner man, 3 days, chest', { days: 3, sex: 'm', data: { experience: 'incepator', focusPreset: 'chest' } }, 0],
    ['beginner man, 3 days, shoulders', { days: 3, sex: 'm', data: { experience: 'incepator', focusPreset: 'shoulders' } }, 0],
    ['beginner woman, 4 days, v-taper', { days: 4, sex: 'f', data: { experience: 'incepator', age: 25, focusPreset: 'v-taper' } }, 0],
    ['beginner woman, 4 days, upper', { days: 4, sex: 'f', data: { experience: 'incepator', age: 25, focusPreset: 'upper' } }, 0],
    // His one leg day is full: 75 minutes.
    ['advanced man, 4 days, v-taper', { days: 4, sex: 'm', data: { experience: 'avansat', focusPreset: 'v-taper' } }, 1],
  ])('%s', async (_name, p, left) => {
    const plain = await firstWeek({ ...p, data: { ...p.data, focusPreset: 'balanced' } }, undefined, LOGGED);
    const before = await firstWeek(p, OFF, LOGGED);
    const week = await firstWeek(p, undefined, LOGGED);
    expect(missing(week)).toBeLessThanOrEqual(left);
    expect(missing(before)).toBeGreaterThan(left + 1);
    expect(Object.keys(MINIMUM).filter((g) => !(weekSets(week)[g] > 0))).toEqual([]);
    const focus = (w) => FOCUS[p.data.focusPreset].reduce((n, g) => n + (weekSets(w)[g] ?? 0), 0);
    expect(focus(week)).toBeGreaterThanOrEqual(focus(plain) + 2);
    expect(longest(week)).toBeLessThanOrEqual(longest(plain) + 5);
  }, 60000);
});

// The 45 minutes cut the new whole day, with its calf, arm and second glute lift: three sets each left four groups under.
describe('picked minutes: the cut takes what is above its need first', () => {
  it.each([['back', 'spate'], ['shoulders', 'umeri']])('beginner man, 3 days of 45 minutes, %s', async (focusPreset, group) => {
    const p = { days: 3, sex: 'm', time: 45, data: { experience: 'incepator', age: 28, focusPreset } };
    const plain = await firstWeek({ ...p, data: { ...p.data, focusPreset: 'balanced' } }, undefined, LOGGED);
    const before = await firstWeek(p, OFF, LOGGED);
    const week = await firstWeek(p, undefined, LOGGED);
    expect(missing(week)).toBeLessThanOrEqual(missing(before));
    expect(weekSets(week)[group]).toBeGreaterThan(weekSets(plain)[group]);
    expect(longest(week)).toBeLessThanOrEqual(45);
    // The next 45 minutes would leave the calf lift out again: it is not promised for next time.
    expect(week.flatMap((w) => w.leftForNext ?? [])).not.toContain('gambe');
  }, 60000);

  // Upper on Monday had the whole week's chest: on Thursday nobody needed it and its lift went.
  it.each([
    ['intermediar', 'chest', 'piept'], ['avansat', 'chest', 'piept'],
    ['intermediar', 'back', 'spate'], ['intermediar', 'shoulders', 'umeri'], ['intermediar', 'arms', 'triceps'],
  ])('%s man, 4 days, 45 minutes on Thursday, %s: the focus still trains that day', async (experience, focusPreset, group) => {
    const p = { days: 4, sex: 'm', time: { 3: 45 }, data: { experience, focusPreset } };
    const before = await firstWeek(p, OFF, LOGGED);
    const week = await firstWeek(p, undefined, LOGGED);
    const thursday = week[2];
    expect(weekSets([thursday])[group] ?? 0).toBeGreaterThanOrEqual(2);
    expect(thursday.leftForNext ?? []).not.toContain(group);
    expect(thursday.estimatedDuration).toBeLessThanOrEqual(45);
    expect(missing(week)).toBeLessThanOrEqual(missing(before));
  }, 60000);
});

// The focus gave up its second lift, and of press and side raise the raise was the one that left: a week of presses.
describe('a beginner with a shoulder focus still gets a side raise', () => {
  const beginner = (days, sex, focusPreset, age = 30) => ({ days, sex, data: { experience: 'incepator', age, focusPreset } });
  const shoulders = (week) => week.map((w) => w.exercises.filter((e) => groupOf(e) === 'umeri')).filter((day) => day.length > 0);
  const raises = (day) => day.filter((e) => /lateral/i.test(e.engineName)).reduce((n, e) => n + e.sets, 0);

  it.each([
    ['3 days, shoulders', beginner(3, 'm', 'shoulders'), 4], ['2 days, shoulders', beginner(2, 'f', 'shoulders'), 4],
    ['3 days, v-taper', beginner(3, 'f', 'v-taper'), 4],
    ['5 days, shoulders', beginner(5, 'm', 'shoulders'), 3], ['5 days, v-taper', beginner(5, 'f', 'v-taper'), 3],
    ['6 days at 65, v-taper', beginner(6, 'm', 'v-taper', 65), 3],
  ])('%s: on the second day in place of the press', async (_name, p, sets) => {
    const week = await firstWeek(p, undefined, LOGGED);
    expect(shoulders(week).map((day) => day.length)).toEqual(shoulders(week).map(() => 1));
    const [first, second, ...later] = shoulders(week).map(raises);
    expect([first, second]).toEqual([0, sets]);
    expect(later.every((n) => n === 0)).toBe(true);
    expect(weekSets(week).umeri).toBeGreaterThanOrEqual(p.days === 2 ? 7 : MINIMUM.umeri);
  }, 60000);

  it('the week looked at on Monday shows it too; four days with a raise on Monday stay as they are', async () => {
    expect(shoulders(await firstWeek(beginner(3, 'm', 'shoulders'))).map(raises)).toEqual([0, 4, 0]);
    expect(shoulders(await firstWeek(beginner(4, 'm', 'shoulders'), undefined, LOGGED)).map(raises)).toEqual([2, 0]);
  }, 60000);

  it('not when he refused every side raise: the press stays', async () => {
    await seed(beginner(3, 'm', 'shoulders'));
    const refused = Object.keys(EXERCISE_METADATA).filter((n) => /lateral/i.test(n));
    localStorage.setItem('wv2-refusal-counter', JSON.stringify(Object.fromEntries(refused.map((n) => [n, { n: 2, ts: Date.now() }]))));
    const week = [await composeOn(0), await composeOn(2), await composeOn(4)];
    expect(shoulders(week).map(raises)).toEqual([0, 0, 0]);
  }, 60000);
});
