// ══ DP ENGINE — RETURN-AFTER-GAP DELOAD + RAMP (detraining) ══════════════════
//
// Daniel decision #3 (APPROVED). Real failure in the founder's data: 3 months
// off legs → the engine (reading only the pre-gap lastW) let him chase a 230 PR
// + full v-taper volume on the first session back → "barely walk", DOMS / injury
// risk. After a training GAP for an exercise the COMEBACK must be DELOADED then
// RAMPED, fully automatic from the timestamped logs — no user input.
//
// Properties proved here (REAL production values — Leg Press, 5kg plate stack,
// pre-gap working load 200 kg, the founder's actual scenario):
//   1. ~3-month gap  → comeback ~60% (deep deload) + fewer sets + NO PR.
//   2. ~3-week gap   → comeback ~70% (mild deload).
//   3. ~5-day gap    → NO deload (normal missed-session / rest week).
//   4. Deeper-gap start is monotonic (3mo start < 3wk start).
//   5. The ramp restores toward full over ~3-4 comeback sessions.
//   6. No qualifying history (cold start / single log) → no deload (golden-safe).
//   7. The comeback caps PR — never prescribes at/above the pre-gap working load.
//
// DB is mocked with a mutable store (mirrors dp.machineCalibration.test.js).

import { describe, it, expect, beforeEach, vi } from 'vitest';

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

const EX = 'Leg Press';
const DAY = 24 * 3600 * 1000;
const WEEK = 7 * DAY;
// A fixed "now" so the gap arithmetic is deterministic.
const NOW = new Date(2026, 5, 1, 12, 0, 0).getTime();

beforeEach(() => {
  store = {};
  store['phase-override'] = 'BULK'; // masa-like; deterministic, avoids the CUT date branch
  // This file pins the RETURN-AFTER-GAP deload depth/ramp on RAW pre-gap loads. With
  // dp_e1rm_v1 now DEFAULT ON (THE FLIP 2026-06-08) the held/comeback load is re-
  // expressed in e1RM space, shifting the exact kg under assertion (e.g. a no-deload
  // hold climbs a notch via the find-your-weight catch-up). Force the e1RM cluster
  // OFF so the deload DEPTH + ramp logic stays isolated on the raw pre-gap load (the
  // e1RM-ON load path is covered by dp.e1rm.* + the calibration-sim).
  try {
    localStorage.setItem('_devFlags', JSON.stringify({
      dp_e1rm_v1: false, dp_strength_kalman_v1: false, dp_ceiling_v1: false,
      dp_base_lookback_v1: false,
    }));
  } catch { /* jsdom always provides localStorage */ }
});

/**
 * Seed the logs DB with a single steady pre-gap working session at `preGapW`,
 * logged `gapMs` before `at` (default NOW). Reps at target, rating potrivit so the
 * normal pipeline would HOLD at the pre-gap load if there were no gap.
 * @param {number} preGapW
 * @param {number} gapMs
 * @param {number} [at]
 */
function seedPreGap(preGapW, gapMs, at = NOW) {
  store['logs'] = [
    { ex: EX, w: preGapW, reps: 10, rpe: 7.5, ts: at - gapMs },
    { ex: EX, w: preGapW, reps: 10, rpe: 7.5, ts: at - gapMs - 2 * DAY },
    { ex: EX, w: preGapW, reps: 10, rpe: 7.5, ts: at - gapMs - 4 * DAY },
  ];
}

describe('DP return-after-gap deload — depth scales with gap', () => {
  it('3-month gap → deep deload ~60% of pre-gap load, fewer sets, NO PR', () => {
    seedPreGap(200, 13 * WEEK); // ~3 months
    const rec = DP.getSmartRecommendation(EX, null, null, NOW);
    expect(rec.status).toBe('RETURN DELOAD');
    // 200 × 0.60 = 120 → snaps to 120 on the leg_press_plates stack.
    expect(rec.kg).toBe(120);
    expect(rec.kg / 200).toBeCloseTo(0.6, 2);
    // NO PR — strictly below the pre-gap working load.
    expect(rec.kg).toBeLessThan(200);
    // Fewer sets on the comeback.
    expect(rec.setsAdjust).toBe(-1);
    expect(rec.returnDeload.session).toBe(0);
  });

  it('3-week gap → mild deload ~70% of pre-gap load', () => {
    seedPreGap(200, 3 * WEEK + DAY); // just over the 3-week trigger
    const rec = DP.getSmartRecommendation(EX, null, null, NOW);
    expect(rec.status).toBe('RETURN DELOAD');
    // 200 × 0.70 = 140 → snaps to 140.
    expect(rec.kg).toBe(140);
    expect(rec.kg / 200).toBeCloseTo(0.7, 2);
    expect(rec.setsAdjust).toBe(-1);
  });

  it('5-day gap → NO deload (a missed session / rest week is normal)', () => {
    seedPreGap(200, 5 * DAY);
    const rec = DP.getSmartRecommendation(EX, null, null, NOW);
    expect(rec.status).not.toBe('RETURN DELOAD');
    expect(rec.setsAdjust).toBeUndefined();
    expect(rec.returnDeload).toBeUndefined();
    // Normal double-progression holds the pre-gap load (no detraining cut).
    expect(rec.kg).toBe(200);
  });

  it('deeper gap starts lower than a milder gap (monotonic depth)', () => {
    seedPreGap(200, 13 * WEEK);
    const deep = DP.getSmartRecommendation(EX, null, null, NOW).kg;
    seedPreGap(200, 3 * WEEK + DAY);
    const mild = DP.getSmartRecommendation(EX, null, null, NOW).kg;
    expect(deep).toBeLessThan(mild);
  });
});

describe('DP return-after-gap ramp — restores toward full over ~3-4 sessions', () => {
  // Build a history: a steady pre-gap session, a 3-month gap, then `n` comeback
  // sessions each ~2 days apart. The most recent comeback log carries `lastW`,
  // and the helper counts comeback logs after the gap boundary as the ramp index.
  /** @param {number[]} comebackWeights ordered oldest→newest comeback loads */
  function seedRamp(comebackWeights) {
    const gapEnd = NOW - 1 * DAY; // first comeback session a day before now
    const logs = [];
    // Comeback sessions (oldest first here; getLogs sorts DESC anyway).
    comebackWeights.forEach((w, i) => {
      logs.push({ ex: EX, w, reps: 10, rpe: 6.5, ts: gapEnd + i * 2 * DAY });
    });
    // Pre-gap working session 3 months before the first comeback log.
    const preGapTs = gapEnd - 13 * WEEK;
    logs.push({ ex: EX, w: 200, reps: 10, rpe: 7.5, ts: preGapTs });
    logs.push({ ex: EX, w: 200, reps: 10, rpe: 7.5, ts: preGapTs - 2 * DAY });
    store['logs'] = logs;
  }

  it('session 1 (one comeback logged) ramps above the deep start', () => {
    // First comeback was 120 (60%); session 1 should aim ~73% → 146 → snaps 140/150.
    seedRamp([120]);
    const rec = DP.getSmartRecommendation(EX, null, null, NOW + 1 * DAY);
    expect(rec.status).toBe('RETURN DELOAD');
    expect(rec.returnDeload.session).toBe(1);
    // 200 × (0.60 + 0.13) = 146 → still below pre-gap (no PR), above the 120 start.
    expect(rec.kg).toBeGreaterThan(120);
    expect(rec.kg).toBeLessThan(200);
  });

  it('ramp climbs each session and EXITS to full (no deload) by ~session 4', () => {
    // session 3: 0.60 + 3×0.13 = 0.99 → still a deload (just under full).
    seedRamp([120, 140, 160, 170]); // 4 comeback logs → session index 4
    const recExited = DP.getSmartRecommendation(EX, null, null, NOW + 4 * DAY);
    // multiplier 0.60 + 4×0.13 = 1.12 ≥ 1 → window complete → NO deload status.
    expect(recExited.status).not.toBe('RETURN DELOAD');
    expect(recExited.returnDeload).toBeUndefined();
  });
});

describe('DP return-after-gap — golden-safe no-ops', () => {
  it('no logs (cold start) → no deload', () => {
    store['logs'] = [];
    const rec = DP.getSmartRecommendation(EX, null, null, NOW);
    expect(rec.status).not.toBe('RETURN DELOAD');
    expect(rec.returnDeload).toBeUndefined();
  });

  it('a single 3-month-old log → deload (one logged session then a long break)', () => {
    store['logs'] = [{ ex: EX, w: 200, reps: 10, rpe: 7.5, ts: NOW - 13 * WEEK }];
    // The commonest comeback: one historical session, then 3 months off. The
    // gap-from-now path anchors the pre-gap load on that single log → deep deload.
    const rec = DP.getSmartRecommendation(EX, null, null, NOW);
    expect(rec.status).toBe('RETURN DELOAD');
    expect(rec.kg).toBe(120); // 200 × 0.60 deep deload
    expect(rec.returnDeload.session).toBe(0);
  });

  it('_returnDeload helper returns null when every gap is < 3 weeks', () => {
    store['logs'] = [
      { ex: EX, w: 200, reps: 10, rpe: 7.5, ts: NOW - 2 * DAY },
      { ex: EX, w: 200, reps: 10, rpe: 7.5, ts: NOW - 4 * DAY },
      { ex: EX, w: 200, reps: 10, rpe: 7.5, ts: NOW - 6 * DAY },
    ];
    expect(DP._returnDeload(EX, NOW)).toBeNull();
  });
});

// Founder replay 2026-10-09: Smith OHP last logged in June (17 weeks) was halved to
// 12 kg as a "comeback" while he pressed 60 on the Machine Shoulder Press every week.
describe('return deload — the movement was not laid off (dp_return_deload_sibling_v1)', () => {
  const seed = () => {
    store['logs'] = [
      ...Array.from({ length: 17 }, (_, i) => NOW - 4 * DAY - i * WEEK).flatMap((ts) => [ts, ts - 60_000]
        .map((at) => ({ ex: 'Machine Shoulder Press', w: 60, reps: 9, rpe: 7.5, ts: at }))),
      { ex: 'Smith OHP', w: 25, reps: 8, rpe: 7.5, ts: NOW - 17 * WEEK },
      { ex: 'Smith OHP', w: 25, reps: 7, rpe: 7.5, ts: NOW - 17 * WEEK - 60_000 },
    ];
  };

  it('a same-pattern lift trained within the window → no comeback deload', () => {
    seed();
    const rec = DP.getSmartRecommendation('Smith OHP', null, null, NOW);
    expect(rec.status).not.toBe('RETURN DELOAD');
    expect(rec.kg).toBeGreaterThanOrEqual(24);
  });

  it('flag OFF → the legacy own-log comeback deload', () => {
    seed();
    localStorage.setItem('_devFlags', JSON.stringify({
      dp_e1rm_v1: false, dp_strength_kalman_v1: false, dp_ceiling_v1: false,
      dp_base_lookback_v1: false, dp_return_deload_sibling_v1: false,
    }));
    expect(DP.getSmartRecommendation('Smith OHP', null, null, NOW).status).toBe('RETURN DELOAD');
  });
});

describe('dp_return_deload_sessions_v1 — the ramp counts SESSIONS, the newest gap wins (Codex audit 12-15)', () => {
  /** @param {number} at @param {number} w @param {number} n */
  const sessionRows = (at, w, n) => Array.from({ length: n }, (_, k) => ({ ex: EX, w, reps: 10, rpe: 7, ts: at + k * 120_000, session: at }));
  const flagOff = () => {
    const f = JSON.parse(localStorage.getItem('_devFlags') || '{}');
    localStorage.setItem('_devFlags', JSON.stringify({ ...f, dp_return_deload_sessions_v1: false }));
  };

  it('three sets at the first comeback are ONE session of ramp', () => {
    const back = NOW - 1 * DAY;
    store['logs'] = [...sessionRows(back, 120, 3), ...sessionRows(back - 13 * WEEK, 200, 3)];
    const rec = DP.getSmartRecommendation(EX, null, null, NOW + 1 * DAY);
    expect(rec.status).toBe('RETURN DELOAD');
    expect(rec.returnDeload.session).toBe(1);
  });

  it('a fresh 4-week break counts even behind an older, longer one', () => {
    const back = NOW - 4 * WEEK;
    store['logs'] = [...sessionRows(back, 140, 4), ...sessionRows(back - 8 * WEEK, 200, 3)];
    const rec = DP.getSmartRecommendation(EX, null, null, NOW);
    expect(rec.status).toBe('RETURN DELOAD');
    expect(rec.returnDeload.session).toBe(0);
    expect(rec.kg).toBeLessThan(140);
  });

  it('flag OFF: the legacy count (sets) and the longest gap', () => {
    flagOff();
    const back = NOW - 4 * WEEK;
    store['logs'] = [...sessionRows(back, 140, 4), ...sessionRows(back - 8 * WEEK, 200, 3)];
    expect(DP.getSmartRecommendation(EX, null, null, NOW).returnDeload).toBeUndefined();
  });
});

// Codex fix-review 12-16 ww #1 — Lat Pulldown 40 x 10 every session, a fat-finger 70 on the
// LAST set before a 4-week break: the comeback ramp anchored on 70 for 3 visits.
describe('dp_pregap_skip_lone_v1 — a lone typo before the break does not anchor the comeback', () => {
  const LP = 'Lat Pulldown';
  /** @param {number} at @param {number[]} ws */
  const sess = (at, ws) => ws.map((w, k) => ({ ex: LP, w, reps: 10, rpe: 7.5, ts: at + k * 150_000, session: at }));
  const T0 = NOW - 4 * WEEK - 11 * DAY;
  const back = NOW - 2 * DAY;
  const seed = () => {
    store['logs'] = [
      ...sess(T0, [40, 40, 40]), ...sess(T0 + 3 * DAY, [40, 40, 40]), ...sess(T0 + 6 * DAY, [40, 40, 40]),
      ...sess(T0 + 9 * DAY, [40, 40, 70]), ...sess(back, [40, 40, 40]),
    ].sort((a, b) => b.ts - a.ts);
  };

  it('visit 2 ramps from the 40s, not the 70', () => {
    seed();
    const rd = DP._returnDeload(LP, NOW);
    expect(rd?.session).toBe(1);
    expect(rd?.preGapW).toBe(40);
  });

  it('the first visit back (gap from now) skips it too', () => {
    seed();
    store['logs'] = store['logs'].filter((/** @type {any} */ r) => r.ts < back);
    expect(DP._returnDeload(LP, NOW)?.preGapW).toBe(40);
  });

  it('flag OFF: the legacy anchor on the newest pre-gap row (70)', () => {
    seed();
    const f = JSON.parse(localStorage.getItem('_devFlags') || '{}');
    localStorage.setItem('_devFlags', JSON.stringify({ ...f, dp_pregap_skip_lone_v1: false, dp_pregap_top_set_v1: false }));
    expect(DP._returnDeload(LP, NOW)?.preGapW).toBe(70);
  });
});

describe('dp_return_anchor_chain_v1 — breaks in a row do not stack the deload (audit engine-2)', () => {
  const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({
    dp_e1rm_v1: false, dp_strength_kalman_v1: false, dp_ceiling_v1: false,
    dp_base_lookback_v1: false, dp_return_deload_sibling_v1: false, dp_return_anchor_chain_v1: on,
  }));
  /** One visit: three sets at w. */
  const visit = (w, ts, extra = {}) => [2, 1, 0].map((s) => ({ ex: EX, w, reps: 10, rpe: 6.5, rk: w, set: s + 1, session: ts, ts: ts + s * 180000, ...extra }));
  /** A lift rotated in every 4 weeks; he does exactly what is asked, every set easy. */
  const follow = (visits) => {
    store['logs'] = visit(200, NOW);
    const kgs = [];
    for (let i = 1; i <= visits; i++) {
      const t = NOW + i * 4 * WEEK;
      const { kg } = DP.getSmartRecommendation(EX, null, t);
      kgs.push(kg);
      store['logs'] = [...visit(kg, t), ...store['logs']];
    }
    return kgs;
  };

  it('a lift trained every 4 weeks, all sets easy, holds its comeback load', () => {
    flags(true);
    const kgs = follow(26); // two years
    expect(kgs[0]).toBeLessThan(200);
    expect(Math.min(...kgs)).toBe(kgs[0]);
  });

  it('a hard comeback set is real information: the anchor stays on it', () => {
    flags(true);
    store['logs'] = [...visit(140, NOW - 4 * WEEK, { rpe: 10 }), ...visit(200, NOW - 8 * WEEK)];
    expect(DP._returnDeload(EX, NOW).preGapW).toBe(140);
  });

  it('going lighter than asked on the comeback keeps the anchor on it', () => {
    flags(true);
    store['logs'] = [...visit(100, NOW - 4 * WEEK, { rk: 140 }), ...visit(200, NOW - 8 * WEEK)];
    expect(DP._returnDeload(EX, NOW).preGapW).toBe(100);
  });

  it('the longest break of the chain sets the depth', () => {
    flags(true);
    store['logs'] = [...visit(120, NOW - 4 * WEEK), ...visit(200, NOW - 30 * WEEK)];
    const rd = DP._returnDeload(EX, NOW);
    expect(rd.preGapW * rd.multiplier).toBeCloseTo(120, 5);
  });

  it('flag OFF: the legacy ratchet', () => {
    flags(false);
    const kgs = follow(6);
    expect(kgs.at(-1)).toBeLessThan(kgs[0] / 2);
  });
});
