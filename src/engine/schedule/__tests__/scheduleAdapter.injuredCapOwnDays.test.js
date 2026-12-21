// dp_injured_cap_own_days_v1 (2026-12-21, audit firstweek1221) — the injured day cap (3)
// kept fixed Mon/Thu/Sun. Real case: M 35, 85 kg, 180 cm, intermediar, masa, gym, calendar
// Mon/Tue/Thu/Fri, Pain CDL lombar → only Mon + Thu composed (Sunday is his rest day):
// 2 Full-body sessions, chest 6/8, back 8/10, quads 6/8, hams 5/6. The cap now keeps 3 of
// HIS days, spread widest.

import { describe, it, expect, beforeEach } from 'vitest';
import { world, resetWorld } from '../../../../tests/engine/full-path-sim/fp-config.js';
import { DEV_FLAGS_KEY } from '../../../util/featureFlags.js';
import { DB } from '../../../db.js';
import { reshapeWithinActiveDays } from '../scheduleAdapter/injuredCapOwnDays.js';
import { groupForExerciseBig11 } from '../../muscleRecovery.js';
import { ISRAETEL_BASELINES, BIG11_RO_TO_EN_MAP } from '../../periodization/constants.js';

const HIS_WEEK = [true, true, false, true, true, false, false]; // Mon/Tue/Thu/Fri
const on = (w) => w.flatMap((a, i) => (a ? [i] : []));

describe('reshapeWithinActiveDays', () => {
  it('keeps 3 of his 4 calendar days, never his rest days', () => {
    expect(on(reshapeWithinActiveDays(HIS_WEEK, 3))).toEqual([0, 1, 4]); // Mon/Tue/Fri
  });
  it('a full 7-day calendar spreads with no back-to-back day inside the week', () => {
    expect(on(reshapeWithinActiveDays(Array(7).fill(true), 4))).toEqual([0, 2, 4, 6]);
    expect(on(reshapeWithinActiveDays(Array(7).fill(true), 3))).toEqual([0, 2, 5]);
  });
  it('a week within the cap is returned unchanged', () => {
    const w = [true, false, true, false, true, false, false];
    expect(reshapeWithinActiveDays(w, 3)).toBe(w);
  });
  it('Mon-Sat calendar capped to 3 → Mon/Wed/Sat (>= 48 h apart)', () => {
    expect(on(reshapeWithinActiveDays([true, true, true, true, true, true, false], 3))).toEqual([0, 2, 5]);
  });
});

const BAD = /deadlift|good.?morning|back extension|hyperext|reverse hyper|glute.?ham|nordic|barbell.*squat|back squat|front squat|goblet|bent.?over|pendlay|t-bar|hip thrust|rack pull|swing|clean|pull.?through|superman|hip hinge|smith.*squat|lunge|split squat/i;
const MON = new Date(2026, 11, 21, 8, 0);

async function lumbarWeek(flagOn) {
  const days = [];
  const sets = {};
  // His calendar rest days are emptied upstream of compose; only his own days count here.
  for (const off of on(HIS_WEEK)) {
    resetWorld();
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_injured_cap_own_days_v1: flagOn }));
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
    days.push({ off, exercises: plan.exercises });
    for (const e of plan.exercises) {
      for (const g of groupForExerciseBig11(e.engineName)) {
        const en = BIG11_RO_TO_EN_MAP[g] ?? g;
        sets[en] = (sets[en] ?? 0) + (e.sets || 0);
      }
    }
  }
  return { days, sets };
}

describe('dp_injured_cap_own_days_v1 — lumbar week through the compose path', () => {
  beforeEach(() => localStorage.clear());

  it('OFF — the fixed Mon/Thu/Sun cap leaves him 2 sessions (the bug)', async () => {
    const { days } = await lumbarWeek(false);
    expect(days.map((d) => d.off)).toEqual([0, 3]);
  }, 120000);

  it('ON — 3 sessions on his own days, big groups at MEV, no hinge/axial lift', async () => {
    const { days, sets } = await lumbarWeek(true);
    expect(days.map((d) => d.off)).toEqual([0, 1, 4]);
    for (const d of days) for (const e of d.exercises) expect(BAD.test(e.engineName)).toBe(false);
    for (const g of ['chest', 'back', 'quads', 'hamstrings', 'glutes', 'shoulders', 'biceps', 'calves']) {
      expect(sets[g] ?? 0, g).toBeGreaterThanOrEqual(ISRAETEL_BASELINES[g].MEV);
    }
  }, 120000);
});
