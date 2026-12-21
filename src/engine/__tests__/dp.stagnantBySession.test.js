// dp_stagnant_by_session_v1: the log holds one row per SET, so "the same weight in the last
// 3 sessions" must read sessions, not the first three rows (one session's 3x8).
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { lastSessionTops } from '../dp/logIdentity.js';

const EX = 'Lat Pulldown';
/** Newest-first set rows, `sets` per session, one load per session (newest first). */
function sessions(loads, sets = 3) {
  const rows = [];
  loads.forEach((w, s) => {
    const date = `2026-12-${String(20 - s * 3).padStart(2, '0')}`;
    for (let k = 0; k < sets; k++) rows.push({ ex: EX, w, reps: 10, rpe: 7.5, session: 1_000 - s, date, ts: Date.parse(date) - k });
  });
  return rows;
}
const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_stagnant_by_session_v1: on, dp_trend_signal_v1: false }));

beforeEach(() => {
  localStorage.clear();
  DB.set('logs', []);
});

describe('lastSessionTops', () => {
  it('takes each session top load, newest first, and stops at n', () => {
    const rows = [...sessions([50, 45, 45, 40])];
    rows[1] = { ...rows[1], w: 52.5 };
    expect(lastSessionTops(rows, 3)).toEqual([52.5, 45, 45]);
  });
  it('rows without a session or a date stand alone, like the old row reading', () => {
    expect(lastSessionTops([{ w: 40 }, { w: 40 }, { w: 45 }, { w: 50 }], 3)).toEqual([40, 40, 45]);
  });
});

describe('DP.getState isStagnant', () => {
  it('one 3x8 at a new load is not a plateau', () => {
    DB.set('logs', sessions([50, 45, 40]));
    flags(true);
    expect(DP.getState(EX).isStagnant).toBe(false);
    flags(false);
    expect(DP.getState(EX).isStagnant).toBe(true);
  });
  it('three sessions at one load are', () => {
    DB.set('logs', sessions([45, 45, 45], 2));
    flags(true);
    expect(DP.getState(EX).isStagnant).toBe(true);
  });
  it('two sessions are not enough', () => {
    DB.set('logs', sessions([45, 45]));
    flags(true);
    expect(DP.getState(EX).isStagnant).toBe(false);
  });
});

describe('lastSessionTops on old rows with only a timestamp', () => {
  it('sets of one day are one session', () => {
    const t = Date.UTC(2026, 5, 1, 9);
    const day = 86400000;
    const rows = [{ w: 40, ts: t + 120000 }, { w: 40, ts: t + 60000 }, { w: 40, ts: t }, { w: 35, ts: t - day }, { w: 30, ts: t - 2 * day }];
    expect(lastSessionTops(rows, 3)).toEqual([40, 35, 30]);
  });
});
