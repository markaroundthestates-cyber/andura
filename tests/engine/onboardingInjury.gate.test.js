// ══ ONBOARDING INJURY GATE (§D189 #1) ═════════════════════════════════════════
// Probe firstweek1221: a new user with a disc problem could say nothing before the first
// session and got Romanian Deadlift @100 on day 2. The onboarding wizard now has an injury
// step; a declared region is written on finalize as a pain-cdl report (the PainButton
// channel), so the existing exclusions apply from session 1.
//
// PRODUCTION-SHAPED: a fresh account through onboardingStore.setField + finalize + the
// real getTodayWorkout path with the registry-default flags.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { getTodayWorkout } from '../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../src/react/lib/planCache';
import { useOnboardingStore } from '../../src/react/stores/onboardingStore';
import { useScheduleStore } from '../../src/react/stores/scheduleStore';

const SPINE_LOADED = /deadlift|good.?morning|squat|hip thrust|glute.?ham|hyperext|reverse hyper/i;

async function firstWeek(data) {
  localStorage.clear();
  window._suppressFirebaseSync = true;
  useOnboardingStore.getState().reset();
  for (const [k, v] of Object.entries(data)) useOnboardingStore.getState().setField(k, v);
  vi.setSystemTime(new Date(2026, 11, 21, 8, 0)); // Monday
  useOnboardingStore.getState().finalize();
  await new Promise((r) => setTimeout(r, 50));
  useScheduleStore.getState().resetWeekly?.();
  const names = [];
  for (let d = 21; d <= 27; d++) {
    vi.setSystemTime(new Date(2026, 11, d, 8, 0));
    invalidatePlanCache();
    const w = await getTodayWorkout({});
    if (w) names.push(...(w.exercises || []).map((e) => e.engineName));
  }
  return names;
}

const M4 = { age: 35, sex: 'm', trainingType: 'gym', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 85, height: 180 };

describe('onboarding injury declaration (§D189 #1)', () => {
  afterEach(() => vi.useRealTimers());

  it('lower back declared at onboarding → no axial hinge / squat in the first week', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const control = await firstWeek({ ...M4, injury: 'none' });
    // The defect without a declaration: Romanian Deadlift on the first lower day.
    expect(control.filter((n) => SPINE_LOADED.test(n)).length).toBeGreaterThan(0);
    const declared = await firstWeek({ ...M4, injury: 'lombar' });
    expect(declared.length).toBeGreaterThan(0);
    expect(declared.filter((n) => SPINE_LOADED.test(n))).toEqual([]);
  }, 120_000);

  it('knee declared at onboarding → no squat / lunge / leg extension in the first week', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const KNEE_LOADED = /squat|lunge|leg extension/i;
    const control = await firstWeek({ ...M4, injury: 'none' });
    expect(control.filter((n) => KNEE_LOADED.test(n)).length).toBeGreaterThan(0);
    const declared = await firstWeek({ ...M4, injury: 'genunchi' });
    expect(declared.length).toBeGreaterThan(0);
    expect(declared.filter((n) => KNEE_LOADED.test(n))).toEqual([]);
  }, 120_000);
});
