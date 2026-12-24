// ══ WORKOUT REST / TRANSITION / RELAUNCH — survives backgrounding + app kill ═
// The rest and the next-exercise reveal live in the persisted workoutStore, so an
// app killed (or backgrounded) mid-rest must come back on the same timeline as
// the PWA: the countdown re-derives from the absolute end, an inter-exercise rest
// that expired while the app was dead still ADVANCES (never re-opens the finished
// lift for an extra set), a kill inside the transition splash still advances, and
// a cursor left on a finished lift moves on. The OS rest alert is scheduled on
// rest start and cancelled on skip.

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native');
    return <Text testID="redirect">{href}</Text>;
  },
}));

// The re-arm helper keeps its real contract (live rest with time left → schedule
// the seconds left) on top of the mocked schedule, so the asserts see the seconds.
jest.mock('../../../../lib/restNotification', () => {
  const scheduleRestEndNotification = jest.fn((_sec: number) => Promise.resolve());
  return {
    scheduleRestEndNotification,
    cancelRestEndNotification: jest.fn(() => Promise.resolve()),
    rescheduleRestFromStore: jest.fn((s: { phase: string; sessionStart: number | null; restEndsAt: number | null }) => {
      if (s.phase !== 'rest' || s.sessionStart === null || s.restEndsAt == null) return;
      const left = Math.ceil((s.restEndsAt - Date.now()) / 1000);
      if (left > 0) void scheduleRestEndNotification(left);
    }),
  };
});

import { router } from 'expo-router';
import Workout from '../workout';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { DB } from '../../../../../src/db.js';
import { scheduleRestEndNotification, cancelRestEndNotification } from '../../../../lib/restNotification';

const EXERCISES = [
  { id: 'ex-1', name: 'Tractiuni la helcometru', engineName: 'Wide-Grip Lat Pulldown', sets: 1, targetKg: 60, targetReps: 10, restSec: 90 },
  { id: 'ex-2', name: 'Ramat cu gantera', engineName: 'One-Arm Dumbbell Row', sets: 2, targetKg: 24, targetReps: 10, restSec: 60 },
];
const PLAN = {
  workoutTitle: 'Pull',
  sessionType: 'PULL',
  estimatedDuration: 45,
  exerciseCount: 2,
  volumeKg: 1200,
  intensityMod: 'normal',
  exercises: EXERCISES,
};
const SET = { kg: 60, reps: 10, rating: 'potrivit' as const, engineName: 'Wide-Grip Lat Pulldown', exerciseName: 'Tractiuni la helcometru', timestamp: Date.now() - 120_000 };

let planSpy: jest.SpyInstance;

function seedLiveSession(over: Partial<ReturnType<typeof useWorkoutStore.getState>>): number {
  const start = Date.now() - 20 * 60_000;
  useWorkoutStore.setState({
    phase: 'logging',
    sessionStart: start,
    pausedSnapshot: null,
    lastSession: null,
    exIdx: 0,
    setIdx: 0,
    history: {},
    prHit: false,
    prData: null,
    sessionsHistory: [],
    sessionContext: null,
    sessionPlanOptions: null,
    liveSession: null,
    sessionExercises: { sessionStart: start, list: EXERCISES as never },
    performedExercises: {},
    droppedExercises: {},
    deferredExercises: {},
    restEndsAt: null,
    restInitialSec: 0,
    pendingAdvance: false,
    liveRec: null,
    ...over,
  });
  return start;
}

beforeEach(() => {
  (router.push as jest.Mock).mockClear();
  (router.replace as jest.Mock).mockClear();
  (scheduleRestEndNotification as jest.Mock).mockClear();
  (cancelRestEndNotification as jest.Mock).mockClear();
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  planSpy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue(PLAN as never);
});

afterEach(() => {
  planSpy.mockRestore();
  jest.useRealTimers();
});

describe('Workout — resumed on a deload day', () => {
  it('shows the eased weight from the first frame, not the full one until the plan is composed', async () => {
    seedLiveSession({});
    planSpy.mockResolvedValue({ ...PLAN, intensityMod: 'minus', deloadPctDecrement: 12.5 } as never);
    const first = render(<Workout />);
    await act(async () => {});
    const kg = (): string => JSON.stringify(screen.getByTestId('setlog-tinta-kg').props.children);
    const eased = kg();
    expect(eased).not.toContain('60');
    first.unmount();
    planSpy.mockReturnValue(new Promise(() => {}) as never); // still composing
    render(<Workout />);
    expect(kg()).toBe(eased);
  });

  it('a body lift waits with its first plate, at the reps he does without it', async () => {
    const pullUp = { ...EXERCISES[0], name: 'Tractiuni', engineName: 'Pull-up', sets: 3, targetKg: 2.5, targetReps: 6, isBodyweight: true, lighterDay: { kg: 0, reps: 10 } };
    const start = seedLiveSession({});
    useWorkoutStore.setState({ sessionExercises: { sessionStart: start, list: [pullUp] as never } });
    planSpy.mockResolvedValue({ ...PLAN, exercises: [pullUp], intensityMod: 'minus', deloadPctDecrement: 12.5 } as never);
    render(<Workout />);
    await act(async () => {});
    expect(JSON.stringify(screen.getByTestId('setlog-tinta-reps').props.children)).toContain('10');
    expect(screen.queryByText(/2\.5/)).toBeNull();
  });
});

describe('Workout — a pain report mid-session', () => {
  it('lower back pain: the deadlift still waiting is gone on the way back to the session', async () => {
    const rdl = { ...EXERCISES[1], id: 'ex-rdl', name: 'Indreptari romanesti', engineName: 'Romanian Deadlift' };
    const start = seedLiveSession({ exIdx: 0 });
    useWorkoutStore.setState({ sessionExercises: { sessionStart: start, list: [EXERCISES[0], rdl] as never } });
    DB.set('pain-cdl', [{ type: 'pain', region: 'lombar', intensity: 3, ts: Date.now() }]);
    try {
      render(<Workout />);
      await act(async () => {});
      const list = useWorkoutStore.getState().sessionExercises!.list;
      expect(list[0]!.engineName).toBe('Wide-Grip Lat Pulldown');
      expect(list[1]!.engineName).not.toBe('Romanian Deadlift');
    } finally {
      DB.set('pain-cdl', []);
    }
  });
});

describe('Workout — pain on the lift he is in the middle of', () => {
  it('its logged sets stay and the screen moves on', async () => {
    const rdl = { ...EXERCISES[0], id: 'ex-rdl', name: 'Indreptari romanesti', engineName: 'Romanian Deadlift', sets: 3 };
    const done = [1, 2].map((n) => ({ ...SET, engineName: rdl.engineName, exerciseName: rdl.name, timestamp: Date.now() - n * 60_000 }));
    const start = seedLiveSession({ setIdx: 2, history: { 0: done } as never });
    useWorkoutStore.setState({ sessionExercises: { sessionStart: start, list: [rdl, EXERCISES[0]] as never } });
    DB.set('pain-cdl', [{ type: 'pain', region: 'lombar', intensity: 3, ts: Date.now() }]);
    try {
      render(<Workout />);
      await waitFor(() => expect(useWorkoutStore.getState().exIdx).toBe(1), { timeout: 4000 });
      expect(useWorkoutStore.getState().history[0]).toEqual(done);
      expect(useWorkoutStore.getState().sessionExercises!.list[0]).toMatchObject({ engineName: 'Romanian Deadlift', sets: 2 });
    } finally {
      DB.set('pain-cdl', []);
    }
  });
});

describe('Workout — rest + transition across remounts / app kill', () => {
  it('a remount mid-rest keeps the remaining time (does not resolve instantly)', async () => {
    seedLiveSession({
      phase: 'rest',
      history: { 0: [SET] },
      exIdx: 0,
      restEndsAt: Date.now() + 60_000,
      restInitialSec: 90,
      pendingAdvance: true,
    });
    render(<Workout />);
    await screen.findByTestId('rest-overlay');
    await act(async () => {});
    expect(useWorkoutStore.getState().phase).toBe('rest');
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    // The OS alert is re-armed for the time left, not the full rest.
    expect(scheduleRestEndNotification).toHaveBeenCalledTimes(1);
    const sec = (scheduleRestEndNotification as jest.Mock).mock.calls[0][0];
    expect(sec).toBeGreaterThanOrEqual(59);
    expect(sec).toBeLessThanOrEqual(60);
  });

  it('a session resumed mid-rest re-arms the OS alert when the workout reopens', async () => {
    const start = Date.now() - 20 * 60_000;
    seedLiveSession({
      phase: 'idle',
      sessionStart: null,
      pausedSnapshot: {
        title: 'Pull',
        meta: 'ex 1',
        exIdx: 0,
        setIdx: 0,
        phase: 'rest',
        history: { 0: [SET] },
        sessionStart: start,
        restEndsAt: Date.now() + 30_000,
        restInitialSec: 90,
        pendingAdvance: true,
      } as never,
    });
    act(() => {
      useWorkoutStore.getState().resumeSession();
    });
    render(<Workout />);
    await screen.findByTestId('rest-overlay');
    await act(async () => {});
    expect(scheduleRestEndNotification).toHaveBeenCalledTimes(1);
    const sec = (scheduleRestEndNotification as jest.Mock).mock.calls[0][0];
    expect(sec).toBeGreaterThanOrEqual(29);
    expect(sec).toBeLessThanOrEqual(30);
  });

  it('an inter-exercise rest that EXPIRED while the app was dead still advances to the next lift', async () => {
    jest.useFakeTimers();
    seedLiveSession({
      phase: 'rest',
      history: { 0: [SET] },
      exIdx: 0,
      restEndsAt: Date.now() - 5_000,
      restInitialSec: 90,
      pendingAdvance: true,
    });
    render(<Workout />);
    // First tick resolves the expired rest → reveal → advance.
    await act(async () => {
      jest.advanceTimersByTime(1_100);
    });
    expect(useWorkoutStore.getState().phase).toBe('transition');
    await act(async () => {
      jest.advanceTimersByTime(1_600);
    });
    const st = useWorkoutStore.getState();
    expect(st.exIdx).toBe(1);
    expect(st.phase).toBe('logging');
    // The finished lift was not re-opened for an extra set.
    expect(st.history[0]).toHaveLength(1);
    expect(screen.getByText('Ramat cu gantera')).toBeTruthy();
  });

  it('an app killed inside the transition splash still advances on relaunch', async () => {
    jest.useFakeTimers();
    seedLiveSession({ phase: 'transition', history: { 0: [SET] }, exIdx: 0 });
    render(<Workout />);
    await act(async () => {
      jest.advanceTimersByTime(1_600);
    });
    expect(useWorkoutStore.getState().exIdx).toBe(1);
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('a cursor left on a finished last lift (Back from the rating) goes to post-rpe, no extra set', async () => {
    seedLiveSession({
      phase: 'logging',
      exIdx: 1,
      history: {
        0: [SET],
        1: [
          { ...SET, kg: 24, engineName: 'One-Arm Dumbbell Row', exerciseName: 'Ramat cu gantera' },
          { ...SET, kg: 24, engineName: 'One-Arm Dumbbell Row', exerciseName: 'Ramat cu gantera' },
        ],
      },
    });
    render(<Workout />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/app/antrenor/post-rpe'));
  });

  it('restSec 0 skips the rest like the web: a mid-exercise set returns straight to logging', async () => {
    const zero = EXERCISES.map((e) => ({ ...e, restSec: 0 }));
    planSpy.mockResolvedValue({ ...PLAN, exercises: zero } as never);
    const start = seedLiveSession({ phase: 'logging', exIdx: 1, history: { 0: [SET] } });
    useWorkoutStore.setState({ sessionExercises: { sessionStart: start, list: zero as never } });
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(await screen.findByTestId('setrating-potrivit'));
    const aa = screen.queryByTestId('aa-friction-continue');
    if (aa) fireEvent.press(aa);
    await act(async () => {});

    const st = useWorkoutStore.getState();
    expect(st.phase).toBe('logging');
    expect(st.restEndsAt).toBeNull();
    expect(st.history[1]).toHaveLength(1);
    expect(screen.queryByTestId('rest-overlay')).toBeNull();
    expect(scheduleRestEndNotification).not.toHaveBeenCalled();
  });

  it('restSec 0 on the last set of a lift goes straight to the next-lift reveal', async () => {
    const zero = EXERCISES.map((e) => ({ ...e, restSec: 0 }));
    planSpy.mockResolvedValue({ ...PLAN, exercises: zero } as never);
    const start = seedLiveSession({ phase: 'logging', exIdx: 0, history: {} });
    useWorkoutStore.setState({ sessionExercises: { sessionStart: start, list: zero as never } });
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(await screen.findByTestId('setrating-potrivit'));
    const aa = screen.queryByTestId('aa-friction-continue');
    if (aa) fireEvent.press(aa);
    await act(async () => {});

    expect(useWorkoutStore.getState().phase).toBe('transition');
    expect(useWorkoutStore.getState().restEndsAt).toBeNull();
  });

  it('logging a set schedules the OS rest alert; skipping the rest cancels it', async () => {
    seedLiveSession({ phase: 'logging', exIdx: 1, history: { 0: [SET] } });
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(await screen.findByTestId('setrating-potrivit'));
    const aa = screen.queryByTestId('aa-friction-continue');
    if (aa) fireEvent.press(aa);

    expect(useWorkoutStore.getState().phase).toBe('rest');
    expect(scheduleRestEndNotification).toHaveBeenCalled();
    const persisted = useWorkoutStore.getState();
    expect(persisted.restEndsAt).not.toBeNull();
    expect(persisted.pendingAdvance).toBe(false);

    fireEvent.press(screen.getByTestId('rest-skip'));
    expect(cancelRestEndNotification).toHaveBeenCalled();
    expect(useWorkoutStore.getState().phase).toBe('logging');
    expect(useWorkoutStore.getState().restEndsAt).toBeNull();
  });

  it('a hard bodyweight set lowers the reps of the next one (dp_bodyweight_next_set_v1)', async () => {
    const ghr = { ...EXERCISES[1], id: 'ex-ghr', name: 'Glute-Ham Raise', engineName: 'Glute-Ham Raise', sets: 3, targetKg: 0, targetReps: 8, isBodyweight: true, bwFraction: 0.55 };
    const start = seedLiveSession({ exIdx: 1, history: { 0: [SET] } });
    useWorkoutStore.setState({ sessionExercises: { sessionStart: start, list: [EXERCISES[0], ghr] as never } });
    planSpy.mockResolvedValue({ ...PLAN, exercises: [EXERCISES[0], ghr] } as never);
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(await screen.findByTestId('setrating-greu'));
    expect(useWorkoutStore.getState().liveRec).toMatchObject({ kg: 0, reps: 7 });
  });

  // Every store write persists the whole store (~0.2 MB with the founder's history):
  // the rest and its phase go in ONE write each way — never a persisted 'rest' without
  // its end time, or an end time while still 'logging'.
  it('entering and leaving a rest persist the rest and the phase together', async () => {
    seedLiveSession({ phase: 'logging', exIdx: 1, history: { 0: [SET] } });
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    const persisted: Array<{ phase: string; restEndsAt: number | null }> = [];
    const real = localStorage.setItem.bind(localStorage);
    const spy = jest.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
      if (k === 'wv2-workout-store') persisted.push(JSON.parse(v).state);
      real(k, v);
    });
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(await screen.findByTestId('setrating-potrivit'));
    const aa = screen.queryByTestId('aa-friction-continue');
    if (aa) fireEvent.press(aa);
    expect(useWorkoutStore.getState().phase).toBe('rest');
    const beforeSkip = persisted.length;
    fireEvent.press(screen.getByTestId('rest-skip'));
    spy.mockRestore();
    expect(persisted.length - beforeSkip).toBe(1);
    expect(persisted.at(-1)).toMatchObject({ phase: 'logging', restEndsAt: null });
    expect(persisted.some((s) => s.phase === 'rest')).toBe(true);
    for (const s of persisted) expect(s.phase === 'rest').toBe(s.restEndsAt != null);
  });
});
