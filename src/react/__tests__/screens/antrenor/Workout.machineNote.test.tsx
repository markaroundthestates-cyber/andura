// "Reglajele tale" on the real workout screen: written once, shown under the exercise.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const row = (engineName: string, name: string, sets: number, restSec: number) =>
  ({ id: engineName, name, engineName, sets, targetReps: 10, targetKg: 40, restSec });
const LIST = [
  row('Flat Barbell Bench', 'Bench Press', 3, 180),
  row('Cable Curl', 'Cable Curl', 3, 60),
  row('Wide-Grip Lat Pulldown', 'Lat Pulldown', 3, 120),
  row('Tricep Pushdown', 'Tricep Pushdown', 3, 60),
];

vi.mock('../../../lib/engineWrappers', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers');
  return {
    ...actual,
    getPRDelta: vi.fn(() => null),
    getTodayWorkout: vi.fn(async () => ({
      workoutTitle: 'Full', exerciseCount: 4, estimatedDuration: 55, intensityMod: 'normal' as const, volumeKg: 5000, exercises: LIST,
    })),
    getWhyExerciseSummary: vi.fn(() => 'x'),
  };
});

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { ToastViewport } from '../../../components/Toast';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { toast } from '../../../lib/toast';
import { setLocale } from '../../../../i18n/index.js';

const start = Date.now() - 30 * 60_000;
const benchSet = { kg: 60, reps: 8, rating: 'potrivit' as const, engineName: 'Flat Barbell Bench', exerciseName: 'Bench Press', timestamp: start + 60_000 };

async function openScreen(over: Record<string, unknown>): Promise<void> {
  useWorkoutStore.setState({
    phase: 'logging', sessionStart: start, pausedSnapshot: null, lastSession: null, exIdx: 1, setIdx: 0,
    history: { 0: [benchSet, benchSet, benchSet] }, sessionsHistory: [],
    sessionExercises: { sessionStart: start, list: LIST } as never,
    droppedExercises: {}, deferredExercises: {}, performedExercises: {}, refusalTriedByEx: {},
    restEndsAt: null, restInitialSec: 0, pendingAdvance: false,
    ...over,
  });
  render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/post-rpe" element={<div data-testid="probe-postrpe" />} />
      </Routes>
      <ToastViewport />
    </MemoryRouter>,
  );
  await screen.findByTestId('workout-menu-trigger');
  // The plan loads async and moves the screen to its exercise, which closes the demo panel: let that settle before a tap.
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const tap = async (id: string): Promise<void> => { await act(async () => { fireEvent.click(screen.getByTestId(id)); }); };
beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  toast.clear();
});
afterEach(() => toast.clear());

it('no note: nothing new on the screen; written once, it is shown every time, then changed and removed', async () => {
  await openScreen({});
  expect(screen.queryByTestId('wv2-machine-note')).toBeNull();
  expect(screen.queryByTestId('machine-note-edit')).toBeNull();
  await tap('workout-demo-toggle');
  expect(screen.getByTestId('machine-note-edit').textContent).toBe('Adauga reglajele tale (scaun, spatar)');
  await tap('machine-note-edit');
  expect(screen.queryByTestId('machine-note-remove')).toBeNull();
  fireEvent.change(screen.getByTestId('machine-note-input'), { target: { value: 'scaun 4, spatar 2' } });
  await tap('machine-note-save');
  expect(screen.queryByTestId('machine-note-sheet')).toBeNull();
  expect(screen.getByTestId('wv2-machine-note').textContent).toBe('Reglaje: scaun 4, spatar 2');

  cleanup();
  await openScreen({ exIdx: 2 });
  expect(screen.queryByTestId('wv2-machine-note')).toBeNull(); // another exercise
  cleanup();
  await openScreen({});
  expect(screen.getByTestId('wv2-machine-note').textContent).toBe('Reglaje: scaun 4, spatar 2');

  await tap('workout-demo-toggle');
  expect(screen.getByTestId('machine-note-edit').textContent).toBe('Schimba reglajele tale');
  await tap('machine-note-edit');
  await tap('machine-note-remove');
  expect(screen.queryByTestId('wv2-machine-note')).toBeNull();
});
