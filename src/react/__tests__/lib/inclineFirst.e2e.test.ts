// dp_incline_first_v1 (founder 2026-12-23) - on a day with a flat and an incline press the incline
// comes first: the same lifts and sets, the loads priced for the new order.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../../../db.js';
import { DP } from '../../../engine/dp.js';
import { inclineFirst } from '../../../engine/schedule/bigMuscleIsoOrder.js';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useScheduleStore } from '../../stores/scheduleStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const FLAT = 'Flat Chest Press Machine';
const INCLINE = 'Incline Barbell Bench';
const TUESDAY = new Date('2026-12-29T08:00:00').getTime();
const DAY = 86400000;
const LIFTS: Array<[string, number, number]> = [[FLAT, 80, 3], [INCLINE, 50, 3], ['Pec Deck / Cable Fly', 50, 2], ['Machine Shoulder Press', 60, 3], ['Cable Triceps Kickback Rope', 27, 3]];
const PUSH_DAYS = [4, 7, 11, 14, 18, 21, 25].map((ago) => TUESDAY - ago * DAY);
const rows = PUSH_DAYS.flatMap((ts) => LIFTS.flatMap(([ex, kg, n], i) => Array.from({ length: n }, (_, k) => ({
  ex, w: kg, kg, reps: '8', rpe: 7.5, set: k + 1, ts: ts + (i * 10 + k * 3) * 60000, session: ts, date: new Date(ts).toISOString().slice(0, 10),
})))).sort((a, b) => b.ts - a.ts);
const sessionsHistory = PUSH_DAYS.slice().reverse().map((ts) => ({
  title: 'W', meta: '', ts, exercises: LIFTS.map(([n, kg, sets]) => ({
    exerciseId: n, exerciseName: n, engineName: n, totalVolume: 1, peakOneRM: 1,
    sets: Array.from({ length: sets }, (_, k) => ({ kg, reps: 8, rating: 'potrivit', timestamp: ts + k * 180000 })),
  })),
}));

async function push(on: boolean, goal = 'masa') {
  localStorage.clear();
  invalidatePlanCache();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_incline_first_v1: on }));
  DB.set('logs', rows);
  useWorkoutStore.setState({ history: {}, sessionsHistory, lastSession: null, sessionTimeBudgetMin: null } as never);
  useOnboardingStore.setState({
    data: { age: 36, sex: 'm', goal, frequency: '5', experience: 'avansat', weight: 100, height: 185, trainingType: 'gym', focusPreset: 'upper', focusPresetPickedAt: null } as never,
    completed: true, completedAt: TUESDAY - 60 * DAY,
  });
  useScheduleStore.setState({ days: ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'] });
  return (await composePlannedWorkoutToday(new Date(TUESDAY)))!.exercises;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(TUESDAY); });
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('the incline press before the flat one', () => {
  const order = (...names: string[]) => inclineFirst(names, (n) => n);

  it('they trade places; everything else stays', () => {
    expect(order(FLAT, INCLINE, 'Pec Deck / Cable Fly', 'Machine Shoulder Press')).toEqual([INCLINE, FLAT, 'Pec Deck / Cable Fly', 'Machine Shoulder Press']);
    expect(order('Lat Pulldown', FLAT, 'Cable Row', 'Incline DB Press')).toEqual(['Lat Pulldown', 'Incline DB Press', 'Cable Row', FLAT]);
  });

  it('nothing to trade: the same list', () => {
    for (const list of [[INCLINE, FLAT], [FLAT, 'Pec Deck / Cable Fly'], ['Incline DB Curl', FLAT], [FLAT, 'Incline Push-up'], ['Smith Decline Bench', INCLINE]]) {
      expect(inclineFirst(list, (n) => n)).toBe(list);
    }
  });

  it('the composed push day: the same lifts and sets, incline first, the flat press not heavier', async () => {
    const off = await push(false);
    const on = await push(true);
    const at = (p: typeof on, n: string) => p.findIndex((e) => e.engineName === n);
    expect(at(off, FLAT)).toBeGreaterThanOrEqual(0);
    expect(at(off, INCLINE)).toBeGreaterThan(at(off, FLAT));
    expect(at(on, FLAT)).toBeGreaterThan(at(on, INCLINE));
    const lifts = (p: typeof on) => p.map((e) => `${e.engineName} ${e.sets}`).sort();
    expect(lifts(on)).toEqual(lifts(off));
    expect(on[at(on, FLAT)]!.targetKg).toBeLessThan(off[at(off, FLAT)]!.targetKg);
    expect(on[at(on, INCLINE)]!.targetKg).toBeLessThanOrEqual(52.5);
  });

  it('a strength goal keeps its order', async () => {
    const names = async (on: boolean) => (await push(on, 'forta')).map((e) => e.engineName);
    const off = await names(false);
    expect(off.indexOf(INCLINE)).toBeGreaterThan(off.indexOf(FLAT));
    expect(off.indexOf(FLAT)).toBeGreaterThanOrEqual(0);
    expect(await names(true)).toEqual(off);
  });
});

describe('the incline, now fresh', () => {
  // 28 kg proven two weeks ago; since then 22 kg, always after the flat press.
  const later = [
    ...[3, 7].flatMap((ago) => [[FLAT, 70, 0], ['Incline DB Press', 22, 10]].flatMap(([ex, kg, at]) => [0, 1, 2].map((k) => ({
      ex, w: kg, kg, reps: '9', rpe: 7.5, set: k + 1, ts: TUESDAY - ago * DAY + (Number(at) + k * 3) * 60000, session: TUESDAY - ago * DAY, date: `d${ago}`,
    })))),
    ...[14, 17].flatMap((ago) => [0, 1, 2].map((k) => ({
      ex: 'Incline DB Press', w: 28, kg: 28, reps: '9', rpe: 7.5, set: k + 1, ts: TUESDAY - ago * DAY + k * 180000, session: TUESDAY - ago * DAY, date: `d${ago}`,
    }))),
  ].sort((a, b) => b.ts - a.ts);
  const kg = (on: boolean) => {
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_incline_first_v1: on }));
    DB.set('logs', later);
    return DP.getSmartRecommendation('Incline DB Press', 80, null, TUESDAY, 'normala', [], { sex: 'm' }).kg;
  };

  it('asks at most one step above what he did lately', () => {
    expect(kg(false)).toBeGreaterThan(25);
    expect(kg(true)).toBeGreaterThan(22);
    expect(kg(true)).toBeLessThanOrEqual(25);
  });
});
