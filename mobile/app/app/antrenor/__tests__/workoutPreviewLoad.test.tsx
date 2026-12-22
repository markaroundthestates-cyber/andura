// The native preview lists the kg the native session asks for (src/react/lib/sessionLoad)
// and the banner says what really happens to today's weights.
import { fireEvent, render, screen } from '@testing-library/react-native';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout-preview',
  useLocalSearchParams: () => mockParams,
  Redirect: () => null,
}));

import WorkoutPreview from '../workout-preview';
import { t } from '../../../../../src/i18n/index.js';
import { DB } from '../../../../../src/db.js';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';

function plan(extra: Record<string, unknown> = {}): never {
  return {
    workoutTitle: 'Pull',
    sessionType: 'PULL',
    estimatedDuration: 45,
    exerciseCount: 1,
    volumeKg: 1800,
    intensityMod: 'normal',
    exercises: [
      { id: 'ex-1', name: 'Tractiuni', engineName: 'Wide-Grip Lat Pulldown', sets: 3, targetKg: 60, targetReps: 10, restSec: 90 },
    ],
    ...extra,
  } as never;
}

async function show(params: Record<string, string>, extra?: Record<string, unknown>): Promise<boolean> {
  mockParams = params;
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue(plan(extra));
  render(<WorkoutPreview />);
  await screen.findByText(/45 min/);
  return screen.queryAllByText(/60 kg/).length > 0;
}

it('Start over a paused workout leaves its live session; back from the running one keeps it', async () => {
  const live = { host: 'daniel', startedAt: 123 };
  useWorkoutStore.setState({ liveSession: live, sessionStart: null, sessionTrainWith: [] });
  await show({});
  fireEvent.press(screen.getByTestId('preview-start-cta'));
  expect(useWorkoutStore.getState().liveSession).toBeNull();
  useWorkoutStore.setState({ liveSession: live, sessionStart: Date.now() });
  fireEvent.press(screen.getByTestId('preview-start-cta'));
  expect(useWorkoutStore.getState().liveSession).toEqual(live);
  useWorkoutStore.setState({ liveSession: null, sessionStart: null });
  screen.unmount();
});

it('deload week: lighter kg in the list', async () => {
  expect(await show({}, { intensityMod: 'minus', deloadPctDecrement: 12.5 })).toBe(false);
});

it('"Mai usor" lists lighter kg, a low-energy check keeps the plan kg', async () => {
  expect(await show({ overrideKind: 'easier', intensityMod: 'minus' })).toBe(false);
  screen.unmount();
  expect(await show({ intensityMod: 'minus' })).toBe(true);
});

it('"Mai usor" after a break (nothing left to lower) does not say the weights are lowered', async () => {
  DB.set('logs', [{ ex: 'Wide-Grip Lat Pulldown', w: 100, reps: 10, rpe: 7.5, ts: Date.now() - 30 * 864e5 }]);
  expect(await show({ overrideKind: 'easier', intensityMod: 'minus' })).toBe(true);
  expect(screen.queryByText(t('workout.preview.intensityBanner.minus'))).toBeNull();
  expect(screen.getByText(t('workout.preview.intensityBanner.minusSame'))).toBeTruthy();
  DB.set('logs', []);
});

it('the banner never promises other weights after an energy check', async () => {
  await show({ intensityMod: 'plus' });
  expect(screen.getByText(t('workout.preview.intensityBanner.energyHigh'))).toBeTruthy();
  screen.unmount();
  await show({}, { intensityMod: 'minus', deloadPctDecrement: 12.5 });
  expect(screen.getByText(t('workout.preview.intensityBanner.deload'))).toBeTruthy();
});

it('the lift proposal: yes saves the swap, no only goes quiet, never with friends picked', async () => {
  const liftProposal = { from: 'Overhead Triceps', to: 'Cable Overhead Triceps Extension Rope', reason: 'better' };
  DB.set('dp-lift-proposals', null);
  useWorkoutStore.setState({ sessionTrainWith: [] });
  // The lift it would replace is not in today's list: it waits, and is not counted as asked.
  await show({}, { liftProposal });
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
  screen.unmount();
  const exercises = [{ id: 'ex-1', name: 'Overhead Triceps', engineName: 'Overhead Triceps', sets: 3, targetKg: 60, targetReps: 10, restSec: 90 }];
  await show({}, { liftProposal, exercises });
  fireEvent.press(screen.getByTestId('preview-proposal-no'));
  expect(DB.get('dp-lift-proposals')).toMatchObject({ swaps: [], refusals: 1 });
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
  screen.unmount();
  await show({}, { liftProposal, exercises });
  fireEvent.press(screen.getByTestId('preview-proposal-yes'));
  expect(DB.get('dp-lift-proposals')).toMatchObject({ swaps: [{ from: liftProposal.from, to: liftProposal.to }] });
  screen.unmount();
  useWorkoutStore.setState({ sessionTrainWith: ['uid-friend'] as never });
  await show({}, { liftProposal, exercises });
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
  screen.unmount();
  useWorkoutStore.setState({ sessionTrainWith: [] });
});
