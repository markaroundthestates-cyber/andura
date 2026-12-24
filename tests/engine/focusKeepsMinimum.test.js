// dp_focus_keeps_minimum_v1 (2026-12-24): a beginner with a chest focus on 3 full-body days got no glute set and 3
// hamstring sets in the first week. With a focus too, every big group has its weekly minimum before the focus takes more.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek, weekSets } from './plan-check/person.js';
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
  }, 60000);
});
