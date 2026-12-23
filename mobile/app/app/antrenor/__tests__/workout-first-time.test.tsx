// One line before the first set of a lift he never logged: he may go past the target if it is
// easy. Only where a failed rep costs nothing.
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

import Workout from '../workout';
import { SetLogInput } from '../../../../components/Workout/SetLogInput';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { DB } from '../../../../../src/db.js';
import { pinPain } from '../../../../../src/engine/dp/painMemory.js';
import { setLocale } from '../../../../../src/i18n/index.js';

const HINT = { ro: 'Prima data: daca e usor, continua pana mai poti 2.', en: 'First time: if easy, keep going until you have 2 left.' };
const ex = (engineName: string, targetKg: number, extra = {}) => ({ id: engineName, name: engineName, engineName, sets: 3, targetKg, targetReps: 10, restSec: 90, ...extra });
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const press = async (id: string) => { fireEvent.press(screen.getByTestId(id)); await settle(); };
const hint = () => screen.queryByTestId('setlog-first-time');

async function open(exercise: object, { intensityMod = 'normal', ...state }: Record<string, unknown> = {}): Promise<void> {
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({
    workoutTitle: 'Upper', sessionType: 'UPPER', estimatedDuration: 45, exerciseCount: 1, volumeKg: 1200, intensityMod, exercises: [exercise],
  } as never);
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 900_000, phase: 'logging', ...state } as never);
  render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
  expect(screen.getByTestId('log-dock')).toBeTruthy();
}

beforeEach(() => {
  localStorage.clear();
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  setLocale('ro');
});
afterAll(() => setLocale('en'));

it.each(['ro', 'en'] as const)('%s: shown before the first set, gone once it is rated', async (lang) => {
  setLocale(lang);
  await open(ex('Hammer Curl', 8));
  expect(hint()).toHaveTextContent(HINT[lang]);
  await press('setlog-tinta-log-btn');
  expect(hint()).toBeNull();
  await press('setrating-potrivit');
  await press('rest-skip');
  expect(screen.getByTestId('setlog-tinta-log-btn')).toBeTruthy();
  expect(hint()).toBeNull();
});

it('a lift he has logged does not get it', async () => {
  DB.set('logs', [{ ex: 'Hammer Curl', w: 8, reps: 10, rpe: 7.5, set: 1, ts: Date.now() - 5 * 86_400_000, session: Date.now() - 5 * 86_400_000 }]);
  await open(ex('Hammer Curl', 8));
  expect(hint()).toBeNull();
});

it.each([
  ['a bench press', ex('Flat DB Press', 14)],
  ['a leg press', ex('Leg Press', 80)],
  ['a lift outside the library', ex('My Own Machine', 20)],
  ['a timed lift', ex('Plank', 0, { isBodyweight: true, metricType: 'time', targetSec: 40, targetReps: 0 })],
  ['a bodyweight lift', ex('Push-up', 0, { isBodyweight: true })],
  ['an assisted lift', ex('Chin-Up Assisted Machine', 30)],
])('not on %s', async (_name, exercise) => {
  await open(exercise);
  expect(hint()).toBeNull();
});

it('not on a deload or lightened day', async () => {
  await open(ex('Hammer Curl', 8), { intensityMod: 'minus' });
  expect(hint()).toBeNull();
});

it('not with pain on the lift', async () => {
  pinPain('Hammer Curl', {});
  await open(ex('Hammer Curl', 8));
  expect(hint()).toBeNull();
});

it('not with the correction switched off', async () => {
  localStorage.setItem('_devFlags', JSON.stringify({ dp_first_set_fit_v1: false }));
  await open(ex('Hammer Curl', 8));
  expect(hint()).toBeNull();
});

it('the plate line keeps its place, and the two gaps give the hint its room', () => {
  const noop = () => {};
  const gaps = (props: object) => {
    const v = render(<SetLogInput kg={20} reps={10} onKgChange={noop} onRepsChange={noop} targetKg={20} targetReps={10} mode="tinta" onLog={noop} {...props} />);
    const at = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
    const target = at('setlog-tinta-target-display').marginBottom as number;
    const line = screen.queryByTestId('setlog-first-time') ? at('setlog-first-time') : null;
    const plate = screen.queryByTestId('setlog-plate-hint');
    const tiles = at('setlog-tinta-tiles').marginBottom as number;
    v.unmount();
    return { sum: target + tiles + (line ? Number(line.lineHeight) + Number(line.marginBottom) : 0), line: !!line, plate: !!plate };
  };
  const plain = gaps({});
  expect(gaps({ firstTimeHint: HINT.ro })).toEqual({ ...plain, line: true });
  expect(gaps({ firstTimeHint: HINT.ro, plateHint: 'Bara 20' })).toMatchObject({ line: false, plate: true });
});
