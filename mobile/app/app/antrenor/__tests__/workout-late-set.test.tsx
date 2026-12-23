// "I forgot a set": added afterwards from the workout menu, to the lift he left or to an earlier one.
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
const ex = (id: string, engineName: string, targetKg: number, extra = {}) => ({ id, name: engineName, engineName, sets: 3, targetKg, targetReps: 8, restSec: 90, ...extra });
const PLAN = {
  workoutTitle: 'Upper', sessionType: 'UPPER', estimatedDuration: 45, exerciseCount: 4, volumeKg: 1200, intensityMod: 'normal',
  exercises: [ex('a', BENCH, 60), ex('b', ROW, 50), ex('c', 'Plank', 0, { isBodyweight: true, metricType: 'time', targetSec: 40, targetReps: 0 }), ex('d', 'Leg Press', 120)],
};
const MIN = 60_000;
const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const press = async (id: string) => { fireEvent.press(screen.getByTestId(id)); await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); await settle(); };
const sets = (name: string, kg: number, agoMin: number[], extra = {}) => agoMin.map((m) => ({ kg, reps: 8, rating: 'potrivit', timestamp: Date.now() - m * MIN, engineName: name, exerciseName: name, ...extra }));

async function open(state: Record<string, unknown>) {
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 40 * MIN, phase: 'logging', ...state } as never);
  render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}

beforeEach(() => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', [{ ex: BENCH, w: 60, reps: 8, rpe: 7.5, ts: Date.now() - 5 * 86_400_000, session: Date.now() - 5 * 86_400_000, set: 1 }]);
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve(PLAN as never));
});

it('during the rest after the lift: menu, row, rating, and the set is on it; the rest runs on', async () => {
  const restEndsAt = Date.now() + 70_000;
  // The last of the bench was logged as set 2; he skipped the third by mistake.
  await open({
    history: { 1000: sets(BENCH, 60, [20, 17]), 1: sets(ROW, 50, [6]) }, exIdx: 1,
    droppedExercises: { 0: { id: 'a', name: BENCH, engineName: BENCH } },
    phase: 'rest', restEndsAt, restInitialSec: 90,
  });
  await press('workout-menu-trigger');
  await press('workout-menu-late-set');
  expect(screen.getByTestId('late-set-lift')).toHaveTextContent(BENCH);
  expect(screen.getByTestId('kg-input').props.value).toBe('60');
  await press('setrating-greu');
  expect(screen.queryByTestId('late-set-sheet')).toBeNull();
  const bench = st().history[1000]!;
  expect(bench).toHaveLength(3);
  expect(bench[2]).toMatchObject({ kg: 60, reps: 8, rating: 'greu', engineName: BENCH, late: true });
  // One rest after his second set (90 s + the set), well before the row.
  expect(bench[2]!.timestamp! - bench[1]!.timestamp!).toBe(135_000);
  expect(st().history[1]).toHaveLength(1);
  expect(st()).toMatchObject({ phase: 'rest', restEndsAt, exIdx: 1 });
});

it('an earlier lift, other numbers: one more tap', async () => {
  await open({ history: { 0: sets(BENCH, 60, [30, 27, 24]), 1: sets(ROW, 50, [15, 12, 9]), 2: sets('Plank', 0, [4], { durationSec: 40, reps: 0, addedKg: 0 }) }, exIdx: 2 });
  await press('workout-menu-trigger');
  await press('workout-menu-late-set');
  expect(screen.getByTestId('late-set-lift')).toHaveTextContent(ROW);
  await press(`late-set-other-${BENCH}`);
  fireEvent.changeText(screen.getByTestId('kg-input'), '55');
  await press('setrating-potrivit');
  expect(st().history[0]).toHaveLength(4);
  expect(st().history[0]![3]).toMatchObject({ kg: 55, reps: 8 });
  expect(screen.getByTestId('workout-progress-sets')).toHaveTextContent(/^9\/13 /);
});

it('a forgotten plank is asked in seconds', async () => {
  await open({ history: { 2: sets('Plank', 0, [6, 4, 2], { durationSec: 45, reps: 0, addedKg: 0 }) }, exIdx: 3 });
  await press('workout-menu-trigger');
  await press('workout-menu-late-set');
  expect(screen.getByTestId('setlog-seconds-input').props.value).toBe('45');
  await press('setrating-potrivit');
  expect(st().history[2]![3]).toMatchObject({ durationSec: 45, late: true });
});

it('nothing logged yet: no row in the menu', async () => {
  await open({});
  await press('workout-menu-trigger');
  expect(screen.queryByTestId('workout-menu-late-set')).toBeNull();
});

it('one more on the lift he is resting after: the rest still leads to the next lift', async () => {
  await open({ history: { 0: sets(BENCH, 60, [8, 5, 1]) }, exIdx: 0, phase: 'rest', restEndsAt: Date.now() + 60_000, restInitialSec: 90, pendingAdvance: true });
  await press('workout-menu-trigger');
  await press('workout-menu-late-set');
  await press('setrating-potrivit');
  expect(st().history[0]).toHaveLength(4);
  expect(screen.getByTestId('set-history-3')).toBeTruthy();
  await press('rest-skip');
  await act(async () => { await new Promise((r) => setTimeout(r, 1600)); });
  expect(st()).toMatchObject({ exIdx: 1, phase: 'logging' });
});
