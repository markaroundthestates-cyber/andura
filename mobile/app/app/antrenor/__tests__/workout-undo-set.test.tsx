// "Set 1 saved · Undo" on the real native screen: one tap and the session, the stored
// learning and the numbers on screen are what they were before the rating.
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

import { router } from 'expo-router';
import Workout from '../workout';
import { ToastViewport } from '../../../../components/Toast';
import { toast } from '../../../../../src/react/lib/toast';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { SET_LEARNING_KEYS } from '../../../../../src/react/lib/setLearning';
import { DB } from '../../../../../src/db.js';

const DAY = 86_400_000;
const PLAN = {
  workoutTitle: 'Pull', sessionType: 'PULL', estimatedDuration: 45, exerciseCount: 1, volumeKg: 1200, intensityMod: 'normal',
  exercises: [{ id: 'ex-1', name: 'Tractiuni la helcometru', engineName: 'Wide-Grip Lat Pulldown', sets: 2, targetKg: 60, targetReps: 10, restSec: 90 }],
};
const st = () => useWorkoutStore.getState();
const whole = () => ({
  store: JSON.parse(JSON.stringify(st())),
  learned: Object.fromEntries(SET_LEARNING_KEYS.map((k) => [k, DB.get(k)])),
  logs: DB.get('logs'),
});
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
async function rate(rating: string) {
  fireEvent.press(screen.getByTestId(`setrating-${rating}`));
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) fireEvent.press(aa);
  await settle();
}

beforeEach(() => {
  toast.clear();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.replace).mockClear();
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', [3, 7, 10].map((d) => ({ ex: 'Wide-Grip Lat Pulldown', w: 57.5, reps: 10, rpe: 8, ts: Date.now() - d * DAY, session: Date.now() - d * DAY, set: 1 })));
  DB.set('session-bias', {});
  DB.set('dp-cal-factors', {});
  DB.set('dp-log-quarantine', {});
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve(PLAN as never));
});

it('one tap takes the set back whole; one more puts it back with its rest', async () => {
  render(<><Workout /><ToastViewport /></>);
  await screen.findByTestId('setlog-tinta-log-btn');
  await settle();
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  await settle();
  const before = whole();
  await rate('greu');
  const after = whole();
  expect(after.store).toMatchObject({ phase: 'rest' });
  expect(after.learned).not.toEqual(before.learned);
  fireEvent.press(screen.getByText('Undo'));
  await settle();
  expect(whole()).toEqual(before);
  expect(screen.getByTestId('setrating-greu')).toBeTruthy();
  fireEvent.press(screen.getByText('Put it back'));
  await settle();
  expect(whole()).toEqual(after);
});

it('the last set of the workout: back from the rating screen', async () => {
  const done = { kg: 60, reps: 10, rating: 'potrivit', timestamp: Date.now() - 200_000, engineName: 'Wide-Grip Lat Pulldown', exerciseName: 'Tractiuni la helcometru' };
  useWorkoutStore.setState({ sessionStart: Date.now() - 600_000, phase: 'logging', history: { 0: [done] }, setIdx: 1 } as never);
  render(<><Workout /><ToastViewport /></>);
  await screen.findByTestId('setlog-tinta-log-btn');
  await settle();
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  await settle();
  const before = whole();
  await rate('potrivit');
  expect(router.push).toHaveBeenCalledWith('/app/antrenor/post-rpe');
  fireEvent.press(screen.getByText('Undo'));
  await settle();
  expect(router.replace).toHaveBeenCalledWith('/app/antrenor/workout');
  expect(whole()).toEqual(before);
});
