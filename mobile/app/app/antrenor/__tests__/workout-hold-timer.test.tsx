// A plank: start, hold, stop, and the seconds are in the field.
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));
jest.mock('../../../../lib/holdBuzz', () => ({ buzzHoldTarget: jest.fn(), buzzHoldTargetIn: jest.fn() }));

import Workout from '../workout';
import { buzzHoldTarget, buzzHoldTargetIn } from '../../../../lib/holdBuzz';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { DB } from '../../../../../src/db.js';

const plank = (targetSec: number) => ({ id: 'p', name: 'Plank', engineName: 'Plank', sets: 3, targetKg: 0, targetReps: 0, restSec: 60, isBodyweight: true, metricType: 'time', targetSec });
const press0 = { id: 'l', name: 'Leg Press', engineName: 'Leg Press', sets: 3, targetKg: 120, targetReps: 8, restSec: 90 };
let target = 40;
const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const press = async (id: string) => { fireEvent.press(screen.getByTestId(id)); await settle(); };
const seconds = () => screen.getByTestId('setlog-seconds-input').props.value;

let clock = 0;
const realNow = Date.now.bind(Date);
const pass = async (sec: number) => { clock += sec * 1000; await wait(300); };

let view: ReturnType<typeof render>;
async function show() {
  view = render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}
async function kill() {
  view.unmount();
  const disk = localStorage.getItem('wv2-workout-store')!;
  act(() => useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() }));
  localStorage.setItem('wv2-workout-store', disk);
  await act(async () => { await useWorkoutStore.persist.rehydrate(); });
}
async function open(sec = 40) {
  target = sec;
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 600_000, phase: 'logging' } as never);
  await show();
}

beforeEach(() => {
  clock = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clock);
  jest.mocked(buzzHoldTarget).mockClear();
  jest.mocked(buzzHoldTargetIn).mockClear();
  localStorage.removeItem('hold-timer');
  localStorage.removeItem('typed-set');
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve({
    workoutTitle: 'Core', sessionType: 'CORE', estimatedDuration: 20, exerciseCount: 2, volumeKg: 0, intensityMod: 'normal', exercises: [plank(target), press0],
  } as never));
});
afterEach(() => { jest.mocked(Date.now).mockRestore(); });

it('counts down to the target, then the whole hold; stop fills it in and the set is logged as held', async () => {
  await open();
  await press('hold-start');
  expect(buzzHoldTargetIn).toHaveBeenLastCalledWith(40);
  expect(screen.queryByTestId('setlog-tinta-log-btn')).toBeNull();
  await pass(28);
  expect(screen.getByTestId('hold-clock-seconds')).toHaveTextContent('12');
  expect(screen.getByTestId('hold-clock-label')).toHaveTextContent('seconds left');
  await pass(24);
  expect(screen.getByTestId('hold-clock-seconds')).toHaveTextContent('52');
  expect(screen.getByTestId('hold-clock-label')).toHaveTextContent('seconds held');
  await press('hold-stop');
  expect(buzzHoldTargetIn).toHaveBeenLastCalledWith(null);
  expect(seconds()).toBe('52');
  expect(st().history).toEqual({});
  await press('setlog-tinta-log-btn');
  await press('setrating-greu');
  expect(st().history[0]).toEqual([expect.objectContaining({ durationSec: 52, rating: 'greu' })]);
});

it('stopped early: what he held, and it can still be typed by hand', async () => {
  await open();
  await press('hold-start');
  await pass(23);
  await press('hold-stop');
  expect(seconds()).toBe('23');
  fireEvent.changeText(screen.getByTestId('setlog-seconds-input'), '30');
  await press('setlog-tinta-log-btn');
  await press('setrating-potrivit');
  expect(st().history[0]![0]!.durationSec).toBe(30);
});

it('one buzz at the target', async () => {
  await open(1);
  await press('hold-start');
  await wait(1200);
  expect(buzzHoldTarget).toHaveBeenCalledTimes(1);
  await wait(800);
  expect(buzzHoldTarget).toHaveBeenCalledTimes(1);
});

it('the app killed during the hold: the clock still runs from the same moment', async () => {
  await open();
  await press('hold-start');
  await kill();
  clock += 33_000;
  await show();
  await press('hold-stop');
  expect(Number(seconds())).toBeGreaterThanOrEqual(33);
  expect(Number(seconds())).toBeLessThan(36);
});

it('another lift: the clock is over, and a lift with reps has none', async () => {
  await open();
  await press('hold-start');
  act(() => st().advanceExercise(1));
  await settle();
  expect(screen.queryByTestId('hold-start')).toBeNull();
  expect(localStorage.getItem('hold-timer')).toBeNull();
  act(() => st().advanceExercise(0));
  await settle();
  expect(screen.queryByTestId('hold-clock')).toBeNull();
  expect(seconds()).toBe('40');
});
