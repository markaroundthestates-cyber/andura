// dp_rep_progress_v1 — more reps at the same load is progress, not a stall.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../../db.js';
import { DP } from '../dp.js';
import { repsRising } from '../dp/logIdentity.js';

const DAY = 86400000;
const NOW = Date.now();
const rows = (kg, sessions, rpe = 8.5) => sessions.flatMap((reps, i) => {
  const at = NOW - (sessions.length - i) * 4 * DAY;
  return reps.map((r, k) => ({ ex: 'Flat Barbell Bench', w: kg, reps: String(r), rpe, ts: at + k * 180000, session: at, date: new Date(at).toDateString(), set: k + 1 }));
}).reverse();
const stalled = (kg, sessions) => { DB.set('logs', rows(kg, sessions)); return DP.getState('Flat Barbell Bench').isStagnant; };
beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); });

describe('three sessions at the same load', () => {
  it('10/9/8 → 10/10/8 → 10/10/9 is progress, although the first set never changes', () => {
    expect(stalled(80, [[10, 9, 8], [10, 10, 8], [10, 10, 9]])).toBe(false);
    expect(DP.recommend('Flat Barbell Bench').status).not.toMatch(/STAGNANT|TECHNIQUE/);
  });

  it('the same reps three times is still a stall', () => {
    expect(stalled(80, [[10, 9, 8], [10, 9, 8], [10, 9, 8]])).toBe(true);
  });

  it('fewer reps than last time is no progress, even above the first of the three', () => {
    expect(stalled(80, [[10, 9, 8], [10, 10, 10], [10, 9, 9]])).toBe(true);
  });

  it('one more set with the same reps is not progress', () => {
    expect(repsRising(rows(80, [[10, 9, 8], [10, 9, 8], [10, 9, 8, 8]]), 3)).toBe(false);
  });

  it('a day cut to one set does not hide the progress around it', () => {
    expect(stalled(80, [[10, 8, 7], [10], [10, 10, 9]])).toBe(false);
  });

  // Oldest session first, each set [kg, reps]; returned newest first, as the logs are.
  const loads = (sessions) => sessions.flatMap((sets, i) => sets.map(([w, reps]) => ({ w, reps, session: i + 1 }))).reverse();
  it('growing back-off sets are progress, and so is holding the top load for one more set', () => {
    const flat = [[80, 8], [75, 8], [75, 8]];
    expect(repsRising(loads([flat, [[80, 8], [75, 10], [75, 10]], [[80, 8], [75, 12], [75, 12]]]), 3)).toBe(true);
    expect(repsRising(loads([flat, flat, [[80, 8], [80, 8], [75, 8]]]), 3)).toBe(true);
    expect(repsRising(loads([flat, flat, flat]), 3)).toBe(false);
  });

  it('a light set with many reps is not progress, added or swapped in, and neither is a calibration set', () => {
    const two = [[80, 10], [70, 10]];
    expect(repsRising(loads([two, two, [...two, [60, 20]]]), 3)).toBe(false);
    expect(repsRising(loads([[[80, 8], [60, 15]], [[80, 8], [60, 15]], [[80, 8], [50, 30]]]), 3)).toBe(false);
    const probe = loads([two, two, [...two, [75, 15]]]).map((r) => ({ ...r, calibration: r.w === 75 }));
    expect(repsRising(probe, 3)).toBe(false);
  });
});

describe('the extra set of a stall', () => {
  const EX = 'Flat Barbell Bench';
  it('is offered again however often the plan is opened; the drop set waits for a session', () => {
    const same = [10, 9, 8];
    const four = rows(80, [same, same, same, same]);
    DB.set('logs', four.slice(3));
    vi.useFakeTimers({ now: four[2].ts - 3600000, toFake: ['Date'] });
    for (let i = 0; i < 3; i++) expect(DP.recommend(EX).status).toBe('STAGNANT +SET');
    vi.setSystemTime(NOW);
    DB.set('logs', four);
    expect(DP.recommend(EX).status).toBe('TECHNIQUE');
  });

  it('a set done before the offer but synced after it does not use the step up', () => {
    DB.set('logs', rows(80, [[10, 9, 8], [10, 9, 8], [10, 9, 8]]));
    expect(DP.recommend(EX).status).toBe('STAGNANT +SET');
    const [last, ...rest] = DB.get('logs');
    DB.set('logs', [{ ...last, ts: last.ts + 600000 }, ...rest]);
    expect(DP.recommend(EX).status).toBe('STAGNANT +SET');
  });
});
