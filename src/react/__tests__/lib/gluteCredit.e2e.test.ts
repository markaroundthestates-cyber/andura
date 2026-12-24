// dp_glute_squat_credit_v1 (founder 2026-12-22) — the leg day's squats and hinges count half
// toward the glute minimum, so the direct glute lifts stop short of the full six sets.
// Quads and hamstrings keep their sets. 50 minutes picked: the credit shows when time is
// short (with no limit nothing has to give). Real plan path, on the lifts it was measured
// with (dp_lift_scores_v1 picks others) and with the older trim: dp_picked_time_rotates_v1 shares
// a short day out by turns, and the credit has nothing to give there. dp_session_back_load_v1 off too: there a
// spare lift may leave a full day for a group that is short, so the arm without the credit loses its leg curl.

import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';

const MONDAY = new Date('2026-11-02T10:00:00');
const day = (offset: number) => new Date(MONDAY.getTime() + offset * 86400000);

async function plan(on: boolean, now: Date, focusPreset: string) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_glute_squat_credit_v1: on, dp_lift_scores_v1: false, dp_picked_time_rotates_v1: false, dp_session_back_load_v1: false }));
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null, sessionTimeBudgetMin: 50 });
  useOnboardingStore.setState({
    data: { age: 30, sex: 'm', goal: 'masa', frequency: '5', experience: 'avansat', weight: 85, height: 180,
      trainingType: 'gym', focusPreset, focusPresetPickedAt: null } as never,
    completed: true, completedAt: MONDAY.getTime(),
  });
  return (await composePlannedWorkoutToday(now))!.exercises.map((e) => ({ name: e.engineName!, sets: e.sets }));
}
const setsOf = (rows: { name: string; sets: number }[], group: string) => rows
  .filter((e) => getExerciseMetadata(e.name)?.muscle_target_primary === group).reduce((a, e) => a + e.sets, 0);

describe('dp_glute_squat_credit_v1 — the plan', () => {
  beforeEach(() => localStorage.clear());

  it('the glute set the squats already cover goes to the calves, quads and hams stay', async () => {
    const off = await plan(false, day(0), 'balanced');
    const on = await plan(true, day(0), 'balanced');
    expect(setsOf(on, 'fese')).toBeLessThan(setsOf(off, 'fese'));
    expect(setsOf(on, 'fese')).toBeGreaterThanOrEqual(2); // Friday's legs bring the rest
    for (const g of ['picioare-quads', 'picioare-hamstrings']) expect(setsOf(on, g), g).toBe(setsOf(off, g));
    expect(setsOf(on, 'gambe')).toBeGreaterThan(setsOf(off, 'gambe'));
    expect(on.map((e) => e.name)).toEqual(off.map((e) => e.name));
  });

  it('an upper day, or a glute focus → identical', async () => {
    const upper = await plan(true, day(1), 'balanced');
    expect(setsOf(upper, 'picioare-quads')).toBe(0);
    expect(upper).toEqual(await plan(false, day(1), 'balanced'));
    expect(await plan(true, day(0), 'lower')).toEqual(await plan(false, day(0), 'lower'));
  });
});
