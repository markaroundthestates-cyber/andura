// dp_lower_focus_two_upper_v1 (plan check 2026-12-23): lower focus on 5 days had one day for the back and
// the biceps (4-6 of 10 and 4 of 8 weekly sets) next to a push day.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek, weekSets } from './plan-check/person.js';

const P = { days: 5, sex: 'f', data: { focusPreset: 'lower' } };
const minutes = (week) => week.reduce((s, w) => s + w.estimatedDuration, 0);
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('lower focus on 5 days', () => {
  it('two upper days: biceps and shoulders at their minimum, back and legs not lower', async () => {
    const off = await firstWeek(P, { dp_lower_focus_two_upper_v1: false, dp_focus_keeps_minimum_v1: false });
    const on = await firstWeek(P);
    const [a, b] = [weekSets(off), weekSets(on)];
    expect(a.biceps).toBeLessThan(8);
    expect(b.biceps).toBeGreaterThanOrEqual(8);
    expect(b.spate).toBeGreaterThanOrEqual(a.spate);
    for (const g of ['umeri', 'piept']) expect(b[g]).toBeGreaterThanOrEqual(8);
    expect(b.triceps).toBeGreaterThanOrEqual(6);
    for (const g of ['fese', 'picioare-quads', 'picioare-hamstrings']) expect(b[g]).toBeGreaterThanOrEqual(a[g]);
    expect(minutes(on) - minutes(off)).toBeLessThanOrEqual(20);
  }, 30000);
});
