// kg and reps typed for a set but not logged yet: the page is closed and opened again.
import { it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const ex = (id: string, engineName: string, targetKg: number) => ({ id, name: engineName, engineName, sets: 3, targetKg, targetReps: 8, restSec: 90 });
const PLAN = {
  workoutTitle: 'Push', exerciseCount: 2, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [ex('a', 'Incline Barbell Bench', 60), ex('b', 'Overhead Triceps', 22)],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';

const st = () => useWorkoutStore.getState();
const settle = async (ms = 0) => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, ms / 6)); }); };
const field = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const shown = () => [field('setlog-tinta-kg-input').value, field('setlog-tinta-reps-input').value];
const type = async (id: string, value: string) => { fireEvent.change(field(id), { target: { value } }); await settle(360); };

let view: ReturnType<typeof render>;
async function show() {
  view = render(<MemoryRouter><Workout /></MemoryRouter>);
  await screen.findByTestId('log-dock');
  await settle();
}
/** Closed and opened again: only what was written comes back. */
async function reopen() {
  view.unmount();
  const disk = localStorage.getItem('wv2-workout-store')!;
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
  localStorage.setItem('wv2-workout-store', disk);
  await useWorkoutStore.persist.rehydrate();
  await show();
}

beforeEach(async () => {
  localStorage.clear();
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 600_000, phase: 'logging' });
  await show();
});

it('the typed kg and reps are back on the same set, not logged', async () => {
  await type('setlog-tinta-kg-input', '72.5');
  await type('setlog-tinta-reps-input', '6');
  await reopen();
  expect(shown()).toEqual(['72.5', '6']);
  expect(st().history).toEqual({});
});

it('not on the next lift, and gone once the set is logged', async () => {
  await type('setlog-tinta-kg-input', '62.5');
  act(() => st().advanceExercise(1));
  await reopen();
  expect(shown()).toEqual(['22', '8']);
  act(() => st().advanceExercise(0));
  await settle();
  expect(shown()).toEqual(['62.5', '8']);
  fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
  await settle();
  fireEvent.click(document.querySelector('[data-rating="potrivit"]')!);
  await settle();
  expect(st().history[0]).toEqual([expect.objectContaining({ kg: 62.5 })]);
  expect(localStorage.getItem('typed-set')).toBeNull();
});
