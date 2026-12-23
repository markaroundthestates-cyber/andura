// The native screen: a machine lost mid-exercise, a set corrected during the rest, the next lift skipped during it.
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

const EN = 'Incline Barbell Bench';
const ex = (id: string, engineName: string, targetKg: number, sets = 3) => ({ id, name: engineName, engineName, sets, targetKg, targetReps: 8, restSec: 90 });
const PLAN = {
  workoutTitle: 'Upper', sessionType: 'UPPER', estimatedDuration: 45, exerciseCount: 3, volumeKg: 1200, intensityMod: 'normal',
  exercises: [ex('a', EN, 60, 4), ex('b', 'Seated Cable Row', 50), ex('c', 'Leg Press', 120)],
};
const st = () => useWorkoutStore.getState();
const list = () => st().sessionExercises!.list;
const done = (n: number) => Array.from({ length: n }, (_, i) => ({ kg: 60, reps: 8, rating: 'potrivit', timestamp: Date.now() - (n - i) * 200_000, engineName: EN, exerciseName: EN }));
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const press = async (id: string) => { fireEvent.press(screen.getByTestId(id)); await settle(); };

async function open(state: Record<string, unknown>) {
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 1_200_000, phase: 'logging', ...state } as never);
  const view = render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
  return view;
}
/** The app dies and is opened again: only what was written comes back. */
async function kill(view: ReturnType<typeof render>) {
  view.unmount();
  const disk = localStorage.getItem('wv2-workout-store')!;
  act(() => useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() }));
  localStorage.setItem('wv2-workout-store', disk);
  await act(async () => { await useWorkoutStore.persist.rehydrate(); });
  render(<Workout />);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}

beforeEach(() => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  DB.set('dp-exercise-pain', {});
  DB.set('dp-busy-pending', []);
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(() => Promise.resolve(PLAN as never));
});

it('"Ocupat" after 1 of 4 sets: 3 on the replacement; back again: the lift, its set and 4 in all', async () => {
  await open({ history: { 0: done(1) } });
  await press('wv2-ex-action-ocupat');
  await press('swap-pick-row-0');
  expect(list()[0]!.engineName).not.toBe(EN);
  expect(list()[0]!.sets).toBe(3);
  await press('swap-back-to-original');
  expect(list()[0]).toMatchObject({ engineName: EN, sets: 4 });
  expect(st().history).toEqual({ 0: [expect.objectContaining({ kg: 60, engineName: EN })] });
});
it('the swap list never offers a lift planned today under its other name', async () => {
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({ ...PLAN, exercises: [ex('b', 'Cable Row', 50), ex('d', 'Lat Pulldown', 55)] } as never);
  await open({ history: {} });
  await press('wv2-ex-action-nuvreau');
  expect(screen.getAllByTestId(/^swap-pick-row-/).length).toBeGreaterThan(2);
  expect(screen.queryByText(/^(Wide-Grip )?Lat Pulldown$/)).toBeNull();
});
it('the swap list says the kg he last used, only on the lifts he has done', async () => {
  const session = Date.now() - 4 * 86_400_000;
  DB.set('logs', [22.5, 24].map((w, i) => ({ ex: 'Incline DB Press', w, reps: 9, rpe: 7.5, ts: session + i * 180_000, session, set: i + 1 })));
  await open({ history: {} });
  await press('wv2-ex-action-nuvreau');
  expect(screen.getAllByText(/Last time/)).toHaveLength(1);
  expect(screen.getByText(/Last time 24 kg\/hand/)).toBeTruthy();
});
it('swapped, then the app is killed: "Back to" is still there and brings the lift and its set back', async () => {
  const view = await open({ history: { 0: done(1) } });
  await press('wv2-ex-action-ocupat');
  await press('swap-pick-row-0');
  await kill(view);
  expect(screen.getByTestId('wv2-exname')).not.toHaveTextContent(EN);
  await press('swap-back-to-original');
  expect(list()[0]).toMatchObject({ engineName: EN, sets: 4 });
  expect(st().history).toEqual({ 0: [expect.objectContaining({ kg: 60, engineName: EN })] });
  // The next workout does not know it.
  act(() => { st().discardSession(); st().startSession(Date.now()); });
  await settle();
  expect(screen.queryByTestId('swap-back-to-original')).toBeNull();
});
it('a set corrected during the rest: new kg, reps and rating, and the next set follows', async () => {
  await open({ history: { 0: done(1) }, phase: 'rest', restEndsAt: Date.now() + 80_000, restInitialSec: 90 });
  const rest = st().restEndsAt;
  await press('set-history-0');
  expect(screen.queryByTestId('rest-overlay')).toBeNull();
  expect(screen.getByTestId('edit-logged-set-rest')).toBeTruthy();
  fireEvent.changeText(screen.getByTestId('edit-logged-set-kg'), '55');
  fireEvent.changeText(screen.getByTestId('edit-logged-set-reps'), '5');
  await press('edit-logged-set-rating-greu');
  await press('edit-logged-set-save');
  expect(st().history[0]).toEqual([expect.objectContaining({ kg: 55, reps: 5, rating: 'greu' })]);
  expect(st().liveRec).toMatchObject({ exIdx: 0, setIdx: 1, ex: EN });
  expect(st().liveRec!.kg < 60 || st().liveRec!.reps < 8).toBe(true);
  expect(st()).toMatchObject({ phase: 'rest', restEndsAt: rest });
  expect(screen.getByTestId('rest-overlay')).toBeTruthy();
});

it('the next lift skipped during the rest: the same rest, now for the one after it', async () => {
  const restEndsAt = Date.now() + 70_000;
  await open({ history: { 0: done(4) }, phase: 'rest', restEndsAt, restInitialSec: 90, pendingAdvance: true });
  await press('workout-menu-trigger');
  await press('workout-menu-skip');
  expect(Object.keys(DB.get('dp-exercise-pain') as object)).toEqual(['Seated Cable Row']);
  expect(st()).toMatchObject({ exIdx: 2, phase: 'rest', restEndsAt, pendingAdvance: false });
  expect(screen.getByTestId('rest-up-next')).toHaveTextContent(/Leg Press.*120 kg/);
  expect(screen.queryByTestId('rest-context-line')).toBeNull();
  await press('rest-skip');
  expect(st()).toMatchObject({ exIdx: 2, setIdx: 0, phase: 'logging' });
});
