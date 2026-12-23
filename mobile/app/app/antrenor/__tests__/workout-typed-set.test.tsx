// kg and reps typed for a set but not logged yet: the app is killed and opened again.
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

const ex = (id: string, engineName: string, targetKg: number, extra = {}) => ({ id, name: engineName, engineName, sets: 3, targetKg, targetReps: 8, restSec: 90, ...extra });
const PLAN = {
  workoutTitle: 'Upper', sessionType: 'UPPER', estimatedDuration: 45, exerciseCount: 3, volumeKg: 1200, intensityMod: 'normal',
  exercises: [
    ex('a', 'Incline Barbell Bench', 60), ex('b', 'Seated Cable Row', 50),
    ex('c', 'Plank', 0, { isBodyweight: true, metricType: 'time', targetSec: 40, targetReps: 0 }),
  ],
};
const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const press = async (id: string) => { fireEvent.press(screen.getByTestId(id)); await settle(); };
const field = (id: string): string => screen.getByTestId(id).props.value as string;
const shown = () => [field('setlog-tinta-kg-input'), field('setlog-tinta-reps-input')];
const type = async (id: string, v: string) => { fireEvent.changeText(screen.getByTestId(id), v); await act(async () => { await new Promise((r) => setTimeout(r, 350)); }); };
const start = Date.now() - 900_000;
const done = (n: number) => Array.from({ length: n }, (_, i) => ({ kg: 60, reps: 8, rating: 'potrivit', timestamp: start + i * 200_000, engineName: 'Incline Barbell Bench', exerciseName: 'Incline Barbell Bench' }));

let view: ReturnType<typeof render>;
async function show(): Promise<void> {
  view = render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}
async function open(state: Record<string, unknown> = {}): Promise<void> {
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: start, phase: 'logging', ...state } as never);
  await show();
}
/** The app dies and is opened again: only what was written comes back. */
async function kill(): Promise<void> {
  view.unmount();
  const disk = localStorage.getItem('wv2-workout-store')!;
  act(() => useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() }));
  localStorage.setItem('wv2-workout-store', disk);
  await act(async () => { await useWorkoutStore.persist.rehydrate(); });
  await show();
}

beforeEach(() => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  localStorage.removeItem('typed-set');
  DB.set('logs', []);
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve(PLAN as never));
});

it('typed on set 2, killed: both numbers are back on set 2, and nothing was logged', async () => {
  await open({ history: { 0: done(1) } });
  await type('setlog-tinta-kg-input', '72.5');
  await type('setlog-tinta-reps-input', '6');
  await kill();
  expect(shown()).toEqual(['72.5', '6']);
  expect(st().history[0]).toHaveLength(1);
});

it('logged: the next set opens on its own target, after a kill too', async () => {
  await open();
  await type('setlog-tinta-kg-input', '62.5');
  await type('setlog-tinta-reps-input', '11');
  await press('setlog-tinta-log-btn');
  await press('setrating-potrivit');
  expect(st().history[0]).toEqual([expect.objectContaining({ kg: 62.5, reps: 11 })]);
  expect(localStorage.getItem('typed-set')).toBeNull();
  await press('rest-skip');
  await kill();
  expect(shown()).toEqual([String(st().liveRec!.kg), String(st().liveRec!.reps)]);
});

it('not on another lift, and still there when he comes back to the first', async () => {
  await open();
  await type('setlog-tinta-kg-input', '72.5');
  act(() => st().advanceExercise(1));
  await settle();
  await kill();
  expect(shown()).toEqual(['50', '8']);
  act(() => st().advanceExercise(0));
  await settle();
  expect(shown()).toEqual(['72.5', '8']);
});

it('not in another workout', async () => {
  await open();
  await type('setlog-tinta-kg-input', '72.5');
  act(() => { st().discardSession(); st().startSession(Date.now()); });
  await settle();
  await kill();
  expect(shown()).toEqual(['60', '8']);
});

it('the seconds of a plank come back too', async () => {
  await open({ exIdx: 2 });
  await type('setlog-seconds-input', '55');
  await kill();
  expect(field('setlog-seconds-input')).toBe('55');
});
