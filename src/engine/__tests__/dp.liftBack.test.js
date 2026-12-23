// dp_return_lift_only_v1 — a lift left out for weeks while its muscle was trained all along comes
// back at about 85% (about 80% when it loads the lower back), not at 60-70%.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { liftBackKg, loadsLowerBack } from '../dp/liftBack.js';
import { upsertGym, setGymStack } from '../dp/gymProfile.js';

const DAY = 86400000;
const NOW = new Date('2026-11-05T18:00:00').getTime();
const RDL = 'Romanian Deadlift';
const CURL = 'Leg Curl';

const flags = (/** @type {boolean} */ on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_return_lift_only_v1: on }));
/** One session: three sets, `d` days before NOW. */
const visit = (/** @type {string} */ ex, /** @type {number} */ d, /** @type {number} */ w, /** @type {number} */ reps, more = {}) =>
  [2, 1, 0].map((i) => ({ ex, w, rk: w, reps, rpe: 7.5, ts: NOW - d * DAY + i * 180000, session: NOW - d * DAY, ...more }));
/** Three weeks of the lift, then `gap` days without it. */
const before = (/** @type {string} */ ex, /** @type {number} */ gap, /** @type {number} */ w, /** @type {number} */ reps) => [0, 7, 14].flatMap((x) => visit(ex, gap + x, w, reps));
const weekly = (/** @type {string} */ ex, /** @type {number} */ gap, /** @type {number} */ w, more = {}) => {
  const out = [];
  for (let d = 5; d < gap; d += 7) out.push(...visit(ex, d, w, 10, more));
  return out;
};
const rec = (/** @type {string} */ ex, /** @type {any[]} */ rows, at = NOW) => {
  localStorage.setItem('logs', JSON.stringify([...rows].sort((a, b) => b.ts - a.ts)));
  return DP.getSmartRecommendation(ex, null, null, at);
};
const both = (/** @type {string} */ ex, /** @type {any[]} */ rows) => { flags(false); const off = rec(ex, rows); flags(true); return [off, rec(ex, rows)]; };

beforeEach(() => { localStorage.clear(); flags(true); });

describe('the first session back', () => {
  // gap in weeks → [ordinary cut, muscle trained all along]
  it.each([
    [RDL, 90, 9, CURL, 45, { 3: [65, 75], 5: [60, 75], 8: [60, 70], 13: [55, 65] }],
    ['Machine Shoulder Press', 60, 9, 'Seated DB Press', 22.5, { 3: [40, 50], 5: [40, 50], 8: [40, 50], 13: [35, 50] }],
    ['Flat DB Press', 30, 9, 'Pec Deck / Cable Fly', 50, { 3: [20, 25], 5: [20, 25], 8: [20, 25], 13: [17.5, 25] }],
    ['Pec Deck / Cable Fly', 50, 11, 'Flat DB Press', 30, { 3: [36, 41], 5: [32, 41], 8: [32, 41], 13: [32, 41] }],
  ])('%s %s x %s', (ex, w, reps, mate, mateKg, table) => {
    for (const [weeks, [cut, mild]] of Object.entries(table)) {
      const gap = Number(weeks) * 7 + 1;
      const rows = before(ex, gap, w, reps);
      const [off, on] = both(ex, [...rows, ...weekly(mate, gap, mateKg)]);
      expect([off.kg, on.kg], `${weeks} weeks`).toEqual([cut, mild]);
      expect(on.kg).toBeLessThan(w);
      expect([on.status, on.setsAdjust, on.returnDeload.lift]).toEqual(['RETURN DELOAD', off.setsAdjust, true]);
      // Away altogether: nothing changes.
      const [gone, goneOn] = both(ex, rows);
      expect(goneOn).toEqual(gone);
      expect(goneOn.kg).toBe(cut);
    }
  });

  it('five weeks without RDL, the hamstrings 6, 11 and 20 days after it: 75, not 60', () => {
    const [off, on] = both(RDL, [...before(RDL, 36, 90, 9), ...visit(CURL, 30, 45, 10), ...visit(CURL, 25, 45, 10), ...visit(CURL, 16, 45, 10)]);
    expect([off.kg, on.kg]).toEqual([60, 75]);
  });
});

describe('the muscle was not really trained: as before', () => {
  const gone = before(RDL, 57, 90, 9);
  it.each([
    ['one session only', visit(CURL, 10, 45, 10)],
    ['away five weeks, two sessions since', [...visit(CURL, 10, 45, 10), ...visit(CURL, 4, 45, 10)]],
    ['nothing in the last three weeks', [50, 43, 36, 29, 24].flatMap((d) => visit(CURL, d, 45, 10))],
    ['deload sets only', weekly(CURL, 57, 45, { dl: true })],
    ['one set at a time', weekly(CURL, 57, 45).filter((_, i) => i % 3 === 0)],
    ['another muscle', weekly('Leg Extension', 57, 60)],
    ['earlier the same day', [...visit(CURL, 24, 45, 10), ...visit(CURL, 0.05, 45, 10)]],
  ])('%s', (_, rows) => {
    const [off, on] = both(RDL, [...gone, ...rows]);
    expect(off.status).toBe('RETURN DELOAD');
    expect(on).toEqual(off);
  });
  it('lateral raises do not keep the shoulder press', () => {
    const [off, on] = both('Machine Shoulder Press', [...before('Machine Shoulder Press', 36, 60, 9), ...weekly('DB Lateral Raise', 36, 10)]);
    expect(on).toEqual(off);
  });
});

describe('pain keeps the full cut', () => {
  const rows = [...before(RDL, 36, 90, 9), ...weekly(CURL, 36, 45)];
  const pain = (/** @type {string} */ region, /** @type {number} */ daysAgo, more = {}) => localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region, intensity: 1, ts: NOW - daysAgo * DAY, ...more }]));
  it('a lower back told lately, or at the start of the app, on a hinge and on a squat', () => {
    for (const p of [() => pain('lombar', 10), () => pain('lombar', 300, { source: 'onboarding' })]) {
      p();
      expect(rec(RDL, rows).kg).toBe(60);
      expect(rec('Barbell Back Squat (High Bar)', [...before('Barbell Back Squat (High Bar)', 36, 90, 8), ...weekly('Leg Extension', 36, 60)]).kg).toBe(60);
    }
  });
  it('not a sore elbow, for a hinge', () => {
    pain('cot-stang', 10);
    expect(rec(RDL, rows).kg).toBe(75);
  });
  it('the lift pinned as painful', () => {
    localStorage.setItem('dp-pain-memory', JSON.stringify({ [RDL]: { region: 'sold', intensity: 2, pinnedTs: NOW - 90 * DAY, substitute: CURL } }));
    expect(rec(RDL, rows).kg).toBe(60);
  });
});

describe('the way back up', () => {
  const rows = [...before(RDL, 36, 90, 9), ...weekly(CURL, 36, 45)];
  const next = (/** @type {any[]} */ done) => rec(RDL, [...rows, ...done], NOW + 7 * DAY * (done.length / 3));
  it('75, then 85, then the old 90 x 9: no more than that before it was done again', () => {
    const s1 = next(visit(RDL, 0, 75, 10));
    expect([s1.kg, s1.status]).toEqual([85, 'RETURN DELOAD']);
    const s2 = next([...visit(RDL, 0, 75, 10), ...visit(RDL, -7, 85, 10)]);
    expect([s2.kg, s2.repsTarget, s2.returnDeload]).toEqual([90, 9, undefined]);
  });
  it('a hard session back goes on along the ordinary ramp', () => {
    const [off, on] = both(RDL, [...rows, ...visit(RDL, 0, 75, 8, { rpe: 9.5 })].map((r) => ({ ...r, ts: r.ts - 7 * DAY, session: r.session - 7 * DAY })));
    expect(on).toEqual(off);
  });
  it('back on the ordinary cut the first day: no jump to 85', () => {
    expect(next(visit(RDL, 0, 60, 10)).kg).toBe(75);
  });
  it('he took 90 by himself the first day: 90 once more, not 75 and not a record', () => {
    expect(next(visit(RDL, 0, 90, 8)).kg).toBe(90);
  });
});

describe('coarse stacks', () => {
  const kg = (/** @type {number[]} */ stack, /** @type {number} */ w, share = 0.84) => {
    const near = (/** @type {number} */ k) => stack.reduce((a, b) => (Math.abs(b - k) < Math.abs(a - k) ? b : a));
    const under = (/** @type {number} */ k) => [...stack].reverse().find((x) => x < k) ?? stack[0];
    return liftBackKg({ multiplier: share, preGapW: w, session: 0 }, w, near(w * 0.68), near, under);
  };
  it('never the old load itself, never under today\'s cut', () => {
    expect(kg([20, 40, 60, 80, 100], 100)).toBe(80);
    expect(kg([20, 40, 60, 80], 80)).toBe(60);
    expect(kg([30, 60, 90], 90)).toBe(60); // nothing between: the same as today's cut
    expect(kg([10, 20, 30, 40, 50], 50)).toBe(40);
  });
  it('through an entered stack of 15 kg steps', () => {
    upsertGym({ id: 'g', name: 'g', stacks: {} });
    setGymStack('g', 'bailib_stack', [10, 25, 40, 55, 70, 85]);
    const [off, on] = both('Cable Row', [...before('Cable Row', 36, 70, 9), ...weekly('BB Shrug', 36, 60)]);
    expect([off.kg, on.kg]).toEqual([55, 55]);
  });
});

it('the lifts that load the lower back', () => {
  for (const n of [RDL, 'Trap Bar Deadlift', 'Barbell Back Squat (High Bar)', 'Barbell Row', 'Hip Thrust']) expect(loadsLowerBack(n), n).toBe(true);
  for (const n of [CURL, 'Leg Press', 'Cable Row', 'Flat DB Press', 'Pec Deck / Cable Fly']) expect(loadsLowerBack(n), n).toBe(false);
});
