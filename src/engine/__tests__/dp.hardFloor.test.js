// dp_hard_no_raise_v1 — after a hard session the proven-strength floor may stop a drop, never
// ask for more than he just did. Loads and ratings as the app logs them (potrivit 7.5, greu 8.5).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DB } from '../../db.js';
import { DP } from '../dp.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 20, 12);
const EASY = 6.5;
const OK = 7.5;
const HARD = 8.5;
const PRESS = 'Converging Chest Press'; // range 6-10

/** @param {string} ex @param {Array<number[]>} sessions oldest first: [kg, reps, rpe] */
function rec(ex, sessions, { on = true, phase = '', lastDaysAgo = 3 } = {}) {
  localStorage.clear();
  if (!on) localStorage.setItem('_devFlags', JSON.stringify({ dp_hard_no_raise_v1: false }));
  if (phase) DB.set('phase-override', phase);
  DB.set('logs', sessions.flatMap(([w, reps, rpe], j) => [0, 1, 2].map((i) => {
    const session = NOW - (lastDaysAgo + 4 * (sessions.length - 1 - j)) * DAY;
    return { ex, w, kg: w, rk: w, reps: String(reps), rpe, set: i + 1, sets: 1, ts: session + i * 180000, session };
  })).sort((a, b) => b.ts - a.ts));
  const r = DP.getSmartRecommendation(ex, null, null, NOW, null, [], {});
  return `${r.kg}x${r.repsTarget}`;
}
/** Three easier sessions, then the last one. */
const after = (last, reps = 8) => [[80, reps, OK], [85, reps, OK], [90, reps, OK], last];

beforeEach(() => { window._suppressFirebaseSync = true; });
afterEach(() => localStorage.clear());

describe('a hard session is not followed by a heavier one', () => {
  it('95 x 8 hard holds 95 (was 100 x 9)', () => {
    expect(rec(PRESS, after([95, 8, HARD]), { on: false })).toBe('100x9');
    expect(rec(PRESS, after([95, 8, HARD]))).toBe('95x9');
  });
  it('95 x 10 hard holds 95 x 10 (was 105 x 10)', () => {
    expect(rec(PRESS, after([95, 10, HARD], 10), { on: false })).toBe('105x10');
    expect(rec(PRESS, after([95, 10, HARD], 10))).toBe('95x10');
  });
  it('a squat 105 x 8 hard holds 105 (was 110 x 9)', () => {
    const squat = [[95, 8, OK], [100, 8, OK], [105, 8, HARD]];
    expect(rec('Barbell Back Squat (High Bar)', squat, { on: false })).toBe('110x9');
    expect(rec('Barbell Back Squat (High Bar)', squat)).toBe('105x9');
  });
  it('fewer reps than the week before, hard: the load stays, the target is one more than done', () => {
    expect(rec(PRESS, [[90, 8, OK], [95, 9, OK], [95, 9, OK], [95, 7, HARD]])).toBe('95x8');
  });
  it('a load off the stack keeps the pin it reads as, not a whole pin lower', () => {
    // 18.9 logged on pins 14 / 18 / 23: the floor may not read as a drop either.
    const kg = Number(rec('Pushdown', [[18.9, 9, OK], [18.9, 8, HARD]]).split('x')[0]);
    expect(kg).toBeGreaterThanOrEqual(18);
    expect(kg).toBeLessThanOrEqual(19);
  });
});

describe('the floor still does its job', () => {
  it('a lighter hard day goes back up towards the proven 95, not past it', () => {
    expect(rec(PRESS, [[90, 8, OK], [95, 8, OK], [95, 8, OK], [85, 8, HARD]])).toBe('90x9');
  });
  it('hard session after hard session does not wear the load down', () => {
    expect(rec(PRESS, Array(4).fill([95, 8, HARD]))).toBe('95x9');
  });
  it('three sessions short of the range ease it', () => {
    expect(rec(PRESS, [[95, 8, HARD], [95, 5, HARD], [95, 5, HARD], [95, 5, HARD]])).toBe('90x6');
  });
  it('somebody who rates everything hard still climbs: the full range twice takes the next pin', () => {
    expect(rec(PRESS, [[80, 9, HARD], [80, 10, HARD]])).toBe('80x10');
    expect(rec(PRESS, [[80, 9, HARD], [80, 10, HARD], [80, 10, HARD]])).toBe('90x6');
  });
});

describe('everything that was not hard is as before', () => {
  const same = [
    ['on target', PRESS, after([95, 8, OK]), {}, '100x6'],
    ['easy', PRESS, after([95, 8, EASY]), {}, '100x6'],
    ['an old light log', PRESS, [[90, 8, OK], [95, 8, OK], [95, 8, OK], [70, 8, OK]], {}, '95x6'],
    ['a cut, on target', PRESS, [[90, 8, OK], [95, 8, OK], [95, 8, OK]], { phase: 'CUT' }, '95x9'],
    ['a cut, hard', PRESS, [[90, 8, OK], [95, 8, OK], [95, 8, HARD]], { phase: 'CUT' }, '95x9'],
    ['back after five weeks', PRESS, [[90, 8, OK], [95, 8, OK], [95, 8, HARD]], { lastDaysAgo: 35 }, '60x9'],
    ['a beginner, first session', PRESS, [[30, 8, OK]], {}, '35x6'],
    ['a beginner, first session hard', PRESS, [[30, 8, HARD]], {}, '30x9'],
    ['a range from 8, hard', 'Lat Pulldown', [[55, 8, OK], [60, 8, OK], [65, 8, OK], [70, 8, HARD]], {}, '70x9'],
    ['the range filled, hard', 'Incline DB Press', [[24, 10, OK], [26, 10, OK], [28, 10, OK], [30, 10, HARD]], {}, '32x6'],
  ];
  it.each(same)('%s', (_name, ex, sessions, opts, want) => {
    expect(rec(ex, sessions, { ...opts, on: false })).toBe(want);
    expect(rec(ex, sessions, opts)).toBe(want);
  });
});
