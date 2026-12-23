// dp_fail_asked_range_v1 — a hard set fails under the bottom of the range it was asked for, not
// under a flat 8. Ratings as the app logs them (potrivit 7.5, greu 8.5).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DB } from '../../db.js';
import { DP } from '../dp.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 20, 12);
const OK = 7.5;
const HARD = 8.5;
const PRESS = 'Converging Chest Press'; // derived range 6-10
const BENCH = 'Flat Barbell Bench'; // derived range 6-10

/** @param {string} ex @param {number[][]} sessions oldest first: [kg, reps, rpe] */
function log(ex, sessions, on = true, phase = '') {
  localStorage.clear();
  if (!on) localStorage.setItem('_devFlags', JSON.stringify({ dp_fail_asked_range_v1: false }));
  if (phase) DB.set('phase-override', phase);
  DB.set('logs', sessions.flatMap(([w, reps, rpe], j) => [0, 1, 2].map((i) => {
    const session = NOW - (3 + 4 * (sessions.length - 1 - j)) * DAY;
    return { ex, w, kg: w, rk: w, reps: String(reps), rpe, set: i + 1, sets: 1, ts: session + i * 180000, session };
  })).sort((a, b) => b.ts - a.ts));
}
const rec = (...a) => {
  log(...a);
  const r = DP.getSmartRecommendation(a[0], null, null, NOW, null, [], {});
  return `${r.kg}x${r.repsTarget}`;
};
/** Everything rated hard, every target done: where `n` sessions from `kg` x 6 lead. */
function climb(ex, kg, n, on) {
  const done = [[kg, 6, HARD]];
  for (let i = 0; i < n; i++) done.push([...rec(ex, done, on).split('x').map(Number), HARD]);
  return done;
}

beforeEach(() => { window._suppressFirebaseSync = true; });
afterEach(() => localStorage.clear());

describe('6-7 hard reps on a 6-10 lift are what was asked', () => {
  const at7 = [[90, 7, OK], [90, 7, HARD]];
  it('the next session asks one more rep, instead of the same for good', () => {
    expect(rec(PRESS, at7, false)).toBe('90x7');
    expect(rec(PRESS, at7)).toBe('90x8');
  });
  it('somebody who rates everything hard climbs, and never by more than one pin', () => {
    const before = climb(BENCH, 60, 18, false).at(-1);
    const now = climb(BENCH, 60, 18, true);
    expect(before?.[0]).toBeLessThan(65);
    expect(now.at(-1)?.[0]).toBeGreaterThanOrEqual(67.5);
    now.slice(1).forEach(([kg, reps], i) => {
      const [k0 = 0, r0 = 0] = now[i] ?? [];
      expect(kg - k0).toBeLessThanOrEqual(2.5);
      if (kg > k0) expect([r0, reps]).toEqual([10, 6]);
    });
  });
});

describe('a real failure still eases', () => {
  it('95 x 8 hard, then 95 x 5 hard again and again', () => {
    expect(rec(PRESS, [[95, 8, HARD], [95, 5, HARD], [95, 5, HARD], [95, 5, HARD]])).toBe('90x6');
  });
  it('5 hard reps read as failed, 6 do not', () => {
    log(PRESS, [[95, 8, OK], [95, 5, HARD]]);
    expect(DP.getState(PRESS).lastRepsBelowTarget).toBe(true);
    log(PRESS, [[95, 8, OK], [95, 6, HARD]]);
    expect(DP.getState(PRESS).lastRepsBelowTarget).toBe(false);
  });
});

describe('unchanged', () => {
  it.each([
    ['a curated 6-10', 'Incline DB Press', 6],
    ['a curated 8-12', 'Lat Pulldown', 8],
    ['a curated 12-20', 'DB Lateral Raise', 12],
    ['a derived range from 10 keeps 8', 'Machine Seated Curl', 8],
  ])('%s', (_name, ex, want) => {
    for (const on of [true, false]) {
      log(ex, [[20, 12, OK]], on);
      expect(DP.getState(ex).failMin).toBe(want);
    }
  });
  it('a change of phase does not turn a logged set into a failure', () => {
    for (const ex of [PRESS, 'Lat Pulldown', 'Pec Deck / Cable Fly', 'Pushdown', 'Face Pulls']) {
      const judged = ['CUT', 'BULK'].map((phase) => {
        log(ex, [[40, 12, OK], [40, 10, HARD]], true, phase);
        return DP.getState(ex).lastRepsBelowTarget;
      });
      expect(judged[0]).toBe(judged[1]);
    }
  });
});
