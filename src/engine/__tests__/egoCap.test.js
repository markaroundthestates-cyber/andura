// ══ BUILD #6/B — ego-jump cap tests (F4 spec §B) ═════════════════════════════
// (1) Pure isEgoJump / egoCappedKg.
// (2) FLAG-OFF byte-identical: with dp_ego_cap_v1 OFF (default), an ego-jump set
//     calibrates + adjusts EXACTLY as legacy (no cap, factor learns the load).
// (3) FLAG-ON: an ego jump caps the next set + down-weights calibration; the cap
//     never craters (PR-floored); a non-ego set is untouched.

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { isEgoJump, egoCappedKg, EGO_JUMP_RATIO } from '../dp/egoCap.js';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import * as flags from '../../util/featureFlags.js';

describe('isEgoJump / egoCappedKg — pure', () => {
  it('flags an aggressive jump that was hard', () => {
    expect(isEgoJump({ recKg: 60, loggedKg: 80, loggedReps: 8, rMin: 8, wasHard: true })).toBe(true);
  });
  it('flags an aggressive jump that missed reps', () => {
    expect(isEgoJump({ recKg: 60, loggedKg: 80, loggedReps: 5, rMin: 8, wasHard: false })).toBe(true);
  });
  it('does NOT flag a modest jump within ratio', () => {
    expect(isEgoJump({ recKg: 60, loggedKg: 70, loggedReps: 8, rMin: 8, wasHard: true })).toBe(false);
  });
  it('does NOT flag an aggressive jump that was easy + hit reps', () => {
    expect(isEgoJump({ recKg: 60, loggedKg: 90, loggedReps: 10, rMin: 8, wasHard: false })).toBe(false);
  });

  // ── easy-exempt (dp_ego_cap_easy_exempt_v1) — EASY = demonstrated capacity ──
  // Real session: Close-Grip Bench logged ≫ rec, rated USOR, a rep short. The
  // missed rep alone must NOT make it an ego jump when the user rated it easy.
  it('does NOT flag a big jump + missed reps when rated EASY (wasEasy true)', () => {
    expect(isEgoJump({ recKg: 25, loggedKg: 50, loggedReps: 9, rMin: 10, wasHard: false, wasEasy: true })).toBe(false);
  });
  it('STILL flags a big jump + missed reps when NOT easy (wasEasy false — unchanged)', () => {
    expect(isEgoJump({ recKg: 25, loggedKg: 50, loggedReps: 9, rMin: 10, wasHard: false, wasEasy: false })).toBe(true);
  });
  it('STILL flags a big jump rated HARD even if wasEasy is somehow true (wasHard wins)', () => {
    expect(isEgoJump({ recKg: 60, loggedKg: 90, loggedReps: 5, rMin: 8, wasHard: true, wasEasy: true })).toBe(true);
  });
  it('a jump within ratio is NOT an ego jump regardless of wasEasy', () => {
    expect(isEgoJump({ recKg: 60, loggedKg: 70, loggedReps: 5, rMin: 8, wasHard: false, wasEasy: false })).toBe(false);
  });

  it('egoCappedKg = the original rec (never above it)', () => {
    expect(egoCappedKg(60)).toBe(60);
    expect(egoCappedKg(60)).toBeLessThan(60 * EGO_JUMP_RATIO);
  });
});

describe('ego-cap wired into checkInSessionAdjust', () => {
  const EX = 'Lat Pulldown';
  beforeEach(() => {
    localStorage.clear();
    const base = Date.UTC(2026, 0, 1);
    DB.set('logs', [
      { ex: EX, w: 60, reps: 10, rpe: 7.5, ts: base + 2 * 86400000 },
      { ex: EX, w: 60, reps: 10, rpe: 7.5, ts: base + 1 * 86400000 },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  function calFactor() {
    const f = /** @type {any} */ (DB.get('dp-cal-factors')) || {};
    return f[EX] ? f[EX].kgFactor : null;
  }

  it('FLAG OFF (default) — an ego jump is NOT capped and DOES calibrate (byte-identical legacy)', () => {
    // dp_ego_cap_v1 flipped default-ON (Wave 2026-06-14); pin it OFF to assert the
    // legacy (no-cap, calibration-runs) path explicitly.
    localStorage.setItem('_devFlags', JSON.stringify({ dp_ego_cap_v1: false }));
    // greu ego jump: rec 60, logged 90 (×1.5), rated greu. Flag off → no egoCap msg,
    // factor learns the 90 (legacy behavior).
    const r = DP.checkInSessionAdjust(EX, [10], [6], {
      recKg: 60, recReps: 10, loggedKg: 90, setIdx: 1, nowMs: Date.UTC(2026, 0, 5),
    });
    expect(calFactor()).not.toBe(null); // legacy: calibration ran
    // Whatever the legacy adjust is, it is NOT the egoCap message.
    if (r && r.msg) expect(r.msg).not.toContain('construim corect');
  });

  it('FLAG ON — an ego jump caps the next set + skips calibration', () => {
    vi.spyOn(flags, 'isEnabled').mockImplementation((id) => id === 'dp_ego_cap_v1');
    const r = DP.checkInSessionAdjust(EX, [10], [6], {
      recKg: 60, recReps: 10, loggedKg: 90, setIdx: 1, nowMs: Date.UTC(2026, 0, 5),
    });
    expect(r.adjust).toBe(true);
    expect(r.dir).toBe('down');
    // Capped at rec × ratio = 75, snapped to the equipment step, and < the logged 90.
    expect(r.newKg).toBeLessThan(90);
    expect(r.newKg).toBeGreaterThan(0);
    // Calibration did NOT learn from the inflated 90.
    expect(calFactor()).toBe(null);
  });

  it('FLAG ON — a non-ego set is untouched (calibrates normally)', () => {
    vi.spyOn(flags, 'isEnabled').mockImplementation((id) => id === 'dp_ego_cap_v1');
    DP.checkInSessionAdjust(EX, [7.5], [10], {
      recKg: 60, recReps: 10, loggedKg: 62, setIdx: 1, nowMs: Date.UTC(2026, 0, 5),
    });
    expect(calFactor()).not.toBe(null);
  });
});

// Founder debug log 2026-11-14: Seated Calf shown 95x10, logged 150x11 "potrivit" →
// "You jumped up a lot and it got heavy". 11 reps BEAT the shown 10; the ego test
// read the phase minimum (12) instead. dp_ego_cap_target_reps_v1 reads the shown reps.
describe('ego-jump cap — missed reps measured against the shown target', () => {
  const EX = 'Seated Calf Raise Machine';
  beforeEach(() => {
    localStorage.clear();
    const base = Date.UTC(2026, 0, 1);
    DB.set('logs', [
      { ex: EX, w: 100, reps: 9, rpe: 7.5, ts: base + 2 * 86400000 },
      { ex: EX, w: 100, reps: 9, rpe: 7.5, ts: base + 1 * 86400000 },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  const run = (/** @type {string[]} */ on) => {
    vi.spyOn(flags, 'isEnabled').mockImplementation((id) => on.includes(id));
    const rMin = DP.getPhaseAwareRepRange(EX, false)[0];
    // shown target 2 below the phase minimum; the user beats it by one rep
    return DP.checkInSessionAdjust(EX, [7.5], [rMin - 1], {
      recKg: 95, recReps: rMin - 2, loggedKg: 150, setIdx: 1, nowMs: Date.UTC(2026, 0, 5),
    });
  };

  it('beating the shown reps after a big jump is not called "too heavy"', () => {
    const r = run(['dp_ego_cap_v1', 'dp_ego_cap_target_reps_v1']);
    expect(r?.msg ?? '').not.toContain('construim corect');
    expect(r?.msg ?? '').not.toContain('build it right');
  });

  it('flag OFF keeps the legacy phase-minimum test (the cap fires)', () => {
    const r = run(['dp_ego_cap_v1']);
    expect(r.adjust).toBe(true);
    expect(r.dir).toBe('down');
    expect(r.newKg).toBeLessThan(150);
  });
});

// Founder sessions 2026-12-04 / 12-07 / 12-21: a jump far above the rec, short on
// reps (rated 8.5), then the next set was shown at rec x 1.25 — ABOVE the rec he had
// just failed to justify (RDL 110, shoulder press 70, pec deck 64). He went back to
// the rec every time. The next set now returns to the original rec, never below the
// PR floor (RDL: 110x5 / 100x8 in November → 100). Logs = the real sets logged before
// the jump; flags = shipped defaults.
describe('ego-jump cap — real cases return to the original rec', () => {
  afterEach(() => vi.restoreAllMocks());
  const day = (/** @type {string} */ d, /** @type {number} */ i) => Date.parse(`${d}T07:00:00Z`) + i * 60000;
  const CASES = [
    {
      ex: 'Romanian Deadlift', recKg: 90, recReps: 8, loggedKg: 120, reps: 3, expectKg: 100, nowMs: day('2026-12-04', 9),
      logs: [
        ['2026-11-08', 90, 8], ['2026-11-08', 90, 8], ['2026-11-08', 110, 5],
        ['2026-11-18', 100, 8], ['2026-11-18', 100, 5], ['2026-11-18', 60, 8],
        ['2026-12-04', 90, 12],
      ],
    },
    {
      ex: 'Machine Shoulder Press', recKg: 60, recReps: 8, loggedKg: 80, reps: 3, nowMs: day('2026-12-07', 9),
      logs: [
        ['2026-11-30', 50, 9], ['2026-12-03', 50, 9], ['2026-12-03', 50, 9], ['2026-12-03', 50, 8],
        ['2026-12-07', 60, 8],
      ],
    },
    {
      ex: 'Reverse Pec Deck', recKg: 50, recReps: 12, loggedKg: 77, reps: 5, nowMs: day('2026-12-21', 9),
      logs: [
        ['2026-12-05', 41, 12], ['2026-12-05', 50, 9], ['2026-12-08', 50, 10], ['2026-12-08', 50, 9],
        ['2026-12-14', 50, 9], ['2026-12-14', 50, 10], ['2026-12-17', 50, 12], ['2026-12-17', 50, 11],
      ],
    },
  ];
  for (const c of CASES) {
    it(`${c.ex}: rec ${c.recKg} → ${c.loggedKg}x${c.reps} hard → next set ${c.expectKg ?? c.recKg} (was rec x 1.25)`, () => {
      localStorage.clear();
      DB.set('logs', c.logs.map(([d, w, reps], i) => ({ ex: c.ex, w, kg: w, reps: String(reps), rpe: 7.5, ts: day(/** @type {string} */ (d), i) })));
      const r = DP.checkInSessionAdjust(c.ex, [8.5], [c.reps], {
        recKg: c.recKg, recReps: c.recReps, loggedKg: c.loggedKg, setIdx: 1, nowMs: c.nowMs,
      });
      expect(r.adjust).toBe(true);
      expect(r.dir).toBe('down');
      expect(r.newKg).toBe(c.expectKg ?? c.recKg);
      expect(r.newKg).toBeLessThan(c.recKg * EGO_JUMP_RATIO);
      expect(r.msg).toContain(String(r.newKg));
    });
  }
});
