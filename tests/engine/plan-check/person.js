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

/** A new account on Monday morning. @param {Record<string, any>} p @param {Record<string, boolean>} [flags] */
export async function seed(p, flags) {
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
  await settle();
}

/** The plan of weekday d (Monday = 0), at 18:00 that day. */
export async function composeOn(d) {
  vi.setSystemTime(at(d));
  invalidatePlanCache();
  return getTodayWorkout({});
}

/** Finish the day as planned, so the next days read real logs. */
export function finish(plan) {
  const start = Date.now();
  let ts = start;
  const exercises = plan.exercises.map((e) => ({
    exerciseId: e.id, exerciseName: e.name, engineName: e.engineName, totalVolume: 0, peakOneRM: 0,
    sets: Array.from({ length: e.sets }, () => ({ kg: e.targetKg, reps: e.targetReps, rating: 'potrivit', timestamp: (ts += 150000) })),
  }));
  useWorkoutStore.setState({ sessionStart: start, phase: 'logging' });
  vi.setSystemTime(ts + 60000);
  useWorkoutStore.getState().finishSession({ title: plan.sessionType, meta: '', ts: ts + 60000, sessionStart: start, exercises });
}

/** @param {Record<string, any>} p time: minutes of every day, or per weekday @param {Record<string, boolean>} [flags] @param {{log?: boolean}} [o] */
export async function firstWeek(p, flags, { log = false } = {}) {
  await seed(p, flags);
  const week = [];
  for (const d of DAYS[p.days]) {
    vi.setSystemTime(at(d));
    useWorkoutStore.getState().setSessionTimeBudgetMin((typeof p.time === 'object' ? p.time?.[d] : p.time) ?? null);
    const plan = await composeOn(d);
    if (!plan) continue;
    week.push(plan);
    if (log) { finish(plan); await settle(); }
  }
  return week;
}

export const groupOf = (e) => getExerciseMetadata(e.engineName).muscle_target_primary;
/** Direct sets of the week per muscle group. */
export const weekSets = (week) => week.flatMap((w) => w.exercises)
  .reduce((s, e) => ({ ...s, [groupOf(e)]: (s[groupOf(e)] ?? 0) + e.sets }), {});
