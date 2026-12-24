// The plate on a body lift, through the real plan: neither the first nor a heavier one comes in
// the lighter week, when every other lift goes down (2026-12-24).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';

const MONDAY = new Date('2026-11-02T18:00:00');
const DAY = 86400000;
const LIFTS: Array<[name: string, w: number, reps: number]> = [['Pull-up', 80, 10], ['Chin-up', 80, 10], ['Hyperextension Bodyweight', 0, 20]];

/** The body lifts done easily at the top of their range with `plate` kg, `daysAgo` before the Monday. */
function done(daysAgo: number, plate: number): LastSessionSummary {
  const ts = MONDAY.getTime() - daysAgo * DAY;
  return {
    title: 'Antrenament', meta: '', ts,
    exercises: LIFTS.map(([engineName, body, reps]) => ({
      exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 0, peakOneRM: 0,
      sets: [0, 1, 2].map((i) => ({ kg: body + plate, reps, rating: 'usor' as const, timestamp: ts - (3 - i) * 180000 })),
    })),
  } as LastSessionSummary;
}

/** The body lifts of the plan in the first days whose week is `normal` or lighter (`minus`). */
async function planned(week: string, daysAgo: number[], plate = 0) {
  const sessions = daysAgo.map((d) => done(d, plate));
  const logs = sessions.flatMap((s) => s.exercises!.flatMap((e) => e.sets.map((x, i) => ({
    ex: e.engineName!, w: x.kg, kg: x.kg, reps: String(x.reps), set: i + 1, sets: 1, rpe: 6.5, ts: x.timestamp!, session: s.ts,
  }))));
  const found: Array<{ name: string; kg: number; reps: number }> = [];
  for (const d of [0, 1, 2, 3, 4]) {
    const at = new Date(MONDAY.getTime() + d * DAY);
    vi.setSystemTime(at);
    localStorage.setItem('logs', JSON.stringify(logs.sort((a, b) => b.ts - a.ts)));
    useWorkoutStore.setState({ history: {}, sessionsHistory: [...sessions].sort((a, b) => a.ts - b.ts), lastSession: null, sessionTimeBudgetMin: null });
    const w = await composePlannedWorkoutToday(at).catch(() => null);
    if (w?.intensityMod !== week) continue;
    found.push(...w.exercises.filter((e) => LIFTS.some(([n]) => n === e.engineName)).map((e) => ({ name: e.engineName!, kg: e.targetKg, reps: e.targetReps })));
  }
  return found;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MONDAY);
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '3', experience: 'intermediar', weight: 80, height: 179, trainingType: 'gym',
      equipmentProfile: ['barbell', 'bodyweight'], focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: MONDAY.getTime() - 90 * DAY,
  });
});
afterEach(() => vi.useRealTimers());

it('comes in a normal week, not in the lighter one', async () => {
  const normal = await planned('normal', [3, 5, 7, 10, 12]);
  expect(normal.length).toBeGreaterThan(0);
  expect(normal.every((e) => e.kg === 2.5)).toBe(true);
  const lighter = await planned('minus', [3, 5, 7, 10, 12, 14, 17, 19, 21]);
  expect(lighter.length).toBeGreaterThan(0);
  expect(lighter).toEqual(lighter.map((e) => ({ ...e, kg: 0, reps: LIFTS.find(([n]) => n === e.name)![2] })));
});

it('a plate of his own goes up in a normal week and stays in the lighter one', async () => {
  const normal = await planned('normal', [3, 5, 7, 10, 12], 5);
  expect(normal.length).toBeGreaterThan(0);
  expect(normal.every((e) => e.kg > 5)).toBe(true);
  const lighter = await planned('minus', [3, 5, 7, 10, 12, 14, 17, 19, 21], 5);
  expect(new Set(lighter.map((e) => e.name)).size).toBeGreaterThan(1);
  expect(lighter).toEqual(lighter.map((e) => ({ ...e, kg: 5, reps: LIFTS.find(([n]) => n === e.name)![2] })));
});
