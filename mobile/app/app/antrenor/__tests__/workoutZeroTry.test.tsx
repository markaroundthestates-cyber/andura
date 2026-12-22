// dp_zero_reps_v1 on the native workout: 0 reps confirmed = the same set again, lighter, at once.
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
import { zeroTries, ZERO_TRIES_KEY } from '../../../../../src/engine/dp/zeroTry.js';

const EXERCISES = [
  { id: 'ex-1', name: 'Lat Pulldown', engineName: 'Lat Pulldown', sets: 3, targetKg: 60, targetReps: 10, restSec: 90 },
  { id: 'ex-2', name: 'Ramat cu gantera', engineName: 'One-Arm Dumbbell Row', sets: 2, targetKg: 24, targetReps: 10, restSec: 60 },
];
const PLAN = { workoutTitle: 'Pull', sessionType: 'PULL', estimatedDuration: 45, exerciseCount: 2, volumeKg: 1200, intensityMod: 'normal', exercises: EXERCISES };
let planSpy: jest.SpyInstance;

beforeEach(async () => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  DB.set(ZERO_TRIES_KEY, {});
  const start = Date.now() - 20 * 60_000;
  useWorkoutStore.setState({
    phase: 'logging', sessionStart: start, pausedSnapshot: null, exIdx: 0, setIdx: 0, history: {}, liveRec: null,
    sessionExercises: { sessionStart: start, list: EXERCISES as never }, performedExercises: {}, droppedExercises: {}, deferredExercises: {},
    restEndsAt: null, restInitialSec: 0, pendingAdvance: false,
  });
  planSpy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue(PLAN as never);
  render(<Workout />);
  await act(async () => {});
});
afterEach(() => planSpy.mockRestore());

const value = (id: string): string => screen.getByTestId(id).props.value;

it('60 kg x 0: no set, no rest, no rating; lighter at once, one tap to undo', () => {
  fireEvent.changeText(screen.getByTestId('setlog-tinta-reps-input'), '0');
  expect(value('setlog-tinta-reps-input')).toBe('0');
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  const kg = Number(value('setlog-tinta-kg-input'));
  expect(kg).toBeGreaterThanOrEqual(35);
  expect(kg).toBeLessThanOrEqual(45);
  expect(value('setlog-tinta-reps-input')).toBe('10');
  expect(screen.getByTestId('insession-adjust-notice')).toBeTruthy();
  expect(useWorkoutStore.getState().phase).toBe('logging');
  expect(useWorkoutStore.getState().history[0] ?? []).toEqual([]);
  expect(zeroTries('Lat Pulldown').map((z: { kg: number }) => z.kg)).toEqual([60]);

  fireEvent.press(screen.getByTestId('insession-adjust-notice-undo'));
  expect(value('setlog-tinta-kg-input')).toBe('60');
  expect(zeroTries('Lat Pulldown')).toEqual([]);
});

it('an emptied reps field is not a zero', () => {
  fireEvent.changeText(screen.getByTestId('setlog-tinta-reps-input'), '');
  expect(value('setlog-tinta-reps-input')).toBe('');
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  expect(zeroTries('Lat Pulldown')).toEqual([]);
  expect(screen.queryByTestId('insession-adjust-notice')).toBeNull();
});

it('0 on the lightest load offers the replacement list, easier lifts first', async () => {
  const start = Date.now() - 60_000;
  const plan = [{ ...EXERCISES[0], id: 'ex-o', name: 'Impins militar', engineName: 'OHP', targetKg: 20 }, EXERCISES[1]];
  planSpy.mockResolvedValue({ ...PLAN, exercises: plan } as never);
  screen.unmount();
  useWorkoutStore.setState({ sessionStart: start, sessionExercises: { sessionStart: start, list: plan as never }, liveRec: null });
  render(<Workout />);
  await act(async () => {});
  fireEvent.changeText(screen.getByTestId('setlog-tinta-reps-input'), '0');
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  expect(value('setlog-tinta-kg-input')).toBe('20');
  expect(screen.getByTestId('insession-adjust-notice-undo')).toBeTruthy();
  fireEvent.press(screen.getByTestId('insession-adjust-notice-easier'));
  expect(screen.getByTestId('swap-pick-row-0')).toHaveTextContent(/Impins umeri la aparat|Machine Shoulder Press/);
});
