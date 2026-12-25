// ══ COACH HOME parity (RN) — gaps vs src/react/routes/screens/antrenor ══════
// Rest-day override opens the week editor (not a forced Start), the reactivate
// CTA honors "energy-check done today", the deload notice shows once per week,
// and CoachTodayCard renders the PWA duration band + week make-up note + passes
// the scheduled session type to ScheduleOverride.

import { AppState } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor',
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => {
      cb();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, like a focus
    }, []);
  },
}));

import { router } from 'expo-router';
import Antrenor from '../index';
import { CoachTodayCard } from '../../../../components/Antrenor/CoachTodayCard';
import { CoachRestCard } from '../../../../components/Antrenor/CoachRestCard';
import { DeloadWeekNotice, DELOAD_NOTICE_KEY } from '../../../../components/Antrenor/DeloadWeekNotice';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { useCoachStore } from '../../../../../src/react/stores/coachStore';
import { useScheduleStore, weekStartIso } from '../../../../../src/react/stores/scheduleStore';
import * as coachDirector from '../../../../../src/react/lib/coachDirectorAggregate';
import type { PlannedWorkoutOutput } from '../../../../../src/react/lib/engineWrappers';
import { groupForExerciseBig11 } from '../../../../../src/engine/muscleRecovery.js';
import { DB, tod } from '../../../../../src/db.js';
import { kv } from '../../../../../src/storage/kv';
import { ComposeSuperseded } from '../../../../../src/engine/composeSteps.js';
import { t } from '../../../../../src/i18n/index.js';
import * as Notifications from 'expo-notifications';
import { REST_NOTIF_ID } from '../../../../lib/restNotification';

const pushMock = router.push as jest.Mock;
const todayIdx = (new Date().getDay() + 6) % 7;

function baseWorkout(over: Partial<PlannedWorkoutOutput> = {}): PlannedWorkoutOutput {
  return {
    workoutTitle: 'Push',
    sessionType: 'PUSH',
    exerciseCount: 1,
    estimatedDuration: 38,
    intensityMod: 'normal',
    exercises: [],
    volumeKg: 0,
    warmup: null,
    ...over,
  } as PlannedWorkoutOutput;
}

function resetStores(): void {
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
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  useCoachStore.setState({ schedContext: 'workout', reactivateDismissed: false });
  DB.set('readiness', {});
}

// The plain classic look, kept behind classic_gym_look_v1 (the gym look: gymLook.test).
beforeEach(() => kv.setItem('_devFlags', JSON.stringify({ classic_gym_look_v1: false })));

describe('Coach home parity', () => {
  beforeEach(() => {
    pushMock.mockClear();
    resetStores();
  });

  it('rest-day override opens the week editor instead of starting a session', async () => {
    const days: ('training' | 'rest')[] = ['training', 'training', 'training', 'training', 'training', 'training', 'training'];
    days[todayIdx] = 'rest';
    useScheduleStore.setState({ days: days as never, editMode: false, weekStartISO: weekStartIso() });
    render(<Antrenor />);
    fireEvent.press(await screen.findByText(t('coachRest.overrideCta')));
    expect(useScheduleStore.getState().editMode).toBe(true);
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('calendar-edit-hint')).toBeTruthy();
    useScheduleStore.setState({ editMode: false });
  });

  it('reactivate start skips the energy-check once it is done today', async () => {
    DB.set('readiness', { [tod()]: 72 });
    useWorkoutStore.setState({
      lastSession: { ts: Date.now() - 20 * 86400000 } as never,
    });
    render(<Antrenor />);
    fireEvent.press(await screen.findByText(t('reactivate.startCta')));
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/time-budget');
  });

  it('reactivate start routes to the energy-check when not done today', async () => {
    useWorkoutStore.setState({
      lastSession: { ts: Date.now() - 20 * 86400000 } as never,
    });
    render(<Antrenor />);
    fireEvent.press(await screen.findByText(t('reactivate.startCta')));
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/energy-check');
  });

  it('resuming a session paused mid-rest re-arms the OS rest alert for the time left', async () => {
    const scheduleMock = Notifications.scheduleNotificationAsync as jest.Mock;
    scheduleMock.mockClear();
    useWorkoutStore.setState({
      pausedSnapshot: {
        title: 'Push',
        meta: 'ex 1',
        exIdx: 0,
        setIdx: 1,
        phase: 'rest',
        history: {},
        sessionStart: Date.now() - 15 * 60_000,
        restEndsAt: Date.now() + 40_000,
        restInitialSec: 90,
        pendingAdvance: false,
      } as never,
    });
    render(<Antrenor />);
    fireEvent.press(await screen.findByTestId('resume-session-resume'));
    expect(useWorkoutStore.getState().phase).toBe('rest');
    await waitFor(() => expect(scheduleMock).toHaveBeenCalledTimes(1));
    const req = scheduleMock.mock.calls[0][0];
    expect(req.identifier).toBe(REST_NOTIF_ID);
    expect(req.trigger.seconds).toBeGreaterThanOrEqual(39);
    expect(req.trigger.seconds).toBeLessThanOrEqual(40);
  });
});

describe('Coach home left open overnight', () => {
  it('coming back on another day composes that day again, without waiting for a sync', async () => {
    resetStores();
    const listeners: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, cb: (s: string) => void) => {
      listeners.push(cb);
      return { remove: jest.fn() };
    }) as never);
    const compose = jest.spyOn(coachDirector, 'getCoachToday');
    try {
      render(<Antrenor />);
      await act(async () => {});
      compose.mockClear();
      await act(async () => { listeners.forEach((cb) => cb('active')); });
      expect(compose).not.toHaveBeenCalled(); // same day: nothing to redo
      jest.useFakeTimers({ now: Date.now() + 86400000, doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'nextTick', 'queueMicrotask'] });
      await act(async () => { listeners.forEach((cb) => cb('active')); });
      expect(compose).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
      compose.mockRestore();
      spy.mockRestore();
    }
  });
});

describe('CoachTodayCard parity', () => {
  beforeEach(() => {
    pushMock.mockClear();
    resetStores();
  });

  it('shows the same +/-10 min band as the PWA (38 → 28-48 min)', () => {
    render(<CoachTodayCard onStart={() => {}} workout={baseWorkout({ estimatedDuration: 38 })} />);
    expect(screen.getByTestId('coach-today-duration').props.children).toBe(
      t('coachToday.durationRange', { lo: 28, hi: 48 }),
    );
  });

  it('floors the band at 0 like the PWA (no artificial 15 min floor)', () => {
    render(<CoachTodayCard onStart={() => {}} workout={baseWorkout({ estimatedDuration: 20 })} />);
    expect(screen.getByTestId('coach-today-duration').props.children).toBe(
      t('coachToday.durationRange', { lo: 10, hi: 30 }),
    );
  });

  it('renders the week make-up note for a group the plan trains', () => {
    const name = 'Flat DB Press';
    expect(groupForExerciseBig11(name)).toContain('piept');
    render(
      <CoachTodayCard
        onStart={() => {}}
        workout={baseWorkout({
          exercises: [{ name, engineName: name, sets: 3, targetReps: 8, targetKg: 60, restSec: 120 }] as never,
          weekMakeup: { added: { chest: 2 }, behind: {} } as never,
        })}
      />,
    );
    expect(screen.getByTestId('coach-week-makeup-note')).toBeTruthy();
    expect(
      screen.getByText(t('coachToday.weekMakeup.added', { groups: t('coachToday.weekMakeup.label.chest') })),
    ).toBeTruthy();
  });

  it('suppresses the make-up note on a deload day', () => {
    const name = 'Flat DB Press';
    render(
      <CoachTodayCard
        onStart={() => {}}
        workout={baseWorkout({
          exercises: [{ name, engineName: name, sets: 3, targetReps: 8, targetKg: 60, restSec: 120 }] as never,
          weekMakeup: { added: { chest: 2 }, behind: {} } as never,
          coachAdaptations: [{ kind: 'deload' }] as never,
        })}
      />,
    );
    expect(screen.queryByTestId('coach-week-makeup-note')).toBeNull();
  });

  it('passes the scheduled session type to ScheduleOverride', () => {
    render(<CoachTodayCard onStart={() => {}} workout={baseWorkout({ sessionType: 'PULL' })} />);
    fireEvent.press(screen.getByTestId('coach-today-override'));
    expect(pushMock).toHaveBeenCalledWith({
      pathname: '/app/antrenor/schedule-override',
      params: { scheduledSessionType: 'PULL' },
    });
  });
});

describe('CoachRestCard parity', () => {
  it('voices the readiness band label, not a raw score', () => {
    render(
      <CoachRestCard
        onLightSession={() => {}}
        onOverride={() => {}}
        restReason={{ fatiguedGroups: [], readinessScore: 72 } as never}
      />,
    );
    const label = t('coachEngine.readiness.labels.NORMAL');
    expect(screen.getByText(new RegExp(label))).toBeTruthy();
    expect(screen.queryByText(/\{label\}/)).toBeNull();
  });
});

describe('DeloadWeekNotice', () => {
  beforeEach(() => {
    kv.removeItem(DELOAD_NOTICE_KEY);
  });

  it('shows once per deload week and remembers the dismissal', async () => {
    const workout = baseWorkout({ intensityMod: 'minus', deloadPctDecrement: 12.5, deloadKind: 'scheduled' });
    const first = render(<DeloadWeekNotice workout={workout} />);
    await waitFor(() => expect(screen.getByTestId('deload-notice')).toBeTruthy());
    expect(screen.getByTestId('deload-notice-body').props.children).toBe(
      t('deloadNotice.bodyScheduled', { lighter: t('deloadNotice.lighter') }),
    );
    fireEvent.press(screen.getByTestId('deload-notice-ok'));
    expect(screen.queryByTestId('deload-notice')).toBeNull();
    expect(kv.getItem(DELOAD_NOTICE_KEY)).toBe(weekStartIso());
    first.unmount();
    render(<DeloadWeekNotice workout={workout} />);
    expect(screen.queryByTestId('deload-notice')).toBeNull();
  });

  it('stays hidden outside a deload', () => {
    render(<DeloadWeekNotice workout={baseWorkout()} />);
    expect(screen.queryByTestId('deload-notice')).toBeNull();
  });
});

describe('Aerobic class backward logging (PWA ClassDatePicker)', () => {
  // Imported lazily so the gym suites above keep their module graph unchanged.
  const { AerobicCoach } = require('../../../../components/Antrenor/AerobicCoach');
  const { aerobicTodayIso } = require('../../../../../src/react/stores/aerobicStore');

  it('clamps a future date to today and marks a past date as backdated', () => {
    render(<AerobicCoach />);
    fireEvent.press(screen.getByTestId('aerobic-log-cta'));
    const input = screen.getByTestId('aerobic-date-input');
    fireEvent(input, 'focus');
    fireEvent.changeText(input, '2999-01-01');
    fireEvent(input, 'blur');
    expect(screen.getByTestId('aerobic-date-input').props.value).toBe(aerobicTodayIso());
    expect(screen.getByTestId('aerobic-date-hint').props.children).toBe(t('antrenor.aerobic.dateTodayHint'));

    const past = aerobicTodayIso(new Date(Date.now() - 3 * 86400000));
    fireEvent(screen.getByTestId('aerobic-date-input'), 'focus');
    fireEvent.changeText(screen.getByTestId('aerobic-date-input'), past);
    fireEvent(screen.getByTestId('aerobic-date-input'), 'blur');
    expect(screen.getByTestId('aerobic-date-input').props.value).toBe(past);
    expect(screen.getByTestId('aerobic-date-hint').props.children).toBe(t('antrenor.aerobic.dateBackdatedHint'));
  });
});

describe('Coach first-frame snapshot', () => {
  const engineWrappersMod = require('../../../../../src/react/lib/coachDirectorAggregate');

  beforeEach(() => {
    pushMock.mockClear();
    resetStores();
    const days: ('training' | 'rest')[] = ['training', 'training', 'training', 'training', 'training', 'training', 'training'];
    useScheduleStore.setState({ days: days as never, editMode: false, weekStartISO: weekStartIso() });
  });
  afterEach(() => jest.restoreAllMocks());

  function coachOut(estimatedDuration: number) {
    return {
      readiness: null,
      fatigue: null,
      plannedWorkout: baseWorkout({ estimatedDuration }),
      isRestDay: false,
      patternsBanner: [],
      prWallRecent: [],
      alerts: [],
      restReason: null,
      source: 'engine',
    };
  }

  it('reuses the last plan only while the plan inputs are unchanged', async () => {
    const spy = jest.spyOn(engineWrappersMod, 'getCoachToday').mockResolvedValueOnce(coachOut(40));
    const first = render(<Antrenor />);
    await waitFor(() =>
      expect(screen.getByTestId('coach-today-duration').props.children).toBe(
        t('coachToday.durationRange', { lo: 30, hi: 50 }),
      ),
    );
    first.unmount();

    // Same inputs: the snapshot paints on the first frame while the recompute is pending.
    spy.mockImplementation(() => new Promise(() => {}));
    const second = render(<Antrenor />);
    expect(screen.getByTestId('coach-today-duration').props.children).toBe(
      t('coachToday.durationRange', { lo: 30, hi: 50 }),
    );
    second.unmount();

    // A plan input changed (today's energy-check): the stale plan is not shown.
    DB.set('readiness', { [tod()]: 55 });
    render(<Antrenor />);
    expect(screen.queryByTestId('coach-today-duration')?.props.children).not.toBe(
      t('coachToday.durationRange', { lo: 30, hi: 50 }),
    );
  });

  it('a plan composed across a state change is not kept as the plan for the new state', async () => {
    let finish: (v: unknown) => void = () => {};
    const spy = jest.spyOn(engineWrappersMod, 'getCoachToday').mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const first = render(<Antrenor />);
    // The compose yields: the energy check lands while it runs.
    DB.set('readiness', { [tod()]: 41 });
    await act(async () => finish(coachOut(40)));
    first.unmount();

    spy.mockImplementation(() => new Promise(() => {}));
    render(<Antrenor />);
    expect(screen.queryByTestId('coach-today-duration')?.props.children).not.toBe(
      t('coachToday.durationRange', { lo: 30, hi: 50 }),
    );
  });

  it('a sync mid-compose supersedes the running refresh, without an error banner', async () => {
    const finish: Array<{ run: { superseded: boolean }; ok: (v: unknown) => void; fail: (e: unknown) => void }> = [];
    jest.spyOn(engineWrappersMod, 'getCoachToday').mockImplementation((opts: unknown) =>
      new Promise((ok, fail) => { finish.push({ run: (opts as { run: { superseded: boolean } }).run, ok, fail }); }));
    let onSynced: () => void = () => {};
    jest.spyOn(window, 'addEventListener').mockImplementation(((name: string, cb: () => void) => {
      if (name === 'andura:synced') onSynced = cb;
    }) as never);
    render(<Antrenor />);
    await act(async () => onSynced());
    expect(finish.map((f) => f.run.superseded)).toEqual([true, false]);
    await act(async () => finish[0]!.fail(new ComposeSuperseded()));
    expect(screen.queryByTestId('antrenor-error-banner')).toBeNull();
    await act(async () => finish[1]!.ok(coachOut(40)));
    expect(screen.getByTestId('coach-today-duration').props.children).toBe(
      t('coachToday.durationRange', { lo: 30, hi: 50 }),
    );
  });
});
