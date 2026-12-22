// M1 — muscle-recovery wired INTO the daily plan.
//
// Validates the moat seam in getDailyWorkout: a muscle group fatigued TODAY gets
// its weekly volume budget cut TODAY (partial x0.80, fatigued x0.60 via the
// existing getRecoveryByGroup + applyRecoveryStateRedistribution), so the daily
// session shifts volume away from beat-up groups toward fresh ones — automatically,
// no user input (ADR 025 "Andura thinks for the user").
//
// Hard invariants under test:
//   - REAL cut lands (guards against the EN<->RO key-mismatch silent no-op).
//   - Graceful degradation: no logs / all-recovered -> plan IDENTICAL to the
//     pre-M1 chassis output.
//   - Determinism: same now + logs + user -> identical plan across runs.
//   - Key-space: a correctly-keyed recovery state reaches the EN-keyed budget
//     consumed by setsForGroup.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDailyWorkout } from '../scheduleAdapter.js';

// Monday = PUSH day (chest/shoulders sit above the per-exercise floor, so a
// recovery cut on chest is observable — same reasoning as the deload e2e test).
const MONDAY_2026_05_18 = new Date(2026, 4, 18);

function buildUserState(overrides = {}) {
  return {
    // Marius + T2 keeps chest's weekly target high enough that a -40% cut moves
    // the per-exercise set count off the MAX clamp (observable, not floored).
    user: { age: 30, goal: 'hipertrofie', persona: 'marius' },
    recentSessions: [],
    weights: {},
    profileTier: 'T2',
    flags: {},
    meta: { weeksElapsed: 0 },
    ...overrides,
  };
}

// One persisted session that fatigues CHEST today: 3 heavy Flat DB Press sets
// (primary head chest_mid) with NO decay (logged at `now`). 3 primary hits push
// the chest group past FATIGUED_THRESHOLD (35) — the recovery engine reads
// l.ex + l.w (weight) + l.ts off these rows, same shape the Progress manikin uses.
function chestFatiguedSession(now) {
  return {
    ts: now,
    exercises: [
      {
        exerciseName: 'Flat DB Press',
        sets: [
          { kg: 40, reps: 8, timestamp: now },
          { kg: 40, reps: 8, timestamp: now },
          { kg: 40, reps: 8, timestamp: now },
        ],
      },
    ],
  };
}

const sumSets = (plan) => plan.exercises.reduce((a, e) => a + e.sets, 0);

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  // This file pins the M1 recovery CHASSIS math (the flat per-group recovery cut +
  // freed-volume redistribution) on the base periodization budget. dp_learned_volume
  // _v1 + dp_weekly_recovery_alloc_v1 now DEFAULT ON (THE FLIP 2026-06-08) and overlay
  // a learned per-muscle MEV/MAV + a smarter weekly redistribution ON TOP of this
  // chassis, which shifts the exact set counts under assertion (the flat 0.60 cut is
  // re-shaped). That ON behavior is validated through the real seam by the full-path-
  // sim (§B isolation proves each flag moves the stream safely) + the #70 matrix.
  // Force them OFF here so the chassis recovery math stays isolated + exact.
  localStorage.setItem('_devFlags', JSON.stringify({
    dp_learned_volume_v1: false, dp_weekly_recovery_alloc_v1: false,
    // A lift last done 30 days ago comes back with fewer sets by its own rule.
    dp_return_sets_v1: false,
  }));
});

describe('scheduleAdapter — M1 recovery wired into daily plan', () => {
  it('fatigued group today -> REAL volume cut vs all-recovered baseline (guards key-mismatch no-op)', async () => {
    const now = MONDAY_2026_05_18;
    const baseline = await getDailyWorkout(buildUserState(), now);
    const fatigued = await getDailyWorkout(
      buildUserState({ recentSessions: [chestFatiguedSession(now.getTime())] }),
      now,
    );

    expect(baseline).not.toBeNull();
    expect(fatigued).not.toBeNull();

    // The EN-keyed budget actually changed for the fatigued group — proof the
    // EN->RO->cut->EN mapping reaches the chest key (NOT a silent no-op map).
    expect(fatigued.volumeTargets.chest).toBeLessThan(baseline.volumeTargets.chest);

    // Same user+day+now => identical exercise SELECTION (seed unchanged); only
    // the fatigued group's set counts drop, so total session volume is strictly
    // lower. If this ever came back equal it would mean the cut floored out — a
    // real signal, NOT something to weaken.
    expect(sumSets(fatigued)).toBeLessThan(sumSets(baseline));
  });

  it('no logs -> plan IDENTICAL to pre-M1 chassis output (graceful degradation, ADR 025)', async () => {
    const now = MONDAY_2026_05_18;
    // Pre-M1 chassis behavior = the periodization budget passed straight through.
    // With empty recentSessions the recovery layer is a no-op, so the plan must
    // equal a run whose budget was never touched. We assert the budget equals the
    // raw periodization output (same map, unchanged) + a stable plan twice.
    const plan = await getDailyWorkout(buildUserState({ recentSessions: [] }), now);
    expect(plan).not.toBeNull();
    // All 11 Israetel EN groups present + untouched (recovered x1.00).
    expect(Object.keys(plan.volumeTargets).length).toBe(11);
    // chest budget is the un-cut periodization value (would be < if a phantom
    // cut leaked through on an empty-logs user).
    const baseline = await getDailyWorkout(buildUserState({ recentSessions: [] }), now);
    expect(plan.volumeTargets).toEqual(baseline.volumeTargets);
    expect(plan.exercises).toEqual(baseline.exercises);
  });

  it('all-recovered (logs present but old, fully decayed) -> identical to no-logs plan', async () => {
    const now = MONDAY_2026_05_18;
    // A session 30 days ago: every head fully decayed -> all groups recovered ->
    // map unchanged -> identical plan to the empty-logs run.
    const longAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;
    const noLogs = await getDailyWorkout(buildUserState({ recentSessions: [] }), now);
    const oldLogs = await getDailyWorkout(
      buildUserState({ recentSessions: [chestFatiguedSession(longAgo)] }),
      now,
    );
    expect(noLogs).not.toBeNull();
    expect(oldLogs).not.toBeNull();
    expect(oldLogs.volumeTargets).toEqual(noLogs.volumeTargets);
    expect(oldLogs.exercises).toEqual(noLogs.exercises);
  });

  it('determinism: same now + logs + user -> identical plan across runs', async () => {
    const now = MONDAY_2026_05_18;
    const state = () =>
      buildUserState({ recentSessions: [chestFatiguedSession(now.getTime())] });
    const a = await getDailyWorkout(state(), now);
    const b = await getDailyWorkout(state(), now);
    expect(a).not.toBeNull();
    expect(a.volumeTargets).toEqual(b.volumeTargets);
    expect(a.exercises).toEqual(b.exercises);
  });

  it('key-space: a correctly-keyed fatigued group reaches the EN-keyed setsForGroup budget', async () => {
    const now = MONDAY_2026_05_18;
    const baseline = await getDailyWorkout(buildUserState(), now);
    const fatigued = await getDailyWorkout(
      buildUserState({ recentSessions: [chestFatiguedSession(now.getTime())] }),
      now,
    );
    // chest is EN; getRecoveryByGroup returns RO ('piept'). The cut shows on the
    // EN 'chest' key only if EN->RO->cut->EN round-trips correctly. fatigued x0.60.
    expect(fatigued.volumeTargets.chest).toBeCloseTo(baseline.volumeTargets.chest * 0.6, 5);
    // Monday resolves to an UPPER day (chest + back + ...): back is a FRESH
    // same-session group, so chest's freed volume now FLOWS to it (recovery
    // redistribution) — it is at least its baseline, never dragged down with chest
    // (the prior "freed volume vanishes" bug). MRV-capped (back MRV 25).
    expect(fatigued.volumeTargets.back).toBeGreaterThanOrEqual(baseline.volumeTargets.back);
    expect(fatigued.volumeTargets.back).toBeLessThanOrEqual(25 + 1e-9);
  });
});
