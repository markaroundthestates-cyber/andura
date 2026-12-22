// ══ BEGINNER MACHINES FIRST GATE (§D189 #3, dp_beginner_machines_first_v1) ═══
// Probe firstweek1221: a fresh beginner (34F, slabire, 3 Full-body days) got barbell
// Romanian Deadlift + Barbell Back Squat on day 1, and a 4-day beginner got RDL and
// Glute-Ham Raise on the lower days. A beginner's leg slots now take the guided machine
// (Pendulum / Hack / Smith / Leg Press / Leg Curl / Glute Drive) — a SWAP in the same
// slot: the exercise count per day is unchanged, and non-beginners are untouched.
//
// PRODUCTION-SHAPED: a fresh account through onboardingStore.finalize + the real
// getTodayWorkout path, registry-default flags (only this flag toggled for the control).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { getTodayWorkout } from '../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../src/react/lib/planCache';
import { useOnboardingStore } from '../../src/react/stores/onboardingStore';
import { useScheduleStore } from '../../src/react/stores/scheduleStore';
import { getExerciseMetadata } from '../../src/engine/exerciseLibrary.js';
import { DEV_FLAGS_KEY } from '../../src/util/featureFlags.js';

const LEG_GROUPS = new Set(['picioare-quads', 'picioare-hamstrings', 'fese']);
const HARD_RE = /glute.?ham|nordic|hyperext|back\s*extension|reverse\s*hyper/i;

// The A/B runs on the old selection bands: with dp_lift_scores_v1 the control no longer picks
// the barbell lifts the flag swaps.
async function firstWeek(data, flagOn, scoresOn = false) {
  localStorage.clear();
  window._suppressFirebaseSync = true;
  localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({
    ...(scoresOn ? {} : { dp_lift_scores_v1: false }),
    ...(flagOn ? {} : { dp_beginner_machines_first_v1: false }),
  }));
  useOnboardingStore.getState().reset();
  for (const [k, v] of Object.entries(data)) useOnboardingStore.getState().setField(k, v);
  vi.setSystemTime(new Date(2026, 11, 21, 8, 0)); // Monday
  useOnboardingStore.getState().finalize();
  await new Promise((r) => setTimeout(r, 50));
  useScheduleStore.getState().resetWeekly?.();
  const days = [];
  for (let d = 21; d <= 27; d++) {
    vi.setSystemTime(new Date(2026, 11, d, 8, 0));
    invalidatePlanCache();
    const w = await getTodayWorkout({});
    if (!w) continue;
    days.push((w.exercises || []).map((e) => {
      const m = getExerciseMetadata(e.engineName) || {};
      return { name: e.engineName, eq: m.equipment_type, g: m.muscle_target_primary };
    }));
  }
  return days;
}

const hardLeg = (days) => days.flat()
  .filter((r) => LEG_GROUPS.has(r.g) && (r.eq === 'barbell' || HARD_RE.test(r.name)))
  .map((r) => r.name);

const BEGINNER_F3 = { age: 34, sex: 'f', trainingType: 'gym', goal: 'slabire', frequency: '3', experience: 'incepator', weight: 62, height: 165 };
const BEGINNER_M4 = { age: 25, sex: 'm', trainingType: 'gym', goal: 'masa', frequency: '4', experience: 'incepator', weight: 80, height: 180 };
const INTERMEDIATE_M4 = { ...BEGINNER_M4, age: 35, experience: 'intermediar', weight: 85 };

describe('beginner machines first (§D189 #3)', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem(DEV_FLAGS_KEY);
  });

  it('3-day Full-body beginner: no barbell RDL / Back Squat on the leg slots, same count per day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const off = await firstWeek(BEGINNER_F3, false);
    const on = await firstWeek(BEGINNER_F3, true);
    // The defect (flag OFF): barbell lifts on a beginner's leg slots.
    expect(hardLeg(off).length).toBeGreaterThan(0);
    expect(hardLeg(on)).toEqual([]);
    expect(on.map((d) => d.length)).toEqual(off.map((d) => d.length));
    expect(hardLeg(await firstWeek(BEGINNER_F3, true, true))).toEqual([]);
    // Every day still trains legs — the slot was swapped, not lost.
    for (const d of on) expect(d.some((r) => LEG_GROUPS.has(r.g))).toBe(true);
  }, 120_000);

  it('4-day Upper/Lower beginner: lower days take machines, not RDL / Glute-Ham Raise', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const off = await firstWeek(BEGINNER_M4, false);
    const on = await firstWeek(BEGINNER_M4, true);
    expect(hardLeg(off).length).toBeGreaterThan(0);
    expect(hardLeg(on)).toEqual([]);
    expect(on.map((d) => d.length)).toEqual(off.map((d) => d.length));
  }, 120_000);

  it('CONTROL: an intermediate week is identical with the flag on or off', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const off = await firstWeek(INTERMEDIATE_M4, false);
    const on = await firstWeek(INTERMEDIATE_M4, true);
    expect(on).toEqual(off);
  }, 120_000);
});
