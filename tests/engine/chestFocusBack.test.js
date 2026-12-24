// dp_chest_focus_two_back_v1 (plan check 2026-12-23): a chest focus kept one lat lift a day, so on 5 days
// the back ended at 8 of its 10 weekly sets on a pull day of under 40 minutes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek, weekSets } from './plan-check/person.js';

const P = { days: 5, sex: 'm', data: { focusPreset: 'chest' } };
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('chest focus on 5 days', () => {
  it('the back reaches its weekly minimum and the chest still leads', async () => {
    const off = weekSets(await firstWeek(P, { dp_chest_focus_two_back_v1: false, dp_focus_keeps_minimum_v1: false }));
    expect(off.spate).toBeLessThan(10);
    const week = await firstWeek(P);
    const on = weekSets(week);
    expect(on.spate).toBeGreaterThanOrEqual(10);
    expect(on.piept).toBe(off.piept);
    expect(on.piept).toBeGreaterThan(on.spate);
    for (const w of week) expect(w.estimatedDuration).toBeLessThanOrEqual(75);
  }, 30000);
});
