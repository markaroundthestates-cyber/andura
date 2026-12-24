// dp_floor_spare_focus_lift_v1 (plan check 2026-12-23): a beginner with a chest focus on 4 days got two
// presses and a fly on both upper days, two sets each, and no shoulder lift all week. Off by default:
// over the wide grid the weeks without a direct biceps set went up (95 to 101 of 253).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek, weekSets } from './plan-check/person.js';

const BEGINNER = { days: 4, sex: 'f', data: { experience: 'incepator', age: 25, focusPreset: 'chest' } };
const ALONE = { dp_beginner_upper_one_each_v1: false, dp_focus_keeps_minimum_v1: false }; // each trains the shoulders by itself
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('the third focus lift gives its place to a group with none', () => {
  it('beginner, chest focus, 4 days: shoulders are trained and chest keeps its minimum', async () => {
    const off = await firstWeek(BEGINNER, ALONE);
    expect(weekSets(off).umeri ?? 0).toBe(0);
    const on = await firstWeek(BEGINNER, { ...ALONE, dp_floor_spare_focus_lift_v1: true });
    expect(weekSets(on).umeri).toBeGreaterThanOrEqual(6);
    expect(weekSets(on).piept).toBeGreaterThanOrEqual(8);
    expect(on.map((w) => w.exercises.length)).toEqual(off.map((w) => w.exercises.length)); // a swap, nothing added
  }, 30000);
});
