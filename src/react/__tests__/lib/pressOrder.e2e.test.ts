// dp_own_press_order_v1 (audit 2026-12-23) - the flat press done before the incline one the plan has
// first: the flat one stayed at 75 kg for five weeks for someone lifting 80, or sank from 75 to 70.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flatDoneFirst } from '../../../engine/dp/pressOrder.js';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { DB } from '../../../db.js';
import { getTodayWorkout } from '../../lib/engineWrappers';
import type { PlannedExercise } from '../../lib/engineWrappers';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useScheduleStore } from '../../stores/scheduleStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const FLAT = 'Flat Chest Press Machine';
const DAYS = ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'];
const isChestPress = (e: PlannedExercise): boolean => /press|bench/i.test(e.engineName!)
  && (getExerciseMetadata(e.engineName!) as { muscle_target_primary?: string }).muscle_target_primary === 'piept';

function finish(list: PlannedExercise[], as: (e: PlannedExercise) => { kg: number; reps: number }): void {
  const start = Date.now();
  let at = start;
  useWorkoutStore.setState({ sessionStart: start } as never);
  useWorkoutStore.getState().finishSession({
    title: 'W', meta: '', ts: start, rating: 'normala',
    exercises: list.map((e) => ({
      exerciseId: e.id, exerciseName: e.name, engineName: e.engineName, totalVolume: 1, peakOneRM: 1,
      sets: Array.from({ length: e.sets }, () => { at += (e.restSec + 40) * 1000; return { ...as(e), rating: 'potrivit', timestamp: at, recKg: e.targetKg }; }),
    })),
  } as never);
}

/** Five days, upper focus. What the plan asks on the flat press, and the plans of the days with both presses. */
async function weeks(n: number, { flatFirst, flat, off = false }: { flatFirst: (i: number) => boolean; flat?: { kg: number; reps: number }; off?: boolean }) {
  localStorage.clear();
  invalidatePlanCache();
  if (off) localStorage.setItem('_devFlags', JSON.stringify({ dp_own_press_order_v1: false }));
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null, sessionStart: null, sessionTimeBudgetMin: null, sessionTimeBudgetAt: null } as never);
  useOnboardingStore.setState({
    data: { age: 36, sex: 'm', goal: 'masa', experience: 'intermediar', weight: 85, height: 180, trainingType: 'gym', focusPreset: 'upper', focusPresetPickedAt: null } as never,
    completed: true, completedAt: new Date(2026, 6, 1).getTime(),
  });
  useScheduleStore.setState({ days: DAYS } as never);
  const asked: Array<{ kg: number; reps: number }> = [];
  const plans: string[][] = [];
  for (let d = 0; d < n * 7; d++) {
    vi.setSystemTime(new Date(2026, 8, 7 + d, 8));
    if (DAYS[d % 7] !== 'training') continue;
    let list = (await getTodayWorkout())!.exercises.slice();
    const [a, b] = list.filter(isChestPress);
    if (a && b) {
      const press = [a, b].find((e) => e.engineName === FLAT)!;
      plans.push([a.engineName!, b.engineName!]);
      asked.push({ kg: press.targetKg, reps: press.targetReps });
      if (flatFirst(asked.length - 1)) list = list.map((e) => (e === a ? b : e === b ? a : e));
    }
    finish(list, (e) => (flat && e.engineName === FLAT ? flat : { kg: e.targetKg, reps: e.targetReps }));
  }
  return { asked, plans };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('the flat press done first, the plan has it second', () => {
  it('80 x 9 every time: from the third such day it is asked at what he lifts', async () => {
    const flat = { kg: 80, reps: 9 };
    const { asked, plans } = await weeks(4, { flatFirst: () => true, flat });
    const was = await weeks(4, { flatFirst: () => true, flat, off: true });
    expect(was.asked.slice(2, 8).every((a) => a.kg < 80)).toBe(true);
    expect(asked.slice(2).every((a) => a.kg >= 80)).toBe(true);
    // The plan itself keeps the incline first.
    expect(plans.every(([first]) => /incline/i.test(first!))).toBe(true);
  }, 120000);

  it('lifting just what is asked, it climbs instead of standing still', async () => {
    const { asked } = await weeks(3, { flatFirst: () => true });
    const was = await weeks(3, { flatFirst: () => true, off: true });
    expect(was.asked.at(-1)!.kg).toBeLessThanOrEqual(was.asked[0]!.kg);
    expect(asked.at(-1)!.kg).toBeGreaterThan(asked[0]!.kg);
  }, 120000);

  it('who follows the plan, or finds a busy bench once, gets the same plans as before', async () => {
    for (const flatFirst of [() => false, (i: number) => i === 2]) {
      const { asked } = await weeks(2, { flatFirst });
      expect(asked).toEqual((await weeks(2, { flatFirst, off: true })).asked);
    }
  }, 120000);
});

describe('the mark on the saved sets', () => {
  const row = (ex: string, ts: number) => ({ ex, ts });
  it('only on the flat press, only with both presses and the flat one first', () => {
    const inc = 'Incline DB Press';
    expect([...flatDoneFirst([row(FLAT, 1), row(FLAT, 2), row(inc, 3)])]).toEqual([FLAT]);
    for (const rows of [[row(inc, 1), row(FLAT, 2)], [row(FLAT, 1)], [row('Pec Deck / Cable Fly', 1), row(inc, 2)], []]) {
      expect(flatDoneFirst(rows).size).toBe(0);
    }
  });

  it('not for a strength goal, whose plan keeps its own order', () => {
    const list = [FLAT, 'Incline DB Press'].map((n) => ({ id: n, name: n, engineName: n, sets: 2, restSec: 120, targetKg: 40, targetReps: 8 }));
    for (const [goal, marked] of [['masa', true], ['forta', false]] as const) {
      localStorage.clear();
      vi.setSystemTime(new Date(2026, 8, 7, 8));
      useWorkoutStore.setState({ sessionsHistory: [] } as never);
      useOnboardingStore.setState({ data: { goal } } as never);
      finish(list, () => ({ kg: 40, reps: 8 }));
      const rows = DB.get('logs') as Array<{ ex: string; ff?: boolean }>;
      expect(rows.filter((r) => r.ff).map((r) => r.ex)).toEqual(marked ? [FLAT, FLAT] : []);
    }
  });
});
