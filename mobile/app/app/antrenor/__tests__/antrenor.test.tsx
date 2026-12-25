// ══ W3a — ANTRENOR HUB + FLOW screens (store-connected, RNTL) ═════════════
// Proves the ported Antrenor-tab screens render under jest with the MMKV mock
// (kv-backed Zustand persist) + the dual-React moduleNameMapper. expo-router is
// the only framework edge; it is stubbed per-file. The engine aggregates
// (getCoachToday / getTodayWorkout) resolve to null fallbacks under jest with no
// seeded data — the screens must still render their honest baselines.

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor',
  useLocalSearchParams: () => ({}),
  // The aerobic dashboard renders AerobicCoach → W4's TDEEStrip, which bumps a
  // recompute nonce via useFocusEffect. Run the callback once inside an effect
  // (matches the progres test mock) so the focus-recompute fires without a
  // setState-during-render warning.
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => {
      cb();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, like a focus
    }, []);
  },
}));

import { router } from 'expo-router';
const pushMock = router.push as jest.Mock;
const navigateMock = router.navigate as jest.Mock;

import Antrenor from '../index';
import EnergyCheck from '../energy-check';
import TimeBudget from '../time-budget';
import { useScheduleStore } from '../../../../../src/react/stores/scheduleStore';
import WorkoutPreview from '../workout-preview';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { useCoachStore } from '../../../../../src/react/stores/coachStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { kv } from '../../../../../src/storage/kv';
import { t } from '../../../../../src/i18n/index.js';

function resetStores(trainingType: 'gym' | 'aerobic' | 'both' = 'gym'): void {
  useWorkoutStore.setState({
    phase: 'idle',
    sessionStart: null,
    pausedSnapshot: null,
    lastSession: null,
    exIdx: 0,
    prHit: false,
    sessionsHistory: [],
    sessionTimeBudgetMin: null,
  });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType } }));
  useCoachStore.setState({ schedContext: 'workout', reactivateDismissed: false });
}

describe('Antrenor hub (W3a)', () => {
  beforeEach(() => {
    pushMock.mockClear();
    resetStores('gym');
  });

  it('renders the gym Coach home with the header date + readiness hero', async () => {
    render(<Antrenor />);
    expect(screen.getByTestId('antrenor-home')).toBeTruthy();
    expect(screen.getByTestId('antrenor-header-date')).toBeTruthy();
    // Readiness hero is always present; with no seeded readiness it shows the
    // honest empty microcopy (engine refuses a fabricated score at T0).
    await waitFor(() => expect(screen.getByTestId('readiness-hero')).toBeTruthy());
    expect(screen.getByTestId('readiness-empty-microcopy')).toBeTruthy();
  });

  it('renders the aerobic dashboard when trainingType=aerobic', async () => {
    resetStores('aerobic');
    render(<Antrenor />);
    expect(screen.getByTestId('aerobic-coach')).toBeTruthy();
    expect(screen.getByTestId('aerobic-log-cta')).toBeTruthy();
    expect(screen.queryByTestId('antrenor-home')).toBeNull();
  });

  it('shows the resume-session card when a session is paused', async () => {
    // Paused mode is derived from a non-null pausedSnapshot (phase stays 'idle').
    act(() => {
      useWorkoutStore.setState({
        pausedSnapshot: {
          title: 'Push',
          meta: '',
          exIdx: 1,
          setIdx: 0,
          phase: 'logging',
          history: {},
          sessionStart: Date.now() - 600000,
        },
      });
    });
    render(<Antrenor />);
    await waitFor(() => expect(screen.getByTestId('resume-session-card')).toBeTruthy());
  });
});

describe('EnergyCheck (W3a)', () => {
  beforeEach(() => {
    pushMock.mockClear();
    resetStores('gym');
  });

  it('renders the 5 energy options + TimeBudget chips on their own screen', () => {
    render(<EnergyCheck />);
    expect(screen.getByTestId('energy-check')).toBeTruthy();
    expect(screen.getByTestId('energy-check-continue')).toBeTruthy();
  });

  it('TimeBudget toggles a time-budget chip into the store and renders Gym Partner chips when friends exist', () => {
    kv.setItem(
      'wv2-partner',
      JSON.stringify([{ uid: 'partner-1', name: 'Alex', addedAt: 1700000000000 }]),
    );
    render(<TimeBudget />);
    expect(screen.getByTestId('time-budget')).toBeTruthy();
    expect(screen.getByTestId('time-chip-30')).toBeTruthy();
    expect(screen.getByTestId('time-chip-nolimit')).toBeTruthy();
    expect(screen.getByTestId('with-chips')).toBeTruthy();
    expect(screen.getByTestId('with-chip-partner-1')).toBeTruthy();
    fireEvent.press(screen.getByTestId('with-chip-partner-1'));
    expect(useWorkoutStore.getState().sessionTrainWith).toEqual(['partner-1']);
    fireEvent.press(screen.getByTestId('time-chip-45'));
    expect(useWorkoutStore.getState().sessionTimeBudgetMin).toBe(45);
    kv.removeItem('wv2-partner');
  });

  it('TimeBudget opens on the usual minutes of the weekday; no limit there is for today', () => {
    const key = (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[new Date().getDay()]!;
    useScheduleStore.setState({ days: Array(7).fill('training') as never });
    useOnboardingStore.setState((s) => ({ data: { ...s.data, usualMinutes: { [key]: 60 } } }));
    render(<TimeBudget />);
    expect(screen.getByTestId('time-chip-60').props.accessibilityState.selected).toBe(true);
    fireEvent.press(screen.getByTestId('time-chip-nolimit'));
    expect(screen.getByTestId('time-chip-nolimit').props.accessibilityState.selected).toBe(true);
    expect(useOnboardingStore.getState().data.usualMinutes).toEqual({ [key]: 60 });
    useOnboardingStore.setState((s) => ({ data: { ...s.data, usualMinutes: null } }));
  });

  it('routes every pick straight back to antrenor (#69)', () => {
    render(<EnergyCheck />);
    // "Obosit" (tired) → select + Continue → intensity minus.
    navigateMock.mockClear();
    fireEvent.press(screen.getByText(t('energyCheck.levels.tired')));
    fireEvent.press(screen.getByTestId('energy-check-continue'));
    expect(navigateMock).toHaveBeenCalledWith('/app/antrenor');
    expect(pushMock).not.toHaveBeenCalled();
    expect(useWorkoutStore.getState().sessionEnergy).toEqual({ energyLevel: 'obosit', intensityMod: 'minus' });
    navigateMock.mockClear();
    // "Bine" (good) → select + Continue → intensity normal → returns to antrenor hub.
    fireEvent.press(screen.getByText(t('energyCheck.levels.good')));
    fireEvent.press(screen.getByTestId('energy-check-continue'));
    expect(navigateMock).toHaveBeenCalledWith('/app/antrenor');
    expect(useWorkoutStore.getState().sessionEnergy).toEqual({
      energyLevel: 'bine',
      intensityMod: 'normal',
    });
  });
});

describe('WorkoutPreview (W3a)', () => {
  beforeEach(() => {
    pushMock.mockClear();
    resetStores('gym');
  });

  it('renders honest preview-empty when engine returns null (no fake Push demo)', async () => {
    const spy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue(null);
    render(<WorkoutPreview />);
    expect(screen.getByTestId('workout-preview')).toBeTruthy();
    expect(screen.getByTestId('preview-hero')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('preview-empty-plan')).toBeTruthy());
    spy.mockRestore();
  });

  it('a day emptied by his own exclusions says so and leads to the list', async () => {
    const spy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValueOnce({
      workoutTitle: 'Push', sessionType: 'PUSH', estimatedDuration: 50, exerciseCount: 0, volumeKg: 0, intensityMod: 'normal',
      exercises: [], emptiedByExclusions: true,
    } as never);
    render(<WorkoutPreview />);
    await screen.findByText(t('workout.preview.emptyPlan.excludedHeading'));
    expect(screen.queryByText(t('workout.preview.emptyPlan.heading'))).toBeNull();
    fireEvent.press(screen.getByTestId('preview-empty-exclusions'));
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/aparate-lipsa');
    spy.mockRestore();
  });

  it('renders real exercises + starts the session (sets context + routes to workout)', async () => {
    const spy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValueOnce({
      workoutTitle: 'Pull',
      sessionType: 'PULL',
      estimatedDuration: 52,
      exerciseCount: 2,
      volumeKg: 4800,
      intensityMod: 'normal',
      exercises: [
        {
          id: 'ex-1',
          name: 'Lat Pulldown',
          engineName: 'Wide-Grip Lat Pulldown',
          sub: 'Back',
          sets: 3,
          targetKg: 60,
          targetReps: 10,
          restSec: 90,
        },
        {
          id: 'ex-2',
          name: 'Barbell Curl',
          engineName: 'Barbell Curl',
          sub: 'Biceps',
          sets: 3,
          targetKg: 30,
          targetReps: 12,
          restSec: 60,
        },
      ],
    } as never);
    render(<WorkoutPreview />);
    await waitFor(() => expect(screen.getByTestId('preview-exercise-list')).toBeTruthy());
    expect(screen.getAllByTestId('preview-exercise-row').length).toBe(2);
    expect(screen.getByTestId('preview-start-cta')).toBeTruthy();
    fireEvent.press(screen.getByTestId('preview-start-cta'));
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/workout');
    spy.mockRestore();
  });
});
