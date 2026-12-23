// dp_light_secondary_v1 (founder 2026-12-23) — Tuesday's push through the real plan path, after
// a Monday pull day with two Machine Pullover sets.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useScheduleStore } from '../../stores/scheduleStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { setMissingEquipmentExercises } from '../../../engine/schedule/scheduleAdapter/equipmentMemoryStorage.js';

const MONDAY = new Date('2026-12-28T08:00:00').getTime();
const TUESDAY = MONDAY + 24 * 3600000;
const session = (ts: number, lifts: Array<[string, number]>) => ({
  title: 'W', meta: '', ts: ts + 3600000,
  exercises: lifts.map(([engineName, n], i) => ({
    exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 1, peakOneRM: 1,
    sets: Array.from({ length: n }, (_, k) => ({ kg: 40, reps: 10, rating: 'potrivit', timestamp: ts + (i * 10 + k * 3) * 60000 })),
  })),
});
const DAY = 86400000;
const pull = (ts: number) => session(ts, [['Lat Pulldown', 3], ['Chest-Supported Row', 2], ['Machine Pullover', 2], ['Incline DB Curl', 3]]);
const press = (ts: number) => session(ts, [['Flat Chest Press Machine', 3], ['Incline Barbell Bench', 2], ['Pec Deck / Cable Fly', 2]]);
// Pull Monday and Thursday, push Tuesday and Friday, for four weeks up to this Monday.
const HISTORY = [...[4, 3, 2, 1].flatMap((w) => [pull(MONDAY - w * 7 * DAY), press(TUESDAY - w * 7 * DAY), pull(MONDAY - (w * 7 - 3) * DAY), press(MONDAY - (w * 7 - 4) * DAY)]), pull(MONDAY)];

async function push(on: boolean, setup: () => void = () => {}) {
  localStorage.clear();
  invalidatePlanCache();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_light_secondary_v1: on }));
  useWorkoutStore.setState({ history: {}, sessionsHistory: HISTORY, lastSession: null, sessionTimeBudgetMin: null } as never);
  useOnboardingStore.setState({
    data: { age: 36, sex: 'm', goal: 'masa', frequency: '5', experience: 'avansat', weight: 100, height: 185, trainingType: 'gym', focusPreset: 'upper', focusPresetPickedAt: null } as never,
    completed: true, completedAt: MONDAY - 30 * 86400000,
  });
  useScheduleStore.setState({ days: ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'] });
  setup();
  const plan = await composePlannedWorkoutToday(new Date(TUESDAY));
  return plan!.exercises.map((e) => ({ name: e.engineName!, sets: e.sets }));
}
const chest = (rows: Array<{ name: string; sets: number }>) => rows
  .filter((e) => getExerciseMetadata(e.name)?.muscle_target_primary === 'piept').reduce((n, e) => n + e.sets, 0);

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(TUESDAY); });
afterEach(() => vi.useRealTimers());

describe('light secondary work — the plan', () => {
  it('the presses keep their sets the day after two pullover sets', async () => {
    const off = await push(false);
    const on = await push(true);
    expect(chest(on)).toBeGreaterThan(chest(off));
    expect(on.map((e) => e.name)).toEqual(off.map((e) => e.name));
  });

  it('a pain report and an excluded lift leave the plan with the same lifts, rule on or off', async () => {
    const names = (rows: Array<{ name: string }>) => rows.map((e) => e.name);
    const free = names(await push(true));
    const hurt = () => { localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region: 'umar-drept', intensity: 2, ts: MONDAY }])); };
    const press = free.find((n) => getExerciseMetadata(n)?.muscle_target_primary === 'piept')!;
    const skip = () => setMissingEquipmentExercises([press]);
    for (const setup of [hurt, skip]) {
      const on = names(await push(true, setup));
      expect(on).not.toEqual(free);
      expect(on).toEqual(names(await push(false, setup)));
    }
    expect(names(await push(true, skip))).not.toContain(press);
  });
});
