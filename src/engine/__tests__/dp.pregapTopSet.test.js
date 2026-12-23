// dp_pregap_top_set_v1 — the comeback is cut from the working load of the last session before the
// gap, not from the back-off set he ended on.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';

const DAY = 86400000;
const NOW = new Date('2026-11-05T18:00:00').getTime();
const SQUAT = 'Barbell Back Squat (High Bar)';
const RDL = 'Romanian Deadlift';
const BENCH = 'Flat Barbell Bench';

const flags = (/** @type {boolean} */ on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_pregap_top_set_v1: on }));
/** One session `d` days before NOW, sets in the order done. */
const visit = (/** @type {string} */ ex, /** @type {number} */ d, /** @type {number[][]} */ sets, more = {}) =>
  sets.map(([w, reps], i) => ({ ex, w, rk: w, reps, rpe: 7.5, ts: NOW - d * DAY + i * 180000, session: NOW - d * DAY, ...more }));
const before = (/** @type {string} */ ex, /** @type {number} */ gap, /** @type {number[][]} */ sets) => [0, 7, 14].flatMap((x) => visit(ex, gap + x, sets));
const store = (/** @type {any[]} */ rows) => localStorage.setItem('logs', JSON.stringify([...rows].sort((a, b) => b.ts - a.ts)));
const both = (/** @type {string} */ ex, /** @type {any[]} */ rows) => {
  store(rows);
  return [false, true].map((on) => { flags(on); return { ...DP.getSmartRecommendation(ex, null, null, NOW), anchor: DP._returnDeload(ex, NOW)?.preGapW }; });
};

beforeEach(() => { localStorage.clear(); });

describe('a true layoff, from the real working load', () => {
  // [weeks, before, now]
  it.each([
    [SQUAT, [[60, 8], [80, 7], [80, 5], [60, 8]], 80, [[3, 40, 55], [5, 40, 55], [8, 40, 50], [13, 35, 50]]],
    [BENCH, [[80, 7], [70, 9], [70, 8]], 80, [[3, 50, 55], [5, 47.5, 55], [8, 45, 52.5], [13, 42.5, 47.5]]],
    ['Flat DB Press', [[30, 8], [26, 10], [26, 9]], 30, [[3, 17.5, 20], [8, 17.5, 20], [13, 15, 17.5]]],
    ['Leg Press', [[200, 8], [160, 12], [160, 12]], 200, [[3, 110, 140], [8, 100, 130], [13, 100, 120]]],
    // Straight sets and a heavy set short of the reps asked: same anchor, 65 of 90 was over 70%.
    [RDL, [[90, 9], [90, 8], [90, 8]], 90, [[3, 65, 60], [8, 60, 60], [13, 55, 55]]],
    [RDL, [[120, 4], [90, 9], [90, 7]], 90, [[3, 65, 60], [8, 60, 60], [13, 55, 55]]],
  ])('%s %j', (ex, sets, load, table) => {
    for (const [weeks, was, now] of table) {
      const [off, on] = both(ex, before(ex, weeks * 7 + 1, sets));
      expect([off.kg, on.kg], `${weeks} weeks`).toEqual([was, now]);
      expect(on.anchor).toBe(load);
      expect(on.kg).toBeLessThanOrEqual(load * 0.7 + 1e-9);
      expect(on.status).toBe('RETURN DELOAD');
    }
  });
});

it('an isolation on coarse pins keeps the nearest one', () => {
  const [off, on] = both('Leg Curl', before('Leg Curl', 22, [[82, 11], [82, 11], [82, 10]]));
  expect([off.kg, on.kg]).toEqual([60, 60]);
});

describe('which set is the anchor', () => {
  const anchor = (/** @type {string} */ ex, /** @type {any[]} */ rows) => both(ex, rows)[1].anchor;
  it('not a heavy set under the reps asked, hard or not, first or last', () => {
    for (const sets of [[[120, 4], [90, 9], [90, 7]], [[90, 9], [90, 7], [120, 1]]]) {
      for (const rpe of [7.5, 9]) expect(anchor(RDL, sets.flatMap(([w, r], i) => visit(RDL, 30, [[w, r]], { rpe, session: 1, ts: NOW - 30 * DAY + i * 180000 })))).toBe(90);
    }
  });
  it('not the lone typo, wherever it was typed', () => {
    const usual = before('Cable Row', 37, [[40, 10], [40, 10], [40, 10]]);
    expect(anchor('Cable Row', [...usual, ...visit('Cable Row', 30, [[40, 10], [70, 11], [40, 10]])])).toBe(40);
    expect(anchor('Cable Row', [...usual, ...visit('Cable Row', 30, [[40, 10], [40, 10], [70, 11]])])).toBe(40);
  });
  it('only the last session counts, and one with no full set keeps its last row', () => {
    expect(anchor(SQUAT, [...visit(SQUAT, 37, [[100, 8]]), ...visit(SQUAT, 30, [[80, 8], [70, 9]])])).toBe(80);
    expect(anchor(SQUAT, visit(SQUAT, 30, [[110, 3], [100, 4]]))).toBe(100);
  });
  it('a lift done every four weeks still anchors on the load before the first break', () => {
    const rows = [...visit(SQUAT, 60, [[100, 8], [80, 9]]), ...visit(SQUAT, 30, [[70, 9], [60, 9]])];
    expect(both(SQUAT, rows).map((r) => r.anchor)).toEqual([80, 100]);
  });
});

it('squats away, the legs trained every week: 65, not 50, after 80 x 7', () => {
  const gym = [2, 9, 16, 23, 30].flatMap((d) => visit('Leg Press', d, [[90, 9], [90, 9], [90, 8]]));
  const [off, on] = both(SQUAT, [...before(SQUAT, 32, [[60, 8], [80, 7], [80, 5], [60, 8]]), ...gym]);
  expect([off.kg, on.kg]).toEqual([50, 65]);
  expect(on.kg).toBeLessThan(80);
});
