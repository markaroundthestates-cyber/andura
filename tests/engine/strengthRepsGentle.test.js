// dp_strength_reps_gentle_v1 (plan check 2026-12-23): with the strength goal a first-week beginner and
// a 65-year-old were asked for triples on every machine. They get 5-8, with a first load that fits.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek } from './plan-check/person.js';
import { getExerciseMetadata } from '../../src/engine/exerciseLibrary.js';

const OFF = { dp_strength_reps_gentle_v1: false };
const person = (data) => ({ days: 3, sex: 'm', data: { goal: 'forta', ...data } });
const loaded = (week) => week.flatMap((w) => w.exercises)
  .filter((e) => !e.isBodyweight && getExerciseMetadata(e.engineName).tier === 1);
const lowest = (week) => Math.min(...loaded(week).map((e) => e.targetReps));
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('strength goal, first week', () => {
  it.each([
    ['beginner of 28', { experience: 'incepator', age: 28 }],
    ['beginner of 65', { experience: 'incepator', age: 65 }],
    ['advanced lifter of 65', { experience: 'avansat', age: 65 }],
  ])('%s: five reps or more, never a heavier first load', async (_name, data) => {
    const off = await firstWeek(person(data), { ...OFF, dp_session_back_load_v1: false });
    expect(lowest(off)).toBe(3);
    const on = await firstWeek(person(data));
    expect(lowest(on)).toBe(5);
    const before = Object.fromEntries(loaded(off).map((e) => [e.engineName, e.targetKg]));
    const same = loaded(on).filter((e) => before[e.engineName] > 0);
    expect(same.length).toBeGreaterThan(3);
    for (const e of same) expect(e.targetKg).toBeLessThanOrEqual(before[e.engineName]);
    expect(same.some((e) => e.targetKg < before[e.engineName])).toBe(true);
  }, 30000);

  it.each([
    ['intermediate of 35', { experience: 'intermediar', age: 35 }],
    ['advanced of 59', { experience: 'avansat', age: 59 }],
  ])('%s starts gently too, and had the low reps before dp_session_back_load_v1', async (_name, data) => {
    expect(lowest(await firstWeek(person(data), { dp_session_back_load_v1: false }))).toBe(3);
    expect(lowest(await firstWeek(person(data)))).toBe(5);
  }, 30000);
});
