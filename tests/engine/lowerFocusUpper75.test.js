// dp_lower_focus_upper_75_v1 (plan check 2026-12-23): the second upper day of a 5-day lower focus came out
// at 77 minutes for a 25-year-old. Sets above the weekly minimum go until it is 75.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek, weekSets } from './plan-check/person.js';
import { shaveToMinutes } from '../../src/react/lib/mevTopUp';

const P = { days: 5, sex: 'm', data: { age: 25, focusPreset: 'lower' } };
const MIN = { piept: 8, spate: 10, umeri: 8, biceps: 8, triceps: 6, 'picioare-quads': 8, 'picioare-hamstrings': 6, fese: 6, gambe: 8 };
// An ordinary week: the lighter rule for the very first week already keeps this day at 71 minutes.
const ORDINARY = { dp_week_from_first_session_v1: false };
const longest = (week) => Math.max(...week.filter((w) => w.sessionType === 'UPPER').map((w) => w.estimatedDuration));
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('lower focus on 5 days', () => {
  it('no upper day over 75 minutes, every group at its minimum, the same lifts', async () => {
    const off = await firstWeek(P, { ...ORDINARY, dp_lower_focus_upper_75_v1: false });
    expect(longest(off)).toBeGreaterThan(75);
    const on = await firstWeek(P, ORDINARY);
    expect(longest(on)).toBeLessThanOrEqual(75);
    for (const [g, min] of Object.entries(MIN)) expect(weekSets(on)[g]).toBeGreaterThanOrEqual(min);
    expect(on.map((w) => w.exercises.map((e) => e.engineName))).toEqual(off.map((w) => w.exercises.map((e) => e.engineName)));
  }, 30000);

  it('stops at the need of the day even when the day stays long', () => {
    const day = [{ name: 'Lat Pulldown', sets: 4 }, { name: 'Cable Curl', sets: 4 }];
    const out = shaveToMinutes(day, { needs: { spate: 4, biceps: 3 }, capMin: 1, duration: (xs) => xs.reduce((n, e) => n + e.sets, 0) });
    expect(out.map((e) => e.sets)).toEqual([4, 3]);
  });
});
