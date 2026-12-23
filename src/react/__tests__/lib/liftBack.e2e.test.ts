// dp_return_lift_only_v1 through the real plan: five weeks without the Romanian deadlift, leg curls
// every week. The plan asks for a small step down and says that the lift was away, not the person.

import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { whyForExercise } from '../../lib/whyReason';
import { t, setLocale, loadActiveBundle } from '../../../i18n/index.js';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';

const MONDAY = new Date('2026-11-02T18:00:00');
const DAY = 86400000;
const RDL = 'Romanian Deadlift';
type Lift = [name: string, kg: number, reps: number];
const REST: Lift[] = [['Leg Press', 160, 10], ['Leg Curl', 45, 12]];

function done(daysAgo: number, lifts: Lift[]): LastSessionSummary {
  const ts = MONDAY.getTime() - daysAgo * DAY;
  return {
    title: 'Antrenament', meta: '', ts,
    exercises: lifts.map(([engineName, kg, reps]) => ({
      exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 0, peakOneRM: 0,
      sets: [0, 1, 2].map((i) => ({ kg, reps, rating: 'potrivit' as const, timestamp: ts - (3 - i) * 180000 })),
    })),
  } as LastSessionSummary;
}
const trained = [50, 43, 36].map((d) => done(d, [[RDL, 90, 9], ...REST])).concat([29, 22, 15, 8, 4].map((d) => done(d, REST)));
const away = trained.slice(0, 3);

async function rdl(sessions: LastSessionSummary[], on: boolean) {
  for (const d of [0, 1, 2, 3, 4, 5]) {
    const at = new Date(MONDAY.getTime() + d * DAY);
    vi.setSystemTime(at);
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_return_lift_only_v1: on }));
    const logs = sessions.flatMap((s) => s.exercises!.flatMap((e) => e.sets.map((x, i) => ({
      ex: e.engineName!, w: x.kg, kg: x.kg, rk: x.kg, reps: String(x.reps), set: i + 1, sets: 1, rpe: 7.5, ts: x.timestamp!, session: s.ts,
    }))));
    localStorage.setItem('logs', JSON.stringify(logs.sort((a, b) => b.ts - a.ts)));
    useOnboardingStore.setState({
      data: { age: 34, sex: 'm', goal: 'masa', frequency: '5', experience: 'intermediar', weight: 84, height: 179,
        trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
      completed: true, completedAt: MONDAY.getTime() - 90 * DAY,
    });
    useWorkoutStore.setState({ history: {}, sessionsHistory: [...sessions].sort((a, b) => a.ts - b.ts), lastSession: null, sessionTimeBudgetMin: null });
    const ex = (await composePlannedWorkoutToday(at))?.exercises.find((e) => e.engineName === RDL);
    if (ex) return ex;
  }
  return null;
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => { vi.useRealTimers(); setLocale('ro'); });

it('the plan: 70 instead of 60, the same sets, the text about the lift', async () => {
  const [on, off] = [(await rdl(trained, true))!, (await rdl(trained, false))!];
  expect([off.targetKg, on.targetKg]).toEqual([60, 70]);
  expect(on.sets).toBe(off.sets);
  expect(whyForExercise(off)).toBe('why.reason.returnDeload');
  const key = whyForExercise(on)!;
  expect(key).toBe(on.firstBack ? 'why.reason.returnLiftFirstSet' : 'why.reason.returnLift');
  expect(t(key)).toMatch(/^Exercitiul asta a lipsit o vreme/);
  expect(on.recReason?.note).toBe('Exercitiul asta a lipsit ~6 saptamani · pornim la 70 kg si urcam repede inapoi, fara PR azi.');
  setLocale('en');
  await loadActiveBundle();
  expect(t(key)).toMatch(/^This lift was out of your workouts for a while/);
});

it('away altogether: the ordinary cut and its text', async () => {
  const on = (await rdl(away, true))!;
  expect(on).toEqual(await rdl(away, false));
  expect(whyForExercise(on)).toMatch(/^why\.reason\.return(Deload|FirstSet)$/);
});

it('with the lighter first set on top, and on a timed hold', () => {
  const ex = { name: RDL, engineName: RDL, targetKg: 75, recReason: { status: 'RETURN DELOAD', liftBack: true as const } };
  expect(whyForExercise({ ...ex, firstBack: true })).toBe('why.reason.returnLiftFirstSet');
  expect(whyForExercise(ex, { metric: true })).toBe('why.reasonMetric.returnLift');
});
