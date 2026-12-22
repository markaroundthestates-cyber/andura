// R4-081: the protection of a new, heavier load is meant for three sessions but counted
// sets, so the first session closed it: 60x10 for weeks, 70x7,7,7 hard, back to 65.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 18, 0).getTime();
const FINE = 7.5, HARD = 8.5;

/** @param {string} ex @param {Array<[number, number, number[], number]>} sessions [days ago, kg, reps, rpe] */
function log(ex, sessions, withSession = true) {
  DB.set('logs', sessions.flatMap(([d, kg, reps, rpe]) => reps.map((r, k) => {
    const ts = NOW - d * DAY + k * 180_000;
    return { ex, w: kg, kg, reps: String(r), rpe, set: k + 1, sets: 1, ts,
      ...(withSession ? { session: NOW - d * DAY - 600_000 } : {}) };
  })).sort((a, b) => b.ts - a.ts));
}
const rec = (ex) => DP.getSmartRecommendation(ex, 85, null, NOW, 'normala', [], { sex: 'm', energyPhase: 'MAINTENANCE' });
/** @type {Array<[number, number, number[], number]>} */
const BEFORE = [[10, 60, [10, 10, 9], FINE], [13, 60, [10, 10, 9], FINE], [17, 60, [10, 10, 9], FINE], [20, 60, [10, 10, 9], FINE]];

describe('dp_transition_sessions_v1', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it.each([true, false])('one hard session on the new load keeps it (session id on the rows: %s)', (withSession) => {
    log('Lat Pulldown', [[3, 70, [7, 7, 7], HARD], ...BEFORE], withSession);
    const r = rec('Lat Pulldown');
    expect(r.kg).toBe(70);
    expect(r.repsTarget).toBe(8);
  });

  it('flag OFF: back to 65 after one session', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_transition_sessions_v1: false }));
    log('Lat Pulldown', [[3, 70, [7, 7, 7], HARD], ...BEFORE]);
    expect(rec('Lat Pulldown').kg).toBe(65);
  });

  it.each([[[4, 3, 2]], [[4, 4, 4]], [[5, 4, 4]]])('a failed new load comes down: %j', (reps) => {
    log('Lat Pulldown', [[3, 70, reps, HARD], ...BEFORE]);
    expect(rec('Lat Pulldown').kg).toBe(65);
  });

  it('hard and short in two sessions in a row comes down', () => {
    log('Lat Pulldown', [[3, 70, [7, 7, 7], HARD], [6, 70, [7, 7, 7], HARD], ...BEFORE]);
    expect(rec('Lat Pulldown').kg).toBe(65);
  });

  it('a hard session after a fine one on the new load is still inside the window', () => {
    log('Lat Pulldown', [[3, 70, [7, 7, 7], HARD], [6, 70, [8, 8, 8], FINE], ...BEFORE]);
    expect(rec('Lat Pulldown').kg).toBe(70);
  });
});
