// dp_glute_squat_credit_v1 (founder 2026-12-22) — the leg day's squats and hinges count half
// toward the glute minimum, so the direct glute lifts stop short of the full six sets.
// Quads, hamstrings and every other group keep their sets. Real plan path.

import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';

const MONDAY = new Date('2026-11-02T10:00:00');
const day = (offset: number) => new Date(MONDAY.getTime() + offset * 86400000);

async function plan(on: boolean, now: Date, focusPreset: string) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_glute_squat_credit_v1: on }));
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null, sessionTimeBudgetMin: null });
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

  it('the leg day drops the glute set its squats already cover, nothing else', async () => {
    const off = await plan(false, day(0), 'balanced');
    const on = await plan(true, day(0), 'balanced');
    expect(setsOf(on, 'fese')).toBeLessThan(setsOf(off, 'fese'));
    expect(setsOf(on, 'fese')).toBeGreaterThanOrEqual(2); // Friday's legs bring the rest
    const others = (rows: { name: string; sets: number }[]) => rows.filter((e) => getExerciseMetadata(e.name)?.muscle_target_primary !== 'fese');
    expect(others(on)).toEqual(others(off));
  });

  it('an upper day, or a glute focus → identical', async () => {
    const upper = await plan(true, day(1), 'balanced');
    expect(setsOf(upper, 'picioare-quads')).toBe(0);
    expect(upper).toEqual(await plan(false, day(1), 'balanced'));
    expect(await plan(true, day(0), 'lower')).toEqual(await plan(false, day(0), 'lower'));
  });
});
