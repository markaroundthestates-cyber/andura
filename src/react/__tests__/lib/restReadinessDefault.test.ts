// dp_rest_readiness_light_v1 waits for the founder's decision (it can take a group under its
// weekly minimum): by default the most tired day keeps the plan it had in 0.29.
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { DB, tod, todDate } from '../../../db.js';

const MONDAY = new Date(2026, 9, 5, 12);
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(MONDAY); });
afterEach(() => { vi.useRealTimers(); localStorage.clear(); invalidatePlanCache(); });

/** Today's plan; `tired` = "Obosit" after a day of very little food (readiness score under 40). */
async function plan(tired: boolean, flags?: Record<string, boolean>) {
  localStorage.clear();
  invalidatePlanCache();
  if (flags) localStorage.setItem('_devFlags', JSON.stringify(flags));
  const start = MONDAY.getTime() - 7 * 864e5;
  useOnboardingStore.setState({
    data: { age: 30, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 85, height: 178, focusPreset: 'balanced' },
    completed: true, completedAt: start,
  } as never);
  useWorkoutStore.setState({ sessionsHistory: [{ ts: start, title: 'x', durationMin: 50, sets: 15, volumeKg: 5000, exercises: [] }], lastSession: null } as never);
  if (tired) {
    const y = todDate(new Date(MONDAY.getTime() - 864e5));
    DB.set('readiness', { [tod()]: 1 });
    DB.set('kcals', { [y]: 900 });
    DB.set('prots', { [y]: 40 });
  }
  const p = (await composePlannedWorkoutToday(new Date()))!;
  return p.exercises.map((e) => [e.engineName, e.sets, e.targetKg, e.targetReps]);
}

it('by default the most tired day gets the full plan, as in 0.29', async () => {
  const full = await plan(false);
  expect(full.length).toBeGreaterThan(3);
  expect(await plan(true)).toEqual(full);
  expect(await plan(true, { dp_rest_readiness_light_v1: false })).toEqual(full);
  expect(await plan(true, { dp_rest_readiness_light_v1: true })).not.toEqual(full);
});
