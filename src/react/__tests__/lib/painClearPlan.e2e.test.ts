// dp_pain_clear_full_v1 through the real plan path: the first plan read after "Nu ma mai doare"
// is composed again (no cached copy) and has the lifts back; a refusal, a missing machine and
// the lower-back limit stay.
import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { planFingerprint } from '../../lib/planCache';
import { swapExclusions } from '../../lib/exclusions';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { movementKey } from '../../../engine/sessionBuilder.js';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { isExcludedMovement } from '../../../engine/movementExclusion.js';
import { pinPain, clearPainPin } from '../../../engine/dp/painMemory.js';
import { DB } from '../../../db.js';

const SQUAT = 'Barbell Back Squat (High Bar)';
const AXIAL = /deadlift|good morning|squat|hip thrust|glute drive/i;
const DAYS = [21, 22, 23, 24, 25, 26, 27];

function user(refused: string[]): void {
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null } as never);
  useOnboardingStore.setState({
    data: {
      age: 34, sex: 'm', goal: 'masa', frequency: '4', experience: 'avansat', weight: 84, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null, refusedPatterns: refused,
    } as never,
    completed: true,
    completedAt: Date.now(),
  });
}
/** Pain told on the squat, in the knee then in the lower back. */
function hurt(): void {
  const t = Date.now();
  DB.set('pain-cdl', [
    { type: 'pain', region: 'lombar', intensity: 2, ts: t - 2000, ex: SQUAT },
    { type: 'pain', region: 'genunchi-drept', intensity: 2, ts: t - 5000, ex: SQUAT },
  ]);
  pinPain(SQUAT, { region: 'lombar', intensity: 2, nowMs: t - 2000 });
}
async function week(): Promise<string[]> {
  const out: string[] = [];
  const start = new Date();
  for (const i of DAYS.keys()) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1 + i, 18);
    const plan = await composePlannedWorkoutToday(d);
    for (const e of plan?.exercises ?? []) out.push(String(e.engineName ?? e.name));
  }
  return out;
}
const banned = (n: string): boolean =>
  isExcludedMovement(n, movementKey(n, getExerciseMetadata(n)).split('::')[1] ?? '', swapExclusions()!);

describe('the plan after "Nu ma mai doare"', () => {
  beforeEach(() => localStorage.clear());

  it('has the excluded lifts back on the next read', async () => {
    user([]);
    const before = await week();
    hurt();
    const painful = await week();
    expect(painful.some((n) => AXIAL.test(n))).toBe(false);
    const fp = planFingerprint();
    clearPainPin(SQUAT);
    expect(planFingerprint()).not.toBe(fp);
    expect(swapExclusions()).toBeNull();
    const after = await week();
    expect(after.some((n) => AXIAL.test(n))).toBe(true);
    expect(after).toEqual(before);
  }, 120_000);

  it('keeps the lower-back limit and the exercises he cannot do', async () => {
    user(['lumbar']);
    localStorage.setItem('wv2-equipment-missing-exercises', JSON.stringify(['Leg Press']));
    hurt();
    clearPainPin(SQUAT);
    for (const n of [SQUAT, 'Romanian Deadlift', 'Conventional Deadlift', 'Barbell Good Morning']) expect(banned(n)).toBe(true);
    const plan = await week();
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.filter((n) => /deadlift|good morning|squat|lunge/i.test(n))).toEqual([]);
    expect(plan).not.toContain('Leg Press');
  }, 120_000);
});
