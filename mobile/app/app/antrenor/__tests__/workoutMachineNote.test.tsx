// "Reglajele tale" on the native workout screen: written once, shown under the exercise.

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
import { setLocale } from '../../../../../src/i18n/index.js';

const row = (engineName: string, name: string, sets: number, restSec: number) =>
  ({ id: engineName, name, engineName, sets, targetReps: 10, targetKg: 40, restSec });
const LIST = [
  row('Flat Barbell Bench', 'Bench Press', 3, 180),
  row('Cable Curl', 'Cable Curl', 3, 60),
  row('Wide-Grip Lat Pulldown', 'Lat Pulldown', 3, 120),
  row('Tricep Pushdown', 'Tricep Pushdown', 3, 60),
];
const benchSet = { kg: 60, reps: 8, rating: 'potrivit' as const, engineName: 'Flat Barbell Bench', exerciseName: 'Bench Press', timestamp: Date.now() - 600_000 };

let planSpy: jest.SpyInstance;

beforeEach(() => {
  setLocale('ro');
  DB.set('logs', []);
  DB.set('dp-machine-notes', null);
  const start = Date.now() - 30 * 60_000;
  useWorkoutStore.setState({
    phase: 'logging', sessionStart: start, pausedSnapshot: null, lastSession: null, exIdx: 1, setIdx: 0,
    history: { 0: [benchSet, benchSet, benchSet] }, sessionsHistory: [], sessionContext: null, liveSession: null,
    sessionExercises: { sessionStart: start, list: LIST as never },
    performedExercises: {}, droppedExercises: {}, deferredExercises: {},
    restEndsAt: null, restInitialSec: 0, pendingAdvance: false, liveRec: null,
  });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  planSpy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({
    workoutTitle: 'Full', sessionType: 'FULL', estimatedDuration: 55, exerciseCount: 4, volumeKg: 5000, intensityMod: 'normal', exercises: LIST,
  } as never);
});

afterEach(() => {
  planSpy.mockRestore();
});

it('no note: nothing new on the screen; written, it is shown under the exercise, then removed', async () => {
  render(<Workout />);
  await act(async () => {});
  expect(screen.queryByTestId('wv2-machine-note')).toBeNull();
  expect(screen.queryByTestId('machine-note-edit')).toBeNull();
  fireEvent.press(screen.getByTestId('workout-demo-toggle'));
  fireEvent.press(screen.getByTestId('machine-note-edit'));
  fireEvent.changeText(screen.getByTestId('machine-note-input'), 'scaun 4, spatar 2');
  await act(async () => { fireEvent.press(screen.getByTestId('machine-note-save')); });
  expect(screen.getByTestId('wv2-machine-note')).toHaveTextContent('Reglaje: scaun 4, spatar 2');
  expect(screen.queryByTestId('machine-note-sheet')).toBeNull();
  fireEvent.press(screen.getByTestId('machine-note-edit'));
  await act(async () => { fireEvent.press(screen.getByTestId('machine-note-remove')); });
  expect(screen.queryByTestId('wv2-machine-note')).toBeNull();
});
