// Find-your-weight climb signals (dp/easyRun.js), probe sim12w 2026-12-22.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { easyHit } from '../dp/easyRun.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 9, 5, 16);
/** Newest-first set rows; `sessions` newest-first as { ago, sets: [[w, reps, rpe], ...] in logged order }. */
function log(ex, sessions) {
  const rows = [];
  for (const { ago, sets } of sessions) {
    const t0 = NOW - ago * DAY;
    [...sets].reverse().forEach(([w, reps, rpe], k) => rows.push({
      ex, w, reps, rpe, session: t0, date: new Date(t0).toISOString().slice(0, 10), ts: t0 + (sets.length - k) * 180000,
    }));
  }
  DB.set('logs', rows);
}
const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));

beforeEach(() => {
  localStorage.clear();
  DB.set('logs', []);
});

describe('dp_easy_hit_reserve_v1 — easy sets shown under the range by pre-fatigue', () => {
  const EX = 'Triceps Press Machine'; // range 10-15, shown as 8 after the chest presses
  const SETS = [[20, 8, 6.5], [20, 9, 6.5], [20, 9, 6.5]];

  it('three easy sessions done as asked climb the load', () => {
    log(EX, [{ ago: 3, sets: SETS }, { ago: 6, sets: SETS }, { ago: 9, sets: SETS }]);
    flags({ dp_easy_hit_reserve_v1: false });
    expect(DP.recommend(EX, NOW).kg).toBe(20);
    flags({});
    const rec = DP.recommend(EX, NOW);
    expect(rec.status).toBe('CATCH UP');
    expect(rec.kg).toBeGreaterThan(20);
  });

  it('counts the reserve of usor sets only, and not a set far under the range', () => {
    expect(easyHit(8, 6.5, 10)).toBe(true);
    expect(easyHit(8, 7.5, 10)).toBe(false);
    expect(easyHit(8, 8.5, 10)).toBe(false);
    expect(easyHit(5, 6.5, 10)).toBe(false);
    expect(easyHit(10, 7.5, 10)).toBe(true);
  });

  it('a cut never climbs on reserve', () => {
    log(EX, [{ ago: 3, sets: SETS }, { ago: 6, sets: SETS }, { ago: 9, sets: SETS }]);
    expect(DP.recommend(EX, NOW, 'CUT').kg).toBe(20);
  });

  it('manageable sets under the range still hold the load', () => {
    log(EX, [{ ago: 3, sets: [[20, 8, 7.5], [20, 8, 7.5]] }, { ago: 6, sets: SETS }]);
    expect(DP.recommend(EX, NOW).kg).toBe(20);
  });
});
