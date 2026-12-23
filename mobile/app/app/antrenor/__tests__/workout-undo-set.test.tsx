// "Set 1 saved · Undo" on the real native screen: one tap and the session, the stored
// learning and the numbers on screen are what they were before the rating.
import { Keyboard } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

const mockWriteBeat = jest.fn((..._a: unknown[]) => Promise.resolve());
jest.mock('../../../../../src/react/lib/liveSession', () => ({
  ...jest.requireActual('../../../../../src/react/lib/liveSession'),
  readLive: () => Promise.resolve(null),
  writeBeat: (...a: unknown[]) => mockWriteBeat(...a),
}));
jest.mock('../../../../../src/react/lib/partner', () => ({
  ...jest.requireActual('../../../../../src/react/lib/partner'),
  partnerUid: () => 'me',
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

it('an assisted lift, where the kg is help: the set and what was learned from it are gone', async () => {
  const EN = 'Assisted Dip Machine';
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({ ...PLAN, exercises: [{ id: 'ex-1', name: EN, engineName: EN, sets: 3, targetKg: 35, targetReps: 8, restSec: 120 }] } as never);
  DB.set('logs', [3, 7, 10].map((d) => ({ ex: EN, w: 35, reps: 8, rpe: 8, ts: Date.now() - d * DAY, session: Date.now() - d * DAY, set: 1 })));
  render(<><Workout /><ToastViewport /></>);
  await screen.findByTestId('setlog-tinta-log-btn');
  await settle();
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  await settle();
  const before = whole();
  await rate('greu');
  const after = whole();
  expect(st().liveRec!.kg).toBeGreaterThan(35); // hard: more help on the next one
  fireEvent.press(screen.getByText('Undo'));
  await settle();
  expect(whole()).toEqual(before);
  fireEvent.press(screen.getByText('Put it back'));
  await settle();
  expect(whole()).toEqual(after);
});

it.each([['the host', 'me'], ['a guest', 'friend']])('live, %s: the friend is told the set is not done any more', async (_who, host) => {
  useWorkoutStore.setState({ liveSession: { host, startedAt: Date.now() } });
  render(<><Workout /><ToastViewport /></>);
  await screen.findByTestId('setlog-tinta-log-btn');
  await settle();
  const sent = () => mockWriteBeat.mock.calls.at(-1)![1];
  const first = sent();
  expect(first).toMatchObject({ setIdx: 0, restEndsAt: null });
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  await settle();
  await rate('potrivit');
  expect(sent()).toMatchObject({ setIdx: 1, restEndsAt: expect.any(Number) });
  fireEvent.press(screen.getByText('Undo'));
  await settle();
  expect(sent()).toEqual(first);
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

it('a double tap saves one set, never one with a rating he did not choose', async () => {
  render(<><Workout /><ToastViewport /></>);
  await screen.findByTestId('setlog-tinta-log-btn');
  await settle();
  const touch = (pageX: number, pageY: number) => fireEvent(screen.getByTestId('log-dock'), 'touchStart', { nativeEvent: { pageX, pageY } });
  // On "Set done": the ratings come up under the same finger.
  touch(180, 700);
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  touch(181, 702);
  fireEvent.press(screen.getByTestId('setrating-potrivit'));
  await settle();
  expect(st().history[0] ?? []).toHaveLength(0);
  // On a rating, while the phone is busy; moving to it at once is not held back.
  touch(60, 700);
  const easy = screen.getByTestId('setrating-usor');
  act(() => {
    fireEvent.press(easy);
    fireEvent.press(easy);
  });
  await settle();
  expect(st().history[0]).toEqual([expect.objectContaining({ rating: 'usor' })]);
  expect(screen.getByText('Undo')).toBeTruthy();
});

it('confirming a set puts the keyboard away', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  render(<Workout />);
  await screen.findByTestId('setlog-tinta-log-btn');
  await settle();
  fireEvent.changeText(screen.getByTestId('setlog-tinta-kg-input'), '62.5');
  expect(dismiss).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('setrating-potrivit')).toBeTruthy();
});
