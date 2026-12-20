// 2026-12-15 (Daniel's push session): "Ocupat" moved his triceps lifts around, the page
// reloaded during a rest, and the screen came back on the PLAN order — "Overhead, set 2"
// on the slot holding his Kickback set 1, so the next sets landed on the wrong exercise
// and a second Kickback started at set 1. The list the session runs is now kept with it.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const EX = {
  overhead: { id: 'cable-overhead-0', name: 'Overhead coarda', engineName: 'Cable Overhead Triceps Extension Rope', sets: 3, targetReps: 10, targetKg: 27, restSec: 90 },
  kickback: { id: 'cable-kickback-1', name: 'Kickback coarda', engineName: 'Cable Triceps Kickback Rope', sets: 3, targetReps: 9, targetKg: 27, restSec: 90 },
  lateral: { id: 'db-lateral-2', name: 'Ridicari laterale', engineName: 'DB Lateral Raise', sets: 2, targetReps: 10, targetKg: 8, restSec: 60 },
};
const FIXTURE = {
  workoutTitle: 'Push', exerciseCount: 3, estimatedDuration: 40, intensityMod: 'normal' as const, volumeKg: 3000,
  exercises: [EX.overhead, EX.kickback, EX.lateral],
};

vi.mock('../../../lib/engineWrappers', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers');
  return { ...actual, getPRDelta: vi.fn(() => null), getTodayWorkout: vi.fn(async () => FIXTURE), getWhyExerciseSummary: vi.fn(() => 'x') };
});

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const START = Date.parse('2026-12-15T06:40:00Z');
const kickbackSet1 = { kg: 27, reps: 9, rating: 'potrivit', timestamp: START + 37 * 60000, exerciseName: EX.kickback.name, engineName: EX.kickback.engineName };

async function mountWorkout(): Promise<void> {
  render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes><Route path="/app/antrenor/workout" element={<Workout />} /></Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument());
}

/** Mid-session after "Ocupat" on Overhead: the slots now run Kickback, Overhead, Lateral. */
function midSession(sessionExercises: unknown): void {
  useWorkoutStore.setState({
    sessionStart: START, phase: 'logging', exIdx: 0, setIdx: 1,
    history: { 0: [kickbackSet1] } as never,
    deferredExercises: { 1: { name: EX.overhead.name, engineName: EX.overhead.engineName } },
    droppedExercises: {}, performedExercises: {}, refusalTriedByEx: {}, pausedSnapshot: null,
    sessionExercises: sessionExercises as never,
  });
}

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  _resetI18nCache();
  setLocale('ro');
});

describe('a mid-session re-mount keeps the list the session runs', () => {
  it('after a defer, the reload comes back on Kickback (set 2), not the plan order', async () => {
    midSession({ sessionStart: START, list: [EX.kickback, EX.overhead, EX.lateral] });
    await mountWorkout();
    expect(screen.getByTestId('wv2-exname')).toHaveTextContent(EX.kickback.name);
  });

  it('lower back pain reported mid-session: the deadlift still waiting is gone on the way back', async () => {
    const rdl = { id: 'rdl-1', name: 'Indreptari romanesti', engineName: 'Romanian Deadlift', sets: 3, targetReps: 8, targetKg: 80, restSec: 120 };
    midSession({ sessionStart: START, list: [EX.kickback, rdl, EX.lateral] });
    localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region: 'lombar', intensity: 3, ts: Date.now() }]));
    await mountWorkout();
    await waitFor(() => expect(useWorkoutStore.getState().sessionExercises!.list[1]!.engineName).not.toBe('Romanian Deadlift'));
    const list = useWorkoutStore.getState().sessionExercises!.list;
    expect([list[0], list[2]]).toEqual([EX.kickback, EX.lateral]);
  });

  it('pain on the lift he is in the middle of: its logged sets stay, the screen moves on', async () => {
    const rdl = { id: 'rdl-1', name: 'Indreptari romanesti', engineName: 'Romanian Deadlift', sets: 3, targetReps: 8, targetKg: 80, restSec: 120 };
    const done = [1, 2].map((n) => ({ ...kickbackSet1, kg: 80, reps: 8, timestamp: START + n * 60000, exerciseName: rdl.name, engineName: rdl.engineName }));
    midSession({ sessionStart: START, list: [rdl, EX.lateral] });
    useWorkoutStore.setState({ history: { 0: done } as never, setIdx: 2, deferredExercises: {} });
    localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region: 'lombar', intensity: 3, ts: Date.now() }]));
    await mountWorkout();
    await waitFor(() => expect(screen.getByTestId('wv2-exname')).toHaveTextContent(EX.lateral.name), { timeout: 4000 });
    expect(useWorkoutStore.getState().history[0]).toEqual(done);
    expect(useWorkoutStore.getState().sessionExercises!.list[0]).toMatchObject({ engineName: 'Romanian Deadlift', sets: 2 });
  });

  it('a list kept from ANOTHER session is ignored (the plan wins)', async () => {
    midSession({ sessionStart: START - 86400000, list: [EX.kickback, EX.overhead, EX.lateral] });
    await mountWorkout();
    expect(screen.getByTestId('wv2-exname')).toHaveTextContent(EX.overhead.name);
  });

  it('the running list is written to the store as soon as it loads', async () => {
    midSession(null);
    await mountWorkout();
    await waitFor(() => expect(useWorkoutStore.getState().sessionExercises?.sessionStart).toBe(START));
    expect(useWorkoutStore.getState().sessionExercises!.list.map((e) => e.engineName)).toEqual(FIXTURE.exercises.map((e) => e.engineName));
  });

  it('"Ocupat" moves the kept list in the SAME store write as the logged sets', () => {
    useWorkoutStore.setState({
      sessionStart: START, phase: 'logging', exIdx: 0, setIdx: 0,
      history: { 2: [kickbackSet1] } as never,
      deferredExercises: {}, droppedExercises: {}, performedExercises: {}, refusalTriedByEx: {}, pausedSnapshot: null,
      sessionExercises: { sessionStart: START, list: [EX.overhead, EX.lateral, EX.kickback] },
    });
    useWorkoutStore.getState().deferExercise(0, 1, { name: EX.overhead.name });
    // Read straight from the persisted copy, before any React effect could run.
    const saved = JSON.parse(localStorage.getItem('wv2-workout-store')!).state;
    expect(saved.sessionExercises.list.map((e: { id: string }) => e.id)).toEqual([EX.lateral.id, EX.overhead.id, EX.kickback.id]);
    expect(saved.history[2][0].engineName).toBe(EX.kickback.engineName);

    useWorkoutStore.getState().bringExerciseForward(2, 0);
    const back = JSON.parse(localStorage.getItem('wv2-workout-store')!).state;
    expect(back.sessionExercises.list.map((e: { id: string }) => e.id)).toEqual([EX.kickback.id, EX.lateral.id, EX.overhead.id]);
    expect(back.history[0][0].engineName).toBe(EX.kickback.engineName);
  });

  it('a fresh session start drops the kept list', () => {
    midSession({ sessionStart: START, list: [EX.kickback] });
    useWorkoutStore.getState().startSession(START + 1);
    expect(useWorkoutStore.getState().sessionExercises).toBeNull();
  });
});
