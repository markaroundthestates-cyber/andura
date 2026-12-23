// One plan composes every day of the week, and the whole log was parsed again for each of them
// (twice a day composed; slow on a phone with a long log). It is parsed once per stored value.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../../../db.js';
import { getTodayWorkout } from '../../lib/engineWrappers';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { defaultWeekForFrequency, useScheduleStore } from '../../stores/scheduleStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const NOW = new Date('2026-10-05T09:00:00').getTime(); // Monday
const DAY = 86400_000;
const LIFTS: Array<[string, number]> = [['Incline DB Press', 26], ['Flat DB Press', 30], ['Lat Pulldown', 60], ['Leg Press', 140], ['Cable Row', 55]];
const sessions = Array.from({ length: 30 }, (_, i) => NOW - (i * 3 + 2) * DAY);
const log = sessions.flatMap((ts) => LIFTS.flatMap(([ex, w], k) => [0, 1, 2].map((s) => (
  { ex, w, kg: w, reps: '9', set: s + 1, sets: 1, rpe: 7.5, ts: ts + (k * 10 + s * 3) * 60_000, session: ts, date: new Date(ts).toDateString() }))));

const plan = async () => {
  invalidatePlanCache();
  return getTodayWorkout();
};
/** The plan, and how many times the whole log was parsed for it. */
async function counted() {
  const parse = JSON.parse;
  const stored = localStorage.getItem('logs');
  let parses = 0;
  JSON.parse = (text: string, reviver?: Parameters<typeof JSON.parse>[1]) => {
    if (text === stored) parses++;
    return parse(text, reviver);
  };
  try { return { plan: await plan(), parses }; } finally { JSON.parse = parse; }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  useOnboardingStore.setState({
    data: { age: 38, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 82, height: 178, trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null, absMode: 'off' } as never,
    completed: true,
  });
  useScheduleStore.setState({ days: defaultWeekForFrequency('4') });
  useWorkoutStore.setState({
    sessionTimeBudgetMin: null,
    sessionsHistory: sessions.map((ts) => ({ title: 'W', meta: '', ts, exercises: LIFTS.map(([engineName, kg]) => ({ exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 1, peakOneRM: 1, sets: [0, 1, 2].map((s) => ({ kg, reps: 9, rating: 'potrivit', timestamp: ts + s * 180_000 })) })) })),
  } as never);
  DB.set('logs', log);
});
afterEach(() => vi.useRealTimers());

describe('the log during a plan', () => {
  it('is not parsed again while it has not changed', async () => {
    const first = await plan();
    const again = await counted();
    expect(again.plan).toEqual(first);
    expect(again.parses).toBe(0);
  });

  it('a new set is read at once', async () => {
    const kgOf = (p: Awaited<ReturnType<typeof plan>>) => p!.exercises.find((e) => e.engineName === 'Incline DB Press' || e.engineName === 'Flat DB Press')!;
    const before = kgOf(await plan());
    DB.set('logs', log.map((l) => (l.ex === before.engineName ? { ...l, w: l.w / 2, kg: l.w / 2 } : l)));
    const after = await counted();
    expect(after.parses).toBeGreaterThan(0);
    expect(after.plan!.exercises.find((e) => e.engineName === before.engineName)!.targetKg).toBeLessThan(before.targetKg);
  });
});
