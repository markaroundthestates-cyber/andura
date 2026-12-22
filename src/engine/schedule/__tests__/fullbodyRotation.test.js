// dp_fullbody_rotation_v1 (2026-12-21, probe firstweek1221) — a full-body day has 8 slots
// for 9 MEV groups and the same group lost its slot every day. Real case: M 35, 85 kg,
// 180 cm, intermediar, masa, gym, Mon/Tue/Thu/Fri + Pain CDL lombar → capped to 3 full-body
// days (Mon/Tue/Fri): triceps 0/6 all week. The dropped group now rotates (swap, same count).

import { describe, it, expect, beforeEach } from 'vitest';
import { world, resetWorld } from '../../../../tests/engine/full-path-sim/fp-config.js';
import { DEV_FLAGS_KEY } from '../../../util/featureFlags.js';
import { DB } from '../../../db.js';
import { groupForExerciseBig11 } from '../../muscleRecovery.js';
import { ISRAETEL_BASELINES, BIG11_RO_TO_EN_MAP } from '../../periodization/constants.js';
import { fullbodyRotationPlan, fullbodyWeekPosition, applyRotationSwaps, fillToFloor } from '../fullbodyRotation.js';

// The `full` cluster's MEV groups in buildSession's priority order.
const FULL = [
  ['piept', 8], ['spate', 10], ['umeri', 8], ['biceps', 8], ['triceps', 6],
  ['picioare-quads', 8], ['picioare-hamstrings', 6], ['fese', 6], ['gambe', 8],
].map(([g, mev]) => ({ g, mev }));

describe('fullbodyRotationPlan', () => {
  it('8 slots x 3 days: glutes, hams, triceps each rest one different day', () => {
    const plan = fullbodyRotationPlan(FULL, 8, 3);
    expect(plan.skipDay).toEqual({ fese: 0, 'picioare-hamstrings': 1, triceps: 2 });
    expect(plan.perAppearance.triceps).toBe(3); // 2 days x 3 = MEV 6
    expect(plan.perAppearance.spate).toBe(4); // 3 days x 4 >= MEV 10
    expect(plan.perAppearance.piept).toBe(3);
  });
  it('beginner 5 slots x 3 days cannot fit 9 groups at MEV → no plan', () => {
    expect(fullbodyRotationPlan(FULL, 5, 3)).toBeNull();
  });
  it('2 full-body days → every group needs both days → no plan', () => {
    expect(fullbodyRotationPlan(FULL, 8, 2)).toBeNull();
  });
});

describe('fullbodyWeekPosition', () => {
  it('only an all-full-body week', () => {
    expect(fullbodyWeekPosition(['full', 'full', 'full'], 2)).toEqual({ n: 3, k: 2 });
    expect(fullbodyWeekPosition(['upper', 'lower', 'full'], 2)).toBeNull();
    expect(fullbodyWeekPosition(['full'], 0)).toBeNull();
  });
});

describe('applyRotationSwaps / fillToFloor', () => {
  const G = { A: 'piept', B: 'fese', C: 'triceps' };
  const base = () => [{ name: 'A' }, { name: 'B' }];
  const run = (k) => {
    const chosen = base();
    applyRotationSwaps({
      chosen, order: ['piept', 'triceps', 'fese'], skipDay: { fese: 0, triceps: 1 }, k,
      groupOf: (n) => G[n], isIsolation: () => true, isProtected: () => false,
      pickFor: (g) => (g === 'triceps' ? { name: 'C' } : null),
      replace: (i, ex) => chosen.splice(i, 1, ex),
    });
    return chosen.map((e) => e.name);
  };
  it('the resting group gives its slot to the missing group', () => {
    expect(run(0)).toEqual(['A', 'C']);
  });
  it('on the missing group\'s own rest day nothing moves', () => {
    expect(run(1)).toEqual(['A', 'B']);
  });
  it('raises a group to its floor within per-exercise caps', () => {
    expect(fillToFloor([2], 3, () => 3)).toEqual([3]);
    expect(fillToFloor([3, 2], 6, () => 3)).toEqual([3, 3]);
    expect(fillToFloor([4], 3, () => 5)).toEqual([4]);
  });
});

const HIS_WEEK = [true, true, false, true, true, false, false]; // Mon/Tue/Thu/Fri
const on = (w) => w.flatMap((a, i) => (a ? [i] : []));
const BAD = /deadlift|good.?morning|back extension|hyperext|reverse hyper|glute.?ham|nordic|barbell.*squat|back squat|front squat|goblet|bent.?over|pendlay|t-bar|hip thrust|rack pull|swing|clean|pull.?through|superman|hip hinge|smith.*squat|lunge|split squat/i;
const MON = new Date(2026, 11, 21, 8, 0);

async function lumbarWeek(flagOn) {
  const days = [];
  const sets = {};
  for (const off of on(HIS_WEEK)) {
    resetWorld();
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_injured_cap_own_days_v1: true, dp_lift_scores_v1: false, dp_fullbody_rotation_v1: flagOn }));
    localStorage.setItem('wv2-schedule-store', JSON.stringify({ state: { days: HIS_WEEK.map((a) => (a ? 'training' : 'rest')) } }));
    // Severe (3): since dp_injured_cap_severe_only_v1 only a severe report caps the week.
    DB.set('pain-cdl', [{ type: 'pain', region: 'lombar', intensity: 3, ts: new Date(2026, 11, 21, 7, 0).getTime() }]);
    world.useOnboardingStore.setState({
      data: { age: 35, sex: 'm', trainingType: 'gym', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 85, height: 180 },
      completed: true,
      completedAt: MON.getTime(),
    });
    const plan = await world.composePlannedWorkoutToday(new Date(MON.getTime() + off * 86400000));
    if (!plan || plan.error || !plan.exercises?.length) continue;
    days.push({ off, exercises: plan.exercises, min: plan.estimatedDuration });
    for (const e of plan.exercises) {
      for (const g of groupForExerciseBig11(e.engineName)) {
        const en = BIG11_RO_TO_EN_MAP[g] ?? g;
        sets[en] = (sets[en] ?? 0) + (e.sets || 0);
      }
    }
  }
  return { days, sets };
}

describe('dp_fullbody_rotation_v1 — lumbar full-body week through the compose path', () => {
  beforeEach(() => localStorage.clear());

  it('OFF — triceps loses its slot every day: 0/6 (the bug)', async () => {
    const { days, sets } = await lumbarWeek(false);
    expect(days.map((d) => d.off)).toEqual([0, 1, 4]);
    expect(sets.triceps ?? 0).toBe(0);
  }, 120000);

  it('ON — every group at MEV, same exercise count, no hinge/axial lift, <= 75 min', async () => {
    const off = await lumbarWeek(false);
    const { days, sets } = await lumbarWeek(true);
    expect(days.map((d) => d.off)).toEqual([0, 1, 4]);
    expect(days.map((d) => d.exercises.length)).toEqual(off.days.map((d) => d.exercises.length));
    for (const d of days) {
      for (const e of d.exercises) expect(BAD.test(e.engineName)).toBe(false);
      expect(d.min).toBeLessThanOrEqual(75);
    }
    for (const [g, { MEV }] of Object.entries(ISRAETEL_BASELINES)) {
      if (MEV > 0) expect(sets[g] ?? 0, g).toBeGreaterThanOrEqual(MEV);
    }
  }, 120000);
});
