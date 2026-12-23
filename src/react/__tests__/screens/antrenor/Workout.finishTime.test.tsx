// "Termini la 19:42" next to the workout clock.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const ex = (id: string, engineName: string, sets: number, restSec: number) => ({ id, name: engineName, engineName, sets, targetKg: 60, targetReps: 8, restSec });
const PLAN = {
  workoutTitle: 'Push', exerciseCount: 3, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [ex('a', 'Incline Barbell Bench', 3, 120), ex('b', 'Seated Cable Row', 3, 90), ex('c', 'Leg Press', 3, 90)],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { computeEstimatedDurationMin } from '../../../lib/scheduleAdapterAggregate';
import { minutesLeft, ownPace } from '../../../lib/timeLeft';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const MIN = 60_000;
const START = new Date(2026, 11, 23, 18, 30, 0).getTime();
let now = START;
const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };
/** Time goes by on the clock of the phone. */
const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const text = () => screen.queryByTestId('workout-finish')?.textContent ?? null;
const at = () => { const [h, m] = text()!.match(/(\d+):(\d\d)$/)!.slice(1).map(Number); return h! * 60 + m!; };
const set = (n: number, agoMin: number) => ({ kg: 60, reps: 8, rating: 'potrivit' as const, timestamp: now - agoMin * MIN, engineName: PLAN.exercises[n]!.engineName, exerciseName: PLAN.exercises[n]!.engineName });

/** Past workouts of 9 sets that took `ratio` times the estimate. */
const past = (count: number, ratio: number) => Array.from({ length: count }, (_, i) => {
  const exercises = PLAN.exercises.map((e) => ({ exerciseName: e.name, engineName: e.engineName, sets: [1, 2, 3].map(() => ({ kg: 60, reps: 8, rating: 'potrivit' })) }));
  return { ts: START - (i + 2) * 86_400_000, title: 'Push', exercises, durationMin: Math.round(ratio * 32) };
});

async function open(state: Record<string, unknown>) {
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: START - 15 * MIN, phase: 'logging', sessionsHistory: past(6, 1.3), ...state } as never);
  render(<MemoryRouter><Workout /></MemoryRouter>);
  await settle();
}

beforeEach(() => {
  now = START;
  vi.useFakeTimers({ now: START });
  localStorage.clear();
  _resetI18nCache(); setLocale('ro');
});
afterEach(() => { vi.useRealTimers(); _resetI18nCache(); });

describe('the finish time', () => {
  it('comes from the sets left, the rest under way and his own pace', async () => {
    await open({ history: { 0: [set(0, 0)] }, phase: 'rest', restEndsAt: START + 2 * MIN, restInitialSec: 120 });
    const pace = ownPace(st().sessionsHistory)!;
    expect(pace).toBeGreaterThan(1);
    const estimate = computeEstimatedDurationMin([{ sets: 2, restSec: 120 }, { sets: 3, restSec: 90 }, { sets: 3, restSec: 90 }])!;
    // Not a rest after the last set, nor the walk to the bench he is at.
    const end = new Date(START + 2 * MIN + (estimate - 2.5) * pace * MIN);
    expect(text()).toBe(`Termini la ${end.getHours()}:${String(end.getMinutes()).padStart(2, '0')}`);
  });

  it('stands still second by second, then slips a minute at a time when he lingers', async () => {
    await open({ history: { 0: [set(0, 0)] }, phase: 'rest', restEndsAt: START + 2 * MIN, restInitialSec: 120 });
    const first = at();
    let last = first;
    for (let s = 0; s < 120 + 45; s += 5) { await pass(5000); expect(at()).toBe(first); }
    for (let s = 0; s < 600; s += 5) { await pass(5000); expect(at() - last).toBeGreaterThanOrEqual(0); expect(at() - last).toBeLessThanOrEqual(1); last = at(); }
    expect(last - first).toBeGreaterThanOrEqual(8);
  });

  it('a skipped lift brings it closer', async () => {
    await open({ history: { 0: [set(0, 4), set(0, 1)] }, exIdx: 0 });
    const before = at();
    act(() => st().dropExercise(2, { id: 'c', name: 'Leg Press', engineName: 'Leg Press' }));
    await settle();
    expect(before - at()).toBeGreaterThanOrEqual(8);
  });

  it('says nothing before the first set, with too few workouts behind him, or with nothing left', async () => {
    await open({ history: {} });
    expect(text()).toBeNull();
    act(() => useWorkoutStore.setState({ history: { 0: [set(0, 1)] } as never }));
    await settle();
    expect(text()).not.toBeNull();
    act(() => useWorkoutStore.setState({ sessionsHistory: past(3, 1.3) as never }));
    await settle();
    expect(text()).toBeNull();
    expect(minutesLeft({ list: PLAN.exercises as never, history: { 0: [1, 2, 3] as never, 1: [1, 2, 3] as never, 2: [1, 2, 3] as never }, dropped: {}, current: 2 })).toBeNull();
  });
});
