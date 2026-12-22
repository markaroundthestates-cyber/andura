// dp_second_session_rest_v1 on the real plan path: he does part of the day in the morning and
// comes back in the evening. Three weeks of 4-day training, intermediate, muscle gain.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { buildUserStateForPipeline } from '../../lib/scheduleAdapterAggregate.builder';
import { getDailyWorkout } from '../../../engine/schedule/scheduleAdapter/getDailyWorkout.js';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { RATING_TO_RPE } from '../../stores/workoutStore.logic';
import type { PlannedExercise } from '../../lib/engineWrappers';
import type { LastSessionSummary } from '../../stores/workoutStore';

const MIN = 60000;
const MORNING = new Date(2026, 10, 30, 9, 0);
const EVENING = new Date(2026, 10, 30, 18, 30);
type Rating = 'usor' | 'potrivit' | 'greu';
type SetRow = [kg: number, reps: number, rating?: Rating | undefined];

function done(ts: number, lifts: Array<[string, SetRow[]]>): LastSessionSummary {
  return {
    title: 'Antrenament', meta: '', ts,
    exercises: lifts.map(([n, sets], k) => ({
      exerciseId: n, exerciseName: n, engineName: n, totalVolume: 0, peakOneRM: 0,
      sets: sets.map(([kg, reps, rating], i) => ({ kg, reps, rating: rating ?? 'potrivit', timestamp: ts - (lifts.length - k) * 12 * MIN + i * 3 * MIN })),
    })),
  };
}
async function planAt(at: Date, sessions: LastSessionSummary[], flags: Record<string, boolean> = {}) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify(flags));
  localStorage.setItem('logs', JSON.stringify(sessions.flatMap((s) => s.exercises!.flatMap((e) => e.sets.map((x, i) => ({
    ex: e.engineName!, w: x.kg, kg: x.kg, rk: x.kg, reps: String(x.reps), rpe: RATING_TO_RPE[x.rating], set: i + 1, sets: 1,
    ts: x.timestamp!, session: s.ts, date: new Date(s.ts).toLocaleDateString('sv'),
  })))).sort((a, b) => b.ts - a.ts)));
  useWorkoutStore.setState({ history: {}, sessionsHistory: sessions, lastSession: sessions.at(-1) ?? null, sessionTimeBudgetMin: null });
  vi.setSystemTime(at);
  invalidatePlanCache();
  return (await composePlannedWorkoutToday(at))!;
}
const asPlanned = (e: PlannedExercise, n = e.sets, rating?: Rating): SetRow[] =>
  Array.from({ length: n }, () => [e.targetKg, e.targetReps, rating]);

const PRESS = 'Converging Chest Press';
const past: LastSessionSummary[] = [];
let morning: PlannedExercise[] = [];
/** The first four lifts, two sets each; `press` = what he did on the chest press. */
const partOfTheDay = (press?: SetRow[]) => done(MORNING.getTime() + 40 * MIN, morning.slice(0, 4).map((e) => [
  e.engineName!, press && e.engineName === PRESS ? press : asPlanned(e, Math.min(2, e.sets))]));
const find = (xs: ReadonlyArray<PlannedExercise>, name: string) => xs.find((e) => e.engineName === name);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 84, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: new Date(2026, 8, 1).getTime(),
  });
  for (let d = 0; d < 21; d++) {
    const at = new Date(2026, 10, 9 + d, 9);
    if (![1, 2, 4, 5].includes(at.getDay())) continue;
    const w = await planAt(at, past);
    past.push(done(at.getTime() + 65 * MIN, w.exercises.map((e) => [e.engineName!, asPlanned(e)])));
  }
  morning = (await planAt(MORNING, past)).exercises;
}, 180000);
afterAll(() => {
  vi.useRealTimers();
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null });
});

describe('the evening half of the workout', () => {
  it('asks for the sets still owed, not for a lift\'s whole-day minimum', async () => {
    expect(find(morning, PRESS)).toMatchObject({ sets: 3, targetKg: 95, targetReps: 8 });
    const w = await planAt(EVENING, [...past, partOfTheDay()]);
    expect(w.coachAdaptations?.find((a) => a.kind === 'second-session')?.cause).toBe('finish');
    const owed = (await getDailyWorkout(buildUserStateForPipeline(), EVENING))!.exercises as Array<{ name: string; sets: number }>;
    expect(find(w.exercises, PRESS)?.sets).toBe(1);
    for (const e of w.exercises) expect(e.sets, e.name).toBeLessThanOrEqual(owed.find((o) => o.name === e.engineName)!.sets);
  }, 60000);

  it('a day with one session is planned as before', async () => {
    for (const day of [30, 31]) { // Monday morning; Tuesday after a whole Monday
      const at = new Date(2026, 10, day, 9);
      const sessions = day === 30 ? past : [...past, done(MORNING.getTime() + 65 * MIN, morning.map((e) => [e.engineName!, asPlanned(e)]))];
      const on = await planAt(at, sessions);
      expect(on.exercises.every((e) => e.sets >= 2)).toBe(true);
      expect(on.exercises).toEqual((await planAt(at, sessions, { dp_second_session_rest_v1: false })).exercises);
    }
  }, 60000);
});
