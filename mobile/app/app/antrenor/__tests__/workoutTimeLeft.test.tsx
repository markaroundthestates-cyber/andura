// "Plec in cateva minute" on the native workout screen: menu, preview, cut, undo.

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

import Workout from '../workout';
import { ToastViewport } from '../../../../components/Toast';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { toast } from '../../../../../src/react/lib/toast';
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
  toast.clear();
});

const kept = (): number[] => useWorkoutStore.getState().sessionExercises!.list.map((e) => e.sets);

it('cuts the session to 10 minutes and "Anuleaza" puts it back', async () => {
  render(<><Workout /><ToastViewport /></>);
  await act(async () => {});
  fireEvent.press(screen.getByTestId('workout-menu-trigger'));
  fireEvent.press(screen.getByTestId('workout-menu-leave-soon'));
  await waitFor(() => screen.getByTestId('time-left-sheet'));
  fireEvent.press(screen.getByTestId('time-left-10'));
  expect(screen.getByText('Raman: Lat Pulldown (3 seturi).')).toBeTruthy();
  expect(screen.getByText('Renunti la: Cable Curl, Tricep Pushdown.')).toBeTruthy();
  expect(kept()).toEqual([3, 3, 3, 3]);

  await act(async () => { fireEvent.press(screen.getByTestId('time-left-apply')); });
  expect(kept()).toEqual([3, 0, 3, 0]);
  expect(useWorkoutStore.getState().exIdx).toBe(2);
  expect(useWorkoutStore.getState().droppedExercises).toEqual({});

  await act(async () => { fireEvent.press(screen.getByText('Anuleaza')); });
  expect(kept()).toEqual([3, 3, 3, 3]);
  expect(useWorkoutStore.getState().exIdx).toBe(1);
});
