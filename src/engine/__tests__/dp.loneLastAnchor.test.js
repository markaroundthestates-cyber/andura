// Codex audit 12-15 (weight #4): a typo on the LAST set of a session (70 x 11 among his
// 40 x 10s) anchored DP.getState on 70 — the capacity floors already skipped it, the
// "last weight" did not. The newest set that is not the lone jump is the anchor now.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/** @type {Record<string, any>} */
let store = {};
vi.mock('../../db.js', () => ({
  DB: {
    get: vi.fn((key) => (key in store ? store[key] : null)),
    set: vi.fn((key, val) => { store[key] = val; }),
  },
  tod: () => new Date().toISOString().slice(0, 10),
  cleanEx: (/** @type {string} */ s) => s.replace(/ pump$/, '').trim(),
}));

import { DP } from '../dp.js';

const EX = 'Lat Pulldown';
const DAY = 86_400_000;

/** Four sessions of 3 x 40 x 10; the very last set of the newest one is `lastKg` x 11. */
function seed(lastKg) {
  const now = Date.now();
  const rows = [];
  for (let s = 0; s < 4; s++) {
    const session = now - (12 - s * 3) * DAY;
    for (let k = 0; k < 3; k++) {
      const last = s === 3 && k === 2;
      const w = last ? lastKg : 40;
      rows.push({ ex: EX, w, kg: w, reps: last ? '11' : '10', rpe: 7, set: k + 1, sets: 3, ts: session + k * 120_000, session, date: new Date(session).toISOString().slice(0, 10) });
    }
  }
  store.logs = rows.reverse();
}

describe('DP.getState — a lone typo on the last set is not the anchor', () => {
  beforeEach(() => { store = {}; localStorage.clear(); });
  afterEach(() => { localStorage.clear(); });

  it('70 x 11 among 40 x 10s: the last weight is 40', () => {
    seed(70);
    expect(DP.getState(EX).lastW).toBe(40);
    expect(DP.getState(EX).lastReps).toBe(10);
  });

  it('a real last set (42.5) still anchors', () => {
    seed(42.5);
    expect(DP.getState(EX).lastW).toBe(42.5);
  });

  it('flag OFF: the legacy anchor on the typo', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_lone_last_anchor_v1: false }));
    seed(70);
    expect(DP.getState(EX).lastW).toBe(70);
  });
});
