// dp_return_sets_v1 (founder 2026-12-22) — 32 days without the squat, leg press meanwhile: the
// plan gave 4 sets of squat. Real plan path: the later set steps do not add them back.

import { it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';

const FRIDAY = new Date('2026-11-06T18:00:00');
const SQUAT = 'Barbell Back Squat (High Bar)';
type Lift = [name: string, kg: number, reps: number];
const REST: Lift[] = [['Leg Extension', 80, 12], ['Leg Curl', 75, 11], ['Seated Calf Raise Machine', 60, 13]];

function done(daysAgo: number, lifts: Lift[]): LastSessionSummary {
  const ts = FRIDAY.getTime() - daysAgo * 86400000;
  return {
    title: 'Antrenament', meta: '', ts,
    exercises: lifts.map(([engineName, kg, reps]) => ({
      exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 3 * kg * reps, peakOneRM: kg * (1 + reps / 30),
      sets: [0, 1, 2].map((i) => ({ kg, reps, rating: 'potrivit' as const, timestamp: ts - (3 - i) * 180000 })),
    })),
  };
}

async function legDay(sessions: LastSessionSummary[], flags: Record<string, boolean> = {}) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify(flags));
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '5', experience: 'intermediar', weight: 84, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: FRIDAY.getTime() - 90 * 86400000,
  });
  localStorage.setItem('logs', JSON.stringify(sessions.flatMap((s) => s.exercises!.flatMap((e) => e.sets.map((x, i) => ({
    ex: e.engineName!, w: x.kg, kg: x.kg, reps: String(x.reps), set: i + 1, sets: 1, rpe: 7.5, ts: x.timestamp!, session: s.ts,
    date: new Date(s.ts).toLocaleDateString('sv'),
  }))))));
  useWorkoutStore.setState({ history: {}, sessionsHistory: [...sessions].sort((a, b) => a.ts - b.ts), lastSession: null, sessionTimeBudgetMin: null });
  for (const d of [0, 1, 2, 3, 4, 5, 6]) {
    const w = await composePlannedWorkoutToday(new Date(FRIDAY.getTime() + d * 86400000)).catch(() => null);
    if (w?.exercises.some((e) => e.engineName === SQUAT)) return w;
  }
  return null;
}
const sets = (w: Awaited<ReturnType<typeof legDay>>, n: string) => w!.exercises.find((e) => e.engineName === n)?.sets ?? 0;

beforeEach(() => localStorage.clear());

const AWAY = [
  ...[53, 46, 39, 32].map((d) => done(d, [[SQUAT, 80, 8], ...REST])),
  ...[25, 18, 11, 4].map((d) => done(d, [['Leg Press', 170, 11], ...REST])),
];

it('the squat comes back with 2-3 sets, and the day is no longer than before', async () => {
  const on = await legDay(AWAY);
  const off = await legDay(AWAY, { dp_return_sets_v1: false });
  expect(sets(off, SQUAT)).toBeGreaterThan(sets(on, SQUAT));
  expect(sets(on, SQUAT)).toBeGreaterThanOrEqual(2);
  expect(sets(on, SQUAT)).toBeLessThanOrEqual(3);
  expect(on!.estimatedDuration).toBeLessThanOrEqual(off!.estimatedDuration);
});

it('trained last week, or a new user: nothing changes', async () => {
  const weekly = [53, 46, 39, 32, 25, 18, 11, 4].map((d) => done(d, [[SQUAT, 80, 8], ...REST]));
  for (const s of [weekly, []]) {
    expect((await legDay(s))?.exercises).toEqual((await legDay(s, { dp_return_sets_v1: false }))?.exercises);
  }
});
