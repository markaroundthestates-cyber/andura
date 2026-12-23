// A set logged on the wrong lift, moved to the right one (native screen).
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

import Workout from '../workout';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { DB } from '../../../../../src/db.js';

const BENCH = 'Incline Barbell Bench';
const ROW = 'Seated Cable Row';
const MIN = 60_000;
const ex = (id: string, engineName: string, targetKg: number) => ({ id, name: engineName, engineName, sets: 3, targetKg, targetReps: 8, restSec: 90 });
const PLAN = {
  workoutTitle: 'Upper', sessionType: 'UPPER', estimatedDuration: 45, exerciseCount: 3, volumeKg: 1200, intensityMod: 'normal',
  exercises: [ex('a', BENCH, 60), ex('b', ROW, 50), ex('c', 'Leg Press', 120)],
};
const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const press = async (id: string) => { fireEvent.press(screen.getByTestId(id)); await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); await settle(); };
const shown = () => [screen.getByTestId('setlog-tinta-kg-input').props.value, screen.getByTestId('setlog-tinta-reps-input').props.value];
const sets = (name: string, kg: number, agoMin: number[]) => agoMin.map((m) => ({ kg, reps: 8, rating: 'potrivit', timestamp: Date.now() - m * MIN, engineName: name, exerciseName: name, recKg: kg, recReps: 8 }));

async function open(state: Record<string, unknown>) {
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 40 * MIN, phase: 'logging', ...state } as never);
  render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}

beforeEach(() => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve(PLAN as never));
});

it('three taps during the rest: the set is on the row, the bench asks for its own again', async () => {
  const wrong = { ...sets(BENCH, 60, [1])[0]!, kg: 50, reps: 12, rating: 'usor' };
  await open({ history: { 0: [...sets(BENCH, 60, [5]), wrong] }, phase: 'rest', restEndsAt: Date.now() + 60_000, restInitialSec: 90 });
  await press('set-history-1');
  await press('set-move-cta');
  await press(`set-move-to-${ROW}`);
  expect(screen.queryByTestId('edit-logged-set')).toBeNull();
  expect(st().history[0]).toHaveLength(1);
  expect(st().history[1]).toEqual([expect.objectContaining({ kg: 50, reps: 12, engineName: ROW, exerciseName: ROW })]);
  expect(st().history[1]![0]).not.toHaveProperty('recKg');
  expect(st().phase).toBe('rest');
  await press('rest-skip');
  expect(shown()).toEqual(['60', '8']);
  // The row, once he is there: the set after an easy 50 x 12, not the first one again.
  act(() => st().advanceExercise(1));
  await settle();
  const [kg, reps] = shown();
  expect(Number(kg) > 50 || Number(reps) > 8).toBe(true);
});

it('a lift he already left: from the workout menu', async () => {
  await open({ history: { 0: sets(BENCH, 60, [20, 17, 14]), 1: sets(ROW, 50, [3]) }, exIdx: 1 });
  await press('workout-menu-trigger');
  await press('workout-menu-late-set');
  await press('late-set-logged-2');
  await press(`set-move-to-${ROW}`);
  expect(screen.queryByTestId('late-set-sheet')).toBeNull();
  expect(st().history[0]).toHaveLength(2);
  // Done before the row's first: it takes its place in front of it.
  expect(st().history[1]!.map((h) => h.kg)).toEqual([60, 50]);
  expect(screen.getByTestId('set-history-1')).toBeTruthy();
});
