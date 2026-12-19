// ══ WORKOUT SURFACES — PWA in-session cards missing natively ═══════════════
// The outlier-quarantine note (+ "A fost real" that re-feeds learning) and the
// opt-in calibration-set prompt (dp_active_probing_v1) render in the native
// coach rail exactly where the PWA shows them.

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
import { quarantineSet, isQuarantined, unquarantineSet } from '../../../../../src/engine/dp/logQuarantine.js';

const ENGINE = 'Wide-Grip Lat Pulldown';

function planWith(extra: Record<string, unknown> = {}): unknown {
  return {
    workoutTitle: 'Pull',
    sessionType: 'PULL',
    estimatedDuration: 45,
    exerciseCount: 1,
    volumeKg: 1200,
    intensityMod: 'normal',
    exercises: [
      { id: 'ex-1', name: 'Tractiuni la helcometru', engineName: ENGINE, sets: 3, targetKg: 60, targetReps: 10, restSec: 90, ...extra },
    ],
  };
}

let planSpy: jest.SpyInstance;

beforeEach(() => {
  useWorkoutStore.setState({
    phase: 'idle',
    sessionStart: null,
    pausedSnapshot: null,
    lastSession: null,
    exIdx: 0,
    history: {},
    sessionsHistory: [],
    sessionContext: null,
    sessionExercises: null,
    droppedExercises: {},
    deferredExercises: {},
    restEndsAt: null,
    pendingAdvance: false,
    liveRec: null,
  });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
});

afterEach(() => {
  planSpy.mockRestore();
  unquarantineSet(ENGINE, 111);
});

it('shows a quarantined set of the current lift and "A fost real" re-feeds it', async () => {
  planSpy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue(planWith() as never);
  quarantineSet(ENGINE, { ts: 111, w: 140, reps: 10, z: 4 });
  render(<Workout />);
  expect(await screen.findByTestId('quarantine-entry-111')).toBeTruthy();
  await act(async () => {});
  fireEvent.press(screen.getByTestId('quarantine-revert-111'));
  expect(isQuarantined(ENGINE, 111)).toBe(false);
  expect(screen.queryByTestId('quarantine-notice')).toBeNull();
});

it('offers the opt-in calibration set on the first set; accept shows the suggestion', async () => {
  planSpy = jest
    .spyOn(engineWrappers, 'getTodayWorkout')
    .mockResolvedValue(planWith({ activeProbe: { kg: 65, reps: 8, noteKind: 'calibration' } }) as never);
  render(<Workout />);
  expect(await screen.findByTestId('active-probe-prompt')).toBeTruthy();
  await act(async () => {});
  fireEvent.press(screen.getByTestId('active-probe-accept'));
  expect(screen.getByTestId('active-probe-suggested')).toBeTruthy();
});
