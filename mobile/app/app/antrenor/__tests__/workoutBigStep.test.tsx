// dp_big_step_one_set_v1 on the native workout: the set moving onto the new load stays there.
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

const EXERCISES = [
  { id: 'ex-1', name: 'Lat Pulldown', engineName: 'Lat Pulldown', sets: 3, targetKg: 66, targetReps: 8, restSec: 90,
    setTargets: [{ kg: 66, reps: 8 }, { kg: 66, reps: 7, hold: true }, { kg: 59, reps: 11 }] },
  { id: 'ex-2', name: 'Ramat cu gantera', engineName: 'One-Arm Dumbbell Row', sets: 2, targetKg: 24, targetReps: 10, restSec: 60 },
];
const PLAN = { workoutTitle: 'Pull', sessionType: 'PULL', estimatedDuration: 45, exerciseCount: 2, volumeKg: 1200, intensityMod: 'normal', exercises: EXERCISES };
let planSpy: jest.SpyInstance;

beforeEach(async () => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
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

const log = async (reps: string): Promise<void> => {
  fireEvent.changeText(screen.getByTestId('setlog-tinta-reps-input'), reps);
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  await act(async () => { fireEvent.press(screen.getByTestId('setrating-greu')); });
};
const next = (): { kg: number; reps: number } | null => useWorkoutStore.getState().liveRec as never;

it('66 x 7 of 8, hard: the second set still goes to 66', async () => {
  expect(value('setlog-tinta-kg-input')).toBe('66');
  await log('7');
  expect(next()).toMatchObject({ kg: 66, reps: 7 });
});

it('66 x 4: too heavy, the second set comes down', async () => {
  await log('4');
  expect(next()!.kg).toBeLessThan(66);
});
