// dp_acwr_real_span_v1 (audit R5-021/022/023) — a steady user in his third week was read as a
// load spike: two weeks of work were divided by three. OFF documents the bug.
import { describe, it, expect, beforeEach } from 'vitest';
import { computeACWR, acwrReadinessPenalty } from '../muscleRecovery.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 22, 17, 0, 0);
const set = (ex, daysAgo, i = 0) => ({ ex, w: 60, reps: '10', rpe: 7.5, ts: NOW - daysAgo * DAY + i * 180_000 });
/** Three sets of the bench on each of those days. */
const sessions = (days) => days.flatMap((d) => [0, 1, 2].map((i) => set('Flat DB Press', d + 0.05, i)));
const penalty = (logs) => acwrReadinessPenalty(computeACWR(logs, NOW));
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_acwr_real_span_v1: false }));

beforeEach(() => localStorage.clear());

describe('the load before this week is averaged over the days he has', () => {
  it('third week at a steady three sessions a week: no spike', () => {
    const steady = sessions([1, 3, 5, 8, 10, 12, 15]);
    expect(computeACWR(steady, NOW).acwr).toBeLessThan(1.2);
    expect(penalty(steady)).toBe(0);
    off();
    expect(penalty(steady)).toBe(25);
  });

  it('a set every day for exactly two weeks reads about 1', () => {
    const daily = Array.from({ length: 15 }, (_, d) => set('Flat DB Press', d));
    expect(computeACWR(daily, NOW).acwr).toBeCloseTo(8 / 7, 2);
  });

  it('a full month reads as before, and a real spike is still a spike', () => {
    const month = sessions([1, 3, 5, 8, 10, 12, 15, 17, 19, 22, 24, 27.9]);
    const on = computeACWR(month, NOW).acwr;
    const spike = sessions([0, 1, 2, 3, 4, 5, 6, 8, 11, 15]);
    expect(penalty(spike)).toBe(25);
    off();
    expect(on).toBeCloseTo(computeACWR(month, NOW).acwr, 1);
  });

  it('a lift with no muscle map does not stand in for two weeks of history', () => {
    const logs = [set('Exercitiu personal', 20), ...sessions([1, 3, 5, 8, 9.5])];
    expect(computeACWR(logs, NOW)).toBeNull();
    off();
    expect(penalty(logs)).toBe(25);
  });
});
