// "Done at 19:42" next to the workout clock (native screen).
import { render, screen, act } from '@testing-library/react-native';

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

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const names = ['Incline Barbell Bench', 'Seated Cable Row', 'Leg Press'];
const PLAN = {
  workoutTitle: 'Upper', sessionType: 'UPPER', estimatedDuration: 45, exerciseCount: 3, volumeKg: 1200, intensityMod: 'normal',
  exercises: names.map((name, i) => ({ id: `e${i}`, name, engineName: name, sets: 3, targetKg: 60, targetReps: 8, restSec: 90 })),
};
const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const set = (agoMin: number) => ({ kg: 60, reps: 8, rating: 'potrivit', timestamp: Date.now() - agoMin * MIN, engineName: names[0], exerciseName: names[0] });
const past = [2, 4, 6, 8, 10].map((d) => ({
  ts: Date.now() - d * DAY, title: 'Upper', durationMin: 40,
  exercises: names.map((exerciseName) => ({ exerciseName, engineName: exerciseName, sets: [1, 2, 3].map(() => ({ kg: 60, reps: 8, rating: 'potrivit' })) })),
}));
const minutesTo = () => {
  const [h, m] = String(screen.getByTestId('workout-finish').props.children.join('')).match(/(\d+):(\d\d)$/)!.slice(1).map(Number);
  const now = new Date();
  return ((h! * 60 + m!) - (now.getHours() * 60 + now.getMinutes()) + 1440) % 1440;
};

beforeEach(() => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve(PLAN as never));
});

it('shows after the first set, comes closer when a lift is skipped', async () => {
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 12 * MIN, phase: 'logging', sessionsHistory: past } as never);
  render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
  expect(screen.queryByTestId('workout-finish')).toBeNull();
  act(() => useWorkoutStore.setState({ history: { 0: [set(0)] } } as never));
  await settle();
  expect(screen.getByTestId('workout-progress')).toHaveTextContent(/Done.at.\d{1,2}:\d\d$/);
  const left = minutesTo();
  expect(left).toBeGreaterThan(15);
  expect(left).toBeLessThan(45);
  act(() => st().dropExercise(2, { id: 'e2', name: names[2]!, engineName: names[2]! }));
  await settle();
  expect(left - minutesTo()).toBeGreaterThanOrEqual(6);
});
