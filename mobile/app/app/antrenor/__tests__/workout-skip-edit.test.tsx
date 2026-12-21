// Audit 12-21: a 0-rep set from the edit fields is not logged; skipping during the rest
// between exercises skips the NEXT exercise (the one the card shows), not the finished one.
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

const PLAN = {
  workoutTitle: 'Pull', sessionType: 'PULL', estimatedDuration: 45, exerciseCount: 2, volumeKg: 1200, intensityMod: 'normal',
  exercises: [
    { id: 'ex-1', name: 'A', engineName: 'Wide-Grip Lat Pulldown', sets: 1, targetKg: 60, targetReps: 10, restSec: 90 },
    { id: 'ex-2', name: 'B', engineName: 'Seated Cable Row', sets: 3, targetKg: 50, targetReps: 10, restSec: 90 },
  ],
};

beforeEach(() => {
  useWorkoutStore.setState({
    phase: 'idle', sessionStart: null, pausedSnapshot: null, lastSession: null, exIdx: 0, setIdx: 0, history: {},
    sessionsHistory: [], sessionContext: null, liveSession: null, sessionExercises: null, performedExercises: {},
    droppedExercises: {}, deferredExercises: {}, restEndsAt: null, restInitialSec: 0, pendingAdvance: false, liveRec: null,
  } as never);
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  DB.set('dp-exercise-pain', {});
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve(PLAN as never));
});

it('edit mode: a cleared reps field + a rating logs nothing', async () => {
  render(<Workout />);
  await screen.findByTestId('setlog-tinta-log-btn');
  await act(async () => {});
  // exIdx 1 (B, 3 sets) to have a non-last set
  act(() => useWorkoutStore.getState().advanceExercise(1));
  await act(async () => {});
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  fireEvent.press(screen.getByTestId('setlog-postlog-edit'));
  fireEvent.changeText(screen.getByTestId('reps-input'), '');
  expect(screen.getByTestId('reps-input-error')).toBeTruthy();
  fireEvent.press(screen.getByTestId('setrating-potrivit'));
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) fireEvent.press(aa);
  expect(useWorkoutStore.getState().history[1] ?? []).toHaveLength(0);
});

it('skip during the rest between exercises skips the next one, not the finished one', async () => {
  render(<Workout />);
  await screen.findByTestId('setlog-tinta-log-btn');
  await act(async () => {});
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  fireEvent.press(await screen.findByTestId('setrating-potrivit'));
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) fireEvent.press(aa);
  expect(useWorkoutStore.getState()).toMatchObject({ phase: 'rest', pendingAdvance: true });
  fireEvent.press(screen.getByTestId('workout-menu-trigger'));
  fireEvent.press(await screen.findByTestId('workout-menu-skip'));
  await act(async () => {});
  const pain = DB.get('dp-exercise-pain') as Record<string, unknown>;
  expect(Object.keys(pain)).toEqual(['Seated Cable Row']);
  expect(useWorkoutStore.getState().restEndsAt).toBeNull();
});
