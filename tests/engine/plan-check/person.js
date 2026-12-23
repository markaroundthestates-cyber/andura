// Synthetic people for the plan check: seeded through onboarding, weeks composed through the
// app's own call (getTodayWorkout), with the shipped flags. No real user data.
import { vi } from 'vitest';
import { getTodayWorkout } from '../../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../../src/react/lib/planCache';
import { resetInMemoryStores } from '../../../src/react/lib/resetStores';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { useScheduleStore, weekStartIso } from '../../../src/react/stores/scheduleStore';
import { getExerciseMetadata } from '../../../src/engine/exerciseLibrary.js';

const DAYS = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };
const at = (d, h = 18) => new Date(2026, 8, 7 + d, h).getTime(); // Monday 7 Sep 2026
const settle = () => new Promise((r) => setTimeout(r, 50)); // the calendar mirror lands a tick later

/** @param {Record<string, any>} p @param {Record<string, boolean>} [flags] */
export async function firstWeek(p, flags) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(0, 8));
  window._suppressFirebaseSync = true;
  resetInMemoryStores();
  localStorage.clear();
  if (flags) localStorage.setItem('_devFlags', JSON.stringify(flags));
  const man = p.sex === 'm';
  const data = { trainingType: 'gym', goal: 'masa', experience: 'intermediar', age: 30,
    weight: man ? 82 : 64, height: man ? 179 : 165, ...p.data, frequency: String(p.days) };
  for (const [k, v] of Object.entries({ ...data, sex: p.sex })) useOnboardingStore.getState().setField(k, v);
  useOnboardingStore.getState().finalize();
  await settle();
  const days = Array.from({ length: 7 }, (_, i) => (DAYS[p.days].includes(i) ? 'training' : 'rest'));
  useScheduleStore.setState({ weekStartISO: weekStartIso(), days });
  useWorkoutStore.setState({ sessionTimeBudgetMin: p.time ?? null });
  await settle();
  const week = [];
  for (const d of DAYS[p.days]) {
    vi.setSystemTime(at(d));
    invalidatePlanCache();
    const plan = await getTodayWorkout({});
    if (plan) week.push(plan);
  }
  return week;
}

export const groupOf = (e) => getExerciseMetadata(e.engineName).muscle_target_primary;
/** Direct sets of the week per muscle group. */
export const weekSets = (week) => week.flatMap((w) => w.exercises)
  .reduce((s, e) => ({ ...s, [groupOf(e)]: (s[groupOf(e)] ?? 0) + e.sets }), {});
