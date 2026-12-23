// dp_return_ramp_shown_v1 — from the second session back on, the ramp starts from what the
// sessions since the gap showed, never over the load before it.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';

const DAY = 86400000;
const BACK = new Date('2026-11-05T18:00:00').getTime();
const SQUAT = 'Barbell Back Squat (High Bar)';
const BENCH = 'Flat Barbell Bench';

/** One session, sets as [kg, reps, rating] in the order done. */
const visit = (/** @type {string} */ ex, /** @type {number} */ at, /** @type {number[][]} */ sets) =>
  sets.map(([w, reps, rpe = 7.5], i) => ({ ex, w, rk: w, reps, rpe, ts: at + i * 180000, session: at }));
const before = (/** @type {string} */ ex, /** @type {number} */ gap, /** @type {number[][]} */ sets) => [0, 7, 14].flatMap((x) => visit(ex, BACK - (gap + x) * DAY, sets));
const both = (/** @type {string} */ ex, /** @type {any[]} */ rows, days = 6) => {
  localStorage.setItem('logs', JSON.stringify([...rows].sort((a, b) => b.ts - a.ts)));
  return [false, true].map((on) => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_return_ramp_shown_v1: on }));
    return DP.getSmartRecommendation(ex, null, null, BACK + days * DAY);
  });
};
const USUAL = [[60, 8], [80, 7], [80, 5, 8.5], [60, 8]];

beforeEach(() => localStorage.clear());

describe('squats at 80, 32 days off', () => {
  it('80 x 6 hard on the first day back: 75, not 65, with the ramp\'s sets', () => {
    const [off, on] = both(SQUAT, [...before(SQUAT, 32, USUAL), ...visit(SQUAT, BACK, [[60, 8, 6.5], [80, 6, 8.5], [60, 10], [60, 12], [60, 8]])]);
    expect([off.kg, on.kg, on.repsTarget]).toEqual([65, 75, off.repsTarget]);
    expect([on.status, on.setsAdjust]).toEqual(['RETURN DELOAD', off.setsAdjust]);
  });

  it.each([
    ['failed on every set', [[60, 4, 8.5], [60, 3, 8.5], [55, 4, 8.5]]],
    ['very hard on every set', [[80, 6, 8.5], [80, 6, 8.5], [80, 6, 9]]],
    ['short of the reps, not rated hard', [[80, 3], [80, 3], [80, 2]]],
  ])('%s: the careful ramp', (_, sets) => {
    const [off, on] = both(SQUAT, [...before(SQUAT, 32, USUAL), ...visit(SQUAT, BACK, sets)]);
    expect(off.status).toBe('RETURN DELOAD');
    expect(on).toEqual(off);
  });

  it('done as asked: the ramp as it was', () => {
    const [off, on] = both(SQUAT, [...before(SQUAT, 32, USUAL), ...visit(SQUAT, BACK, [[55, 9], [55, 9], [55, 9]])]);
    expect(on).toEqual(off);
  });

  it('a good first day, then one with every set failed: careful again', () => {
    const [off, on] = both(SQUAT, [...before(SQUAT, 92, USUAL), ...visit(SQUAT, BACK, [[60, 8], [80, 6, 8.5]]), ...visit(SQUAT, BACK + 6 * DAY, [[75, 4, 8.5], [75, 3, 8.5]])], 12);
    expect(on).toEqual(off);
  });

  it('the first session back stays the same, also between its sets', () => {
    const rows = before(SQUAT, 32, USUAL);
    let [off, on] = both(SQUAT, rows, 0);
    expect(on).toEqual(off);
    [off, on] = both(SQUAT, [...rows, ...visit(SQUAT, BACK, [[60, 8, 6.5], [80, 6, 8.5]])], 0.02);
    expect(on).toEqual(off);
  });

  it('open pain in the lower back keeps the full ramp', () => {
    localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region: 'lombar', intensity: 1, ts: BACK - 5 * DAY }]));
    const [off, on] = both(SQUAT, [...before(SQUAT, 32, USUAL), ...visit(SQUAT, BACK, [[60, 8, 6.5], [80, 6, 8.5]])]);
    expect([off.kg, on.kg]).toEqual([65, 65]);
  });
});

it('never over the load before the gap, however strong the day was', () => {
  const [off, on] = both(BENCH, [...before(BENCH, 92, [[70, 8], [70, 8], [70, 7]]), ...visit(BENCH, BACK, [[42.5, 9], [80, 8], [80, 8]])]);
  expect([off.kg, on.kg]).toEqual([50, 70]);
});

it('a lone typo proves nothing', () => {
  const [off, on] = both(BENCH, [...before(BENCH, 92, [[70, 8], [70, 8], [70, 7]]), ...visit(BENCH, BACK, [[42.5, 9], [142.5, 9], [42.5, 9]])]);
  expect(on.kg).toBe(off.kg);
});
