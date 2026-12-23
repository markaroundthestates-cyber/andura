// dp_return_sibling_loaded_v1 — a hip abduction does not keep a squat: only the same movement,
// really loaded through the gap, cancels the comeback cut.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { keepsLoaded } from '../dp/movementLoad.js';

const DAY = 86400000;
const NOW = new Date('2026-11-05T18:00:00').getTime();
const SQUAT = 'Barbell Back Squat (High Bar)';
const BENCH = 'Flat Barbell Bench';
const OHP = 'Smith OHP';
const PRESS = 'Machine Shoulder Press';

const flags = (/** @type {boolean} */ on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_return_sibling_loaded_v1: on }));
/** One session: three sets, `d` days before NOW. */
const visit = (/** @type {string} */ ex, /** @type {number} */ d, /** @type {number} */ w, /** @type {number} */ reps, more = {}) =>
  [2, 1, 0].map((i) => ({ ex, w, rk: w, reps, rpe: 7.5, ts: NOW - d * DAY + i * 180000, session: NOW - d * DAY, ...more }));
const before = (/** @type {string} */ ex, /** @type {number} */ gap, /** @type {number} */ w, /** @type {number} */ reps) => [0, 7, 14].flatMap((x) => visit(ex, gap + x, w, reps));
const weekly = (/** @type {string} */ ex, /** @type {number} */ gap, /** @type {number} */ w, /** @type {number} */ reps, more = {}) => {
  const out = [];
  for (let d = 4; d < gap; d += 7) out.push(...visit(ex, d, w, reps, more));
  return out;
};
const rec = (/** @type {string} */ ex, /** @type {any[]} */ rows, at = NOW) => {
  localStorage.setItem('logs', JSON.stringify([...rows].sort((a, b) => b.ts - a.ts)));
  return DP.getSmartRecommendation(ex, null, null, at);
};
const both = (/** @type {string} */ ex, /** @type {any[]} */ rows) => { flags(false); const off = rec(ex, rows); flags(true); return [off, rec(ex, rows)]; };

beforeEach(() => { localStorage.clear(); flags(true); });

describe('a look-alike does not cancel the comeback cut', () => {
  it.each([
    [SQUAT, 100, 8, 'Hip Abduction Machine', 80, 15, 110, 65],
    [SQUAT, 100, 8, 'Adduction Machine', 70, 15, 110, 65],
    [SQUAT, 100, 8, 'Cable Glute Kickback', 15, 12, 110, 65],
    [SQUAT, 100, 8, 'Barbell Good Morning', 50, 10, 110, 65],
    [SQUAT, 100, 8, 'Bodyweight Squat', 80, 20, 110, 65],
    [BENCH, 80, 8, 'Bench Sit-up', 10, 15, 85, 52.5],
    ['Romanian Deadlift', 90, 9, 'Wall Hip Hinge', 20, 15, 90, 60],
    ['Barbell Row', 70, 8, 'Barbell Curl Narrow Grip', 30, 10, 75, 45],
  ])('%s %s x %s, eight weeks with %s', (ex, w, reps, mate, mateKg, mateReps, was, now) => {
    const [off, on] = both(ex, [...before(ex, 56, w, reps), ...weekly(mate, 56, mateKg, mateReps)]);
    expect([off.kg, on.kg, on.status]).toEqual([was, now, 'RETURN DELOAD']);
    // The same as if he had not logged it at all.
    expect(on.kg).toBe(rec(ex, before(ex, 56, w, reps)).kg);
  });

  it.each([
    // Its muscle was trained, the movement was not loaded: the milder cut, not none.
    [SQUAT, 100, 8, 'DB Lunge', 20, 10, 110, 80],
    [SQUAT, 100, 8, 'Goblet Squat', 24, 10, 110, 80],
    [BENCH, 80, 8, 'Push-up', 80, 15, 85, 65],
    [BENCH, 80, 8, 'DB Pullover', 24, 12, 85, 65],
  ])('%s %s x %s, eight weeks with %s: the milder cut', (ex, w, reps, mate, mateKg, mateReps, was, now) => {
    const [off, on] = both(ex, [...before(ex, 56, w, reps), ...weekly(mate, 56, mateKg, mateReps)]);
    expect([off.kg, on.kg, on.status]).toEqual([was, now, 'RETURN DELOAD']);
  });

  it('one session of the same movement in eight weeks is not enough', () => {
    const [off, on] = both(SQUAT, [...before(SQUAT, 56, 100, 8), ...visit('Smith Machine Squat', 6, 100, 8)]);
    expect([off.kg, on.kg]).toEqual([110, 65]);
  });

  it('hip abductions do not keep the hip thrust either', () => {
    const [off, on] = both('Hip Thrust', [...before('Hip Thrust', 56, 100, 10), ...weekly('Hip Abduction Machine', 56, 80, 15)]);
    expect([off.kg, on.kg]).toEqual([80, 65]);
  });

  it('the cut lowers, it never raises what he lifts now over an old record', () => {
    // 230 at the old gym, 14 weeks without, back at 90; only calf raises on the press meanwhile.
    const rows = [...before('Leg Press', 105, 230, 8), ...visit('Leg Press', 7, 90, 9), ...weekly('Leg Press Calf Raise', 105, 150, 12)];
    const [off, on] = both('Leg Press', rows);
    const rd = DP._returnDeload('Leg Press', NOW);
    expect(rd && rd.preGapW * rd.multiplier).toBeGreaterThan(off.kg * 1.3); // the bare cut would raise it
    expect(on.kg).toBeLessThanOrEqual(off.kg);
  });
});

describe('the same movement, really loaded, still cancels it', () => {
  it.each([
    [OHP, 25, 8, 119, PRESS, 60, 9, 25],
    ['OHP', 40, 8, 56, PRESS, 60, 9, 40],
    [SQUAT, 100, 8, 56, 'Smith Machine Squat', 100, 8, 100],
    [BENCH, 80, 8, 56, 'Flat DB Press', 30, 10, 80],
    // force_demand 'medium' in the library, and the same row.
    ['Barbell Row', 70, 8, 56, 'V-Bar Cable Row', 70, 10, 70],
  ])('%s %s x %s, %s days with %s: the old load, no more', (ex, w, reps, gap, mate, mateKg, mateReps, kg) => {
    const [off, on] = both(ex, [...before(ex, gap, w, reps), ...weekly(mate, gap, mateKg, mateReps)]);
    expect(off.kg).toBeGreaterThan(w);
    expect(on.kg).toBe(kg);
    expect(on.status).not.toBe('RETURN DELOAD');
    expect(on.repsTarget).toBeLessThanOrEqual(reps);
    expect(on.activeProbe).toBeUndefined();
  });

  it('from the second session on he climbs as usual', () => {
    const rows = [...before(SQUAT, 63, 100, 8), ...weekly('Smith Machine Squat', 63, 100, 8), ...visit(SQUAT, 3, 100, 8)];
    const [off, on] = both(SQUAT, rows);
    expect(on.kg).toBe(off.kg);
  });
});

describe('an isolation is excused by any lift of its pattern, up to the old load', () => {
  it.each([
    ['Leg Curl', 100, 8, 22, 'Leg Extension', 93, 8],
    ['Cable Overhead Triceps Extension Rope', 32, 10, 24, 'Cable Triceps Pushdown Rope', 32, 10],
    ['Hip Abduction Machine', 59, 14, 30, 'Adduction Machine', 52, 12],
  ])('%s %s x %s, %s days off, one session of %s', (ex, w, reps, gap, mate, mateKg, mateReps) => {
    const rows = [...before(ex, gap, w, reps), ...visit(mate, 6, mateKg, mateReps)];
    const [off, on] = both(ex, rows);
    expect(off.status).not.toBe('RETURN DELOAD');
    expect(on.kg).toBe(Math.min(off.kg, w));
    // Nothing of its pattern meanwhile: the cut, as before.
    expect(rec(ex, before(ex, gap, w, reps)).status).toBe('RETURN DELOAD');
  });
  it('a press filed with the triceps is still a press', () => {
    const [off, on] = both('Close-Grip Bench Press', [...before('Close-Grip Bench Press', 30, 70, 8), ...visit('Cable Triceps Pushdown Rope', 6, 32, 10)]);
    expect([off.status === 'RETURN DELOAD', on.status]).toEqual([false, 'RETURN DELOAD']);
  });
});

describe('keepsLoaded', () => {
  const had = { w: 1e-9, reps: 8 };
  it('a compound never on an isolation', () => {
    expect(keepsLoaded('Close-Grip Bench Press', 'JM Press', had)).not.toBeNull();
    expect(keepsLoaded('Close-Grip Bench Press', 'Triceps Press Machine', had)).toBeNull();
    expect(keepsLoaded('Leg Press', 'Leg Press Calf Raise', had)).toBeNull();
    expect(keepsLoaded('Barbell Glute Bridge', 'Hip Abduction Machine', had)).toBeNull();
    expect(keepsLoaded('Flat DB Press', 'Assisted Dip Machine', had)).toBeNull();
  });
});
