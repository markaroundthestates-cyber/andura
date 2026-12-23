// dp_picked_time_rotates_v1 (audit 2026-12-23) - a day cut to the minutes he picked: the loads follow the
// lifts that stay, and of two chest presses the incline one stays.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DB } from '../../../db.js';
import { DP } from '../../../engine/dp.js';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useScheduleStore } from '../../stores/scheduleStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const FLAT = 'Flat Chest Press Machine';
const INCLINE = 'Incline Barbell Bench';
const SHOULDER = 'Machine Shoulder Press';
const TUESDAY = new Date('2026-12-29T08:00:00').getTime();
const PUSH_DAYS = [4, 7, 11, 14, 18, 21, 25].map((ago) => TUESDAY - ago * 86400000);
/** Shoulders first, then the chest; not on the last push day, so their load comes from a fresh start. */
const LIFTS: Array<[string, number, number]> = [[SHOULDER, 60, 3], [FLAT, 80, 3], [INCLINE, 50, 3], ['Cable Triceps Kickback Rope', 27, 3]];

async function push(min: number | null, lifts: (day: number) => typeof LIFTS) {
  localStorage.clear();
  invalidatePlanCache();
  DB.set('logs', PUSH_DAYS.flatMap((ts, d) => lifts(d).flatMap(([ex, kg, n], i) => Array.from({ length: n }, (_, k) => ({
    ex, w: kg, kg, reps: '8', rpe: 7.5, set: k + 1, rk: kg, ts: ts + (i * 10 + k * 3) * 60000, session: ts, date: new Date(ts).toISOString().slice(0, 10),
  })))).sort((a, b) => b.ts - a.ts));
  useWorkoutStore.setState({
    history: {}, lastSession: null, sessionStart: null, sessionTimeBudgetMin: min, sessionTimeBudgetAt: min === null ? null : TUESDAY,
    sessionsHistory: PUSH_DAYS.map((ts, d) => ({
      title: 'W', meta: '', ts, exercises: lifts(d).map(([n, kg, sets]) => ({
        exerciseId: n, exerciseName: n, engineName: n, totalVolume: 1, peakOneRM: 1,
        sets: Array.from({ length: sets }, (_, k) => ({ kg, reps: 8, rating: 'potrivit', timestamp: ts + k * 180000 })),
      })),
    })).reverse(),
  } as never);
  useOnboardingStore.setState({
    data: { age: 36, sex: 'm', goal: 'masa', frequency: '5', experience: 'avansat', weight: 100, height: 185, trainingType: 'gym', focusPreset: 'upper', focusPresetPickedAt: null } as never,
    completed: true, completedAt: TUESDAY - 60 * 86400000,
  });
  useScheduleStore.setState({ days: ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'] });
  return (await composePlannedWorkoutToday(new Date(TUESDAY)))!.exercises;
}
const find = (p: Awaited<ReturnType<typeof push>>, n: string) => p.find((e) => e.engineName === n);

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(TUESDAY); });
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

it('30 minutes: the incline press stays, not the flat one', async () => {
  for (const lifts of [() => LIFTS, (d: number) => (d < 1 ? LIFTS.slice(1) : LIFTS)]) {
    const day = await push(30, lifts);
    expect(find(day, INCLINE)).toBeDefined();
    expect(find(day, FLAT)).toBeUndefined();
  }
});

it('30 minutes: every load is the one for what is really done before it', async () => {
  const lifts = (d: number): typeof LIFTS => (d < 1 ? LIFTS.slice(1) : LIFTS);
  const whole = await push(null, lifts);
  const day = await push(30, lifts);
  expect(day.length).toBeLessThan(whole.length);
  day.forEach((e, i) => {
    const before = day.slice(0, i).map((x) => ({ name: x.engineName!, sets: x.sets }));
    const rec = DP.getSmartRecommendation(e.engineName!, null, null, undefined, null, before, { sex: 'm' });
    expect([e.engineName, e.targetKg], e.engineName).toEqual([e.engineName, rec.kg]);
  });
});

it('all the minutes in the world: the same loads as with no limit', async () => {
  const loads = (p: typeof LIFTS extends never ? never : Awaited<ReturnType<typeof push>>) => p.map((e) => [e.engineName, e.sets, e.targetKg, e.targetReps]);
  expect(loads(await push(90, () => LIFTS))).toEqual(loads(await push(null, () => LIFTS)));
});
