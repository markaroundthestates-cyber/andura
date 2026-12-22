// ══ WORKOUT FLOW — data parity with the PWA (store + engine `logs`) ═════════
// Drives the real native Workout screen + PostRpe against the real workoutStore
// and DB, with only the plan (getTodayWorkout) stubbed. Proves the gym-critical
// writes are identical to the PWA: sets land in history with the ENGINE key,
// finishing writes sessionsHistory + lastSession (+ rating) + the durable engine
// `logs` rows keyed by engineName (never the RO display name), cancel writes
// nothing, and pause/resume keeps the logged sets.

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

import { router } from 'expo-router';
import Workout from '../workout';
import PostRpe from '../post-rpe';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { DB } from '../../../../../src/db.js';
import { t } from '../../../../../src/i18n/index.js';

const pushMock = router.push as jest.Mock;

const ENGINE = 'Wide-Grip Lat Pulldown';
const DISPLAY = 'Tractiuni la helcometru';

const PLAN = {
  workoutTitle: 'Pull',
  sessionType: 'PULL',
  estimatedDuration: 45,
  exerciseCount: 1,
  volumeKg: 1200,
  intensityMod: 'normal',
  exercises: [
    { id: 'ex-1', name: DISPLAY, engineName: ENGINE, sub: 'Spate', sets: 2, targetKg: 60, targetReps: 10, restSec: 90 },
  ],
};

type LogRow = { ex?: string; w?: number; reps?: string | number; calibration?: boolean; ts?: number };

// The plan the screens see. `null` after the workout simulates the midnight roll
// (rest day / no plan) at PostRpe — the save must not depend on it.
let planForCall: () => unknown = () => PLAN;

function resetStores(): void {
  useWorkoutStore.setState({
    phase: 'idle',
    sessionStart: null,
    pausedSnapshot: null,
    lastSession: null,
    exIdx: 0,
    setIdx: 0,
    history: {},
    prHit: false,
    prData: null,
    lastRating: null,
    streak: 0,
    lastStreakDate: null,
    sessionsHistory: [],
    sessionContext: null,
    sessionPlanOptions: null,
    sessionEnergy: null,
    sessionTimeBudgetMin: null,
    sessionTrainWith: [],
    liveSession: null,
    sessionExercises: null,
    performedExercises: {},
    droppedExercises: {},
    deferredExercises: {},
    restEndsAt: null,
    restInitialSec: 0,
    pendingAdvance: false,
    liveRec: null,
  });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
}

function seedPriorLogs(rows: LogRow[]): void {
  DB.set('logs', rows);
}

function engineLogs(): LogRow[] {
  return ((DB.get('logs') as LogRow[] | null) ?? []).filter(Boolean);
}

/** Tap "Logheaza setul", then the rating (clearing an AA-friction pause if it fires). */
async function logOneSet(rating: 'usor' | 'potrivit' | 'greu' = 'potrivit'): Promise<void> {
  await screen.findByTestId('setlog-tinta-log-btn');
  // Let the mount effects (session start, plan, count-up) settle first.
  await act(async () => {});
  fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
  fireEvent.press(await screen.findByTestId(`setrating-${rating}`));
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) fireEvent.press(aa);
}

async function finishOnPostRpe(rating: 'usoara' | 'normala' | 'grea'): Promise<void> {
  render(<PostRpe />);
  fireEvent.press(screen.getByTestId(`post-rpe-rating-${rating}`));
  await act(async () => {
    fireEvent.press(screen.getByTestId('post-rpe-save'));
  });
  await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/app/antrenor/post-summary'));
}

let planSpy: jest.SpyInstance;

beforeEach(() => {
  pushMock.mockClear();
  (router.replace as jest.Mock).mockClear();
  (router.navigate as jest.Mock).mockClear();
  resetStores();
  seedPriorLogs([]);
  planForCall = () => PLAN;
  planSpy = jest
    .spyOn(engineWrappers, 'getTodayWorkout')
    .mockImplementation(() => Promise.resolve(planForCall() as never));
});

afterEach(() => {
  planSpy.mockRestore();
});

describe('"Ocupat" with nothing left after this exercise', () => {
  it('opens the replacements instead of moving it behind finished work and straight back', async () => {
    const ex = (id: string, engineName: string) => ({ id, name: engineName, engineName, sub: '', sets: 1, targetKg: 40, targetReps: 10, restSec: 60 });
    planForCall = () => ({ ...PLAN, exerciseCount: 2, exercises: [ex('a', ENGINE), ex('b', 'Leg Extension')] });
    const start = Date.now() - 60_000;
    // The first exercise was skipped, the second is done, then the first was restored.
    useWorkoutStore.setState({
      phase: 'logging',
      sessionStart: start,
      exIdx: 0,
      history: { 1: [{ kg: 40, reps: 10, rating: 'potrivit', timestamp: start, engineName: 'Leg Extension' }] } as never,
    });
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    fireEvent.press(screen.getByTestId('wv2-ex-action-ocupat'));
    expect(await screen.findByTestId('swap-pick-sheet')).toBeTruthy();
    expect(useWorkoutStore.getState().deferredExercises).toEqual({});
  });
});

describe('an assisted lift in the workout', () => {
  it('its kg reads as help; the lift after it keeps plain kg', async () => {
    const ex = (engineName: string) => ({ id: engineName, name: engineName, engineName, sub: '', sets: 2, targetKg: 40, targetReps: 8, restSec: 60 });
    planForCall = () => ({ ...PLAN, exerciseCount: 2, exercises: [ex('Assisted Dip Machine'), ex('Leg Extension')] });
    render(<Workout />);
    expect((await screen.findByTestId('setlog-tinta-kg-input')).props.accessibilityLabel).toBe(t('setLog.kgHelp'));
    fireEvent.press(screen.getByTestId('wv2-ex-action-ocupat'));
    await act(async () => {});
    expect(screen.getByTestId('setlog-tinta-kg-input').props.accessibilityLabel).toBe('kg');
  });
});

describe('"Ocupat" on a cable station (founder 2026-12-22)', () => {
  const ex = (engineName: string) => ({ id: engineName, name: engineName, engineName, sub: '', sets: 2, targetKg: 20, targetReps: 10, restSec: 60 });
  const OVERHEAD = 'Cable Overhead Triceps Extension Rope';
  const KICKBACK = 'Cable Triceps Kickback Rope';
  const order = () => useWorkoutStore.getState().sessionExercises!.list.map((e) => e.engineName);
  async function busyOn(list: string[]): Promise<void> {
    planForCall = () => ({ ...PLAN, exerciseCount: list.length, exercises: list.map(ex) });
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    fireEvent.press(screen.getByTestId('wv2-ex-action-ocupat'));
    await act(async () => {});
  }

  it('the other triceps lift on the same pulley moves along, in order, and one tap is enough', async () => {
    await busyOn([OVERHEAD, KICKBACK, 'Pec Deck / Cable Fly', 'Leg Extension']);
    const o = order();
    expect(o[0]).toBe('Pec Deck / Cable Fly');
    expect(o.indexOf(KICKBACK)).toBe(o.indexOf(OVERHEAD) + 1);
    expect(Object.values(useWorkoutStore.getState().deferredExercises).map((e) => e.engineName).sort()).toEqual([OVERHEAD, KICKBACK].sort());
  });

  it('"Fa-l acum" straight away: pressed by mistake, the station does not count as busy', async () => {
    DB.set('dp-busy-pending', []);
    await busyOn([OVERHEAD, 'Pec Deck / Cable Fly', 'Leg Extension']);
    expect(DB.get('dp-busy-pending')).toMatchObject([{ station: 'pulley' }]);
    const slot = Object.keys(useWorkoutStore.getState().deferredExercises)[0];
    fireEvent.press(screen.getByTestId(`deferred-now-${slot}`));
    await act(async () => {});
    expect(DB.get('dp-busy-pending')).toEqual([]);
  });

  it('only busy-station work left: opens the replacements', async () => {
    await busyOn([OVERHEAD, KICKBACK]);
    expect(await screen.findByTestId('swap-pick-sheet')).toBeTruthy();
    expect(useWorkoutStore.getState().deferredExercises).toEqual({});
  });

  it('a pulldown and a cable row are two machines: the row stays next', async () => {
    await busyOn(['Lat Pulldown', 'Cable Row', 'Leg Extension']);
    expect(Object.values(useWorkoutStore.getState().deferredExercises).map((e) => e.engineName)).toEqual(['Lat Pulldown']);
  });
});

describe('Workout flow — log → finish → PostRpe (PWA data parity)', () => {
  it('2 sets + rating: sessionsHistory, lastSession.rating and engine logs keyed by engineName', async () => {
    const view = render(<Workout />);
    await logOneSet('potrivit');

    // Set 1 lands in history with the engine identity captured at log time.
    const set1 = useWorkoutStore.getState().history[0]?.[0];
    expect(set1).toMatchObject({ kg: 60, reps: 10, rating: 'potrivit', engineName: ENGINE, exerciseName: DISPLAY });
    expect(useWorkoutStore.getState().phase).toBe('rest');

    fireEvent.press(screen.getByTestId('rest-skip'));
    await logOneSet('greu');
    expect(useWorkoutStore.getState().history[0]).toHaveLength(2);
    // Last set of the last exercise → straight to post-rpe, no trailing rest.
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/post-rpe');
    view.unmount();

    // Midnight roll: PostRpe re-derives no plan — the save must still be keyed right.
    planForCall = () => null;
    await finishOnPostRpe('grea');

    const st = useWorkoutStore.getState();
    expect(st.sessionsHistory).toHaveLength(1);
    const saved = st.sessionsHistory[0]!;
    expect(saved.sets).toBe(2);
    expect(saved.exercises?.[0]).toMatchObject({ engineName: ENGINE, exerciseName: DISPLAY });
    expect(saved.exercises?.[0]?.sets).toHaveLength(2);
    expect(st.lastSession?.ts).toBe(saved.ts);
    expect(st.lastSession?.rating).toBe('grea');
    expect(st.lastRating).toBe('grea');
    // Session torn down.
    expect(st.sessionStart).toBeNull();
    expect(st.history).toEqual({});

    // Durable engine rows: under the ENGINE key, never the RO display name.
    const logs = engineLogs();
    expect(logs.filter((l) => l.ex === ENGINE)).toHaveLength(2);
    expect(logs.some((l) => l.ex === DISPLAY)).toBe(false);
  });

  it('correcting only the reps: the next set opens on the load the coach announces', async () => {
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    // Far too heavy on a first session: 3 reps instead of 10, hard.
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(screen.getByTestId('setlog-postlog-edit'));
    fireEvent.changeText(screen.getByTestId('reps-input'), '3');
    fireEvent.press(await screen.findByTestId('setrating-greu'));
    fireEvent.press(screen.getByTestId('rest-skip'));
    await screen.findByTestId('setlog-tinta-log-btn');
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(await screen.findByTestId('setrating-potrivit'));
    const aa = screen.queryByTestId('aa-friction-continue');
    if (aa) fireEvent.press(aa);
    const [first, second] = useWorkoutStore.getState().history[0]!;
    expect(first).toMatchObject({ kg: 60, reps: 3 });
    expect(second!.recKg).toBeLessThan(60);
    // The field used to stay on 60 under a "dropping to X kg" note.
    expect(second!.kg).toBe(second!.recKg);
  });

  it('a load changed and put back is untouched: the next set opens on the announced load (audit R5-067)', async () => {
    render(<Workout />);
    await screen.findByTestId('setlog-tinta-log-btn');
    await act(async () => {});
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(screen.getByTestId('setlog-postlog-edit'));
    fireEvent.changeText(screen.getByTestId('kg-input'), '65');
    fireEvent.changeText(screen.getByTestId('kg-input'), '60');
    fireEvent.press(await screen.findByTestId('setrating-greu'));
    fireEvent.press(screen.getByTestId('rest-skip'));
    await screen.findByTestId('setlog-tinta-log-btn');
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.press(await screen.findByTestId('setrating-potrivit'));
    const aa = screen.queryByTestId('aa-friction-continue');
    if (aa) fireEvent.press(aa);
    const second = useWorkoutStore.getState().history[0]![1]!;
    expect(second.recKg).toBeLessThan(60);
    expect(second.kg).toBe(second.recKg);
  });

  it('a cold-start set is a calibration level-set (stamped, no PR wall entry)', async () => {
    render(<Workout />);
    await logOneSet('potrivit');
    fireEvent.press(screen.getByTestId('rest-skip'));
    // Second set typed well above the first (no prior engine history).
    fireEvent.press(await screen.findByTestId('setlog-tinta-log-btn'));
    fireEvent.press(screen.getByTestId('setlog-postlog-edit'));
    fireEvent.changeText(screen.getByTestId('kg-input'), '70');
    fireEvent.press(screen.getByTestId('setrating-potrivit'));

    const sets = useWorkoutStore.getState().history[0]!;
    expect(sets).toHaveLength(2);
    expect(sets[0]!.calibration).toBe(true);
    expect(sets[1]).toMatchObject({ kg: 70, calibration: true });
    // Not a record: no durable PR flag for PostSummary / the PR wall.
    expect(useWorkoutStore.getState().prHit).toBe(false);
  });

  it('PR detection reads prior sessions: below the old best is no PR, above it is', async () => {
    const old = Date.now() - 3 * 86_400_000;
    seedPriorLogs([{ ex: ENGINE, w: 80, reps: '10', ts: old }]);
    const view = render(<Workout />);
    await logOneSet('potrivit');
    // 60 kg after an 80 kg history: not a record, and not a calibration set.
    expect(useWorkoutStore.getState().prHit).toBe(false);
    expect(useWorkoutStore.getState().history[0]![0]!.calibration).toBeUndefined();
    view.unmount();

    resetStores();
    seedPriorLogs([{ ex: ENGINE, w: 50, reps: '10', ts: old }]);
    render(<Workout />);
    await logOneSet('potrivit');
    const st = useWorkoutStore.getState();
    expect(st.prHit).toBe(true);
    expect(st.prData).toMatchObject({ exercise: DISPLAY, kg: 60 });
  });

  // Gym 2026-12-21 (APK 0.60, Sukuna): DB Hammer Curl 10 kg x 30 after a best of 12 x 19 is a
  // reps record (badged isPR) but the flash, and with it the skin scene, waited for a kg gain.
  it('a reps record (no kg gain) plays the PR flash, like the badge', async () => {
    const old = Date.now() - 3 * 86_400_000;
    seedPriorLogs([{ ex: ENGINE, w: 12, reps: '19', ts: old }]);
    planForCall = () => ({ ...PLAN, exercises: [{ ...PLAN.exercises[0]!, targetKg: 10, targetReps: 30 }] });
    render(<Workout />);
    await logOneSet('greu');
    expect(useWorkoutStore.getState().prData).toMatchObject({ type: 'reps', kg: 10 });
    expect(screen.getByTestId('pr-flash')).toBeTruthy();
    expect(screen.getByTestId('pr-flash-detail').props.children).not.toMatch(/\+-?\d/);
  });

  // Galaxy A13 (2026-12-19): every set re-parsed the whole stored log (0.23 MB on the
  // founder's account) for the PR check and the engine signals. Unchanged log → no parse.
  it('a set logged after the first never re-parses the unchanged stored log', async () => {
    const old = Date.now() - 3 * 86_400_000;
    seedPriorLogs([{ ex: ENGINE, w: 80, reps: '10', ts: old }, { ex: 'Leg Press', w: 120, reps: '12', ts: old - 1 }]);
    // 3 sets: set 2 is a mid-exercise set (the engine-signals + in-session path runs).
    planForCall = () => ({ ...PLAN, exercises: [{ ...PLAN.exercises[0]!, sets: 3 }] });
    render(<Workout />);
    await logOneSet('potrivit');
    fireEvent.press(screen.getByTestId('rest-skip'));
    const raw = localStorage.getItem('logs');
    const parse = jest.spyOn(JSON, 'parse');
    await logOneSet('greu');
    const logParses = parse.mock.calls.filter(([s]) => s === raw).length;
    parse.mockRestore();
    expect(useWorkoutStore.getState().history[0]).toHaveLength(2);
    expect(logParses).toBe(0);
  });
});

describe('Workout flow — fixing a set already logged', () => {
  it('empty reps: says why and stays open; nothing changes until it is valid', async () => {
    render(<Workout />);
    await logOneSet('potrivit');
    fireEvent.press(screen.getByTestId('rest-skip'));
    fireEvent.press(screen.getByTestId('set-history-0'));
    fireEvent.changeText(screen.getByTestId('edit-logged-set-reps'), '');
    fireEvent.press(screen.getByTestId('edit-logged-set-save'));
    expect(screen.getByTestId('edit-logged-set-error')).toHaveTextContent(t('setLog.repsError'));
    expect(useWorkoutStore.getState().history[0]![0]).toMatchObject({ kg: 60, reps: 10 });
    fireEvent.changeText(screen.getByTestId('edit-logged-set-reps'), '9');
    fireEvent.press(screen.getByTestId('edit-logged-set-save'));
    expect(useWorkoutStore.getState().history[0]![0]).toMatchObject({ kg: 60, reps: 9 });
    expect(screen.queryByTestId('edit-logged-set')).toBeNull();
  });
});

describe('Workout flow — deleting a set already logged', () => {
  it('asks first, then the set is gone from the session and from what finishing saves', async () => {
    planForCall = () => ({ ...PLAN, exercises: [{ ...PLAN.exercises[0]!, sets: 3 }] });
    render(<Workout />);
    await logOneSet('potrivit');
    fireEvent.press(screen.getByTestId('rest-skip'));
    await logOneSet('greu');
    fireEvent.press(screen.getByTestId('rest-skip'));
    fireEvent.press(screen.getByTestId('set-history-0'));
    fireEvent.press(screen.getByTestId('set-delete-cta'));
    expect(screen.getByTestId('set-delete-question')).toHaveTextContent(t('setDelete.question', { n: 1 }));
    fireEvent.press(screen.getByTestId('set-delete-keep'));
    expect(useWorkoutStore.getState().history[0]).toHaveLength(2);
    fireEvent.press(screen.getByTestId('set-delete-cta'));
    const accept = screen.getByTestId('set-delete-accept');
    expect(accept.props.accessibilityLabel).toBe(t('setDelete.ctaAria', { n: 1 }));
    fireEvent.press(accept);
    expect(useWorkoutStore.getState().history[0]!.map((s) => s.rating)).toEqual(['greu']);
    expect(screen.queryByTestId('edit-logged-set')).toBeNull();
    expect(screen.queryByTestId('set-history-1')).toBeNull();
  });
});

describe('Workout flow — cancel / pause / resume', () => {
  it('cancel (discard) writes nothing: no sessionsHistory, no engine logs, history cleared', async () => {
    render(<Workout />);
    await logOneSet('potrivit');
    expect(useWorkoutStore.getState().history[0]).toHaveLength(1);

    fireEvent.press(screen.getByTestId('workout-exit-trigger'));
    fireEvent.press(await screen.findByTestId('exit-discard'));

    const st = useWorkoutStore.getState();
    expect(st.sessionsHistory).toHaveLength(0);
    expect(st.lastSession).toBeNull();
    expect(st.history).toEqual({});
    expect(st.sessionStart).toBeNull();
    expect(engineLogs()).toHaveLength(0);
  });

  it('pause keeps the logged sets; resume continues the same session to a full save', async () => {
    const first = render(<Workout />);
    await logOneSet('potrivit');
    const startedAt = useWorkoutStore.getState().sessionStart;

    fireEvent.press(screen.getByTestId('workout-exit-trigger'));
    fireEvent.press(await screen.findByTestId('exit-pause'));
    first.unmount();

    let st = useWorkoutStore.getState();
    expect(st.sessionStart).toBeNull();
    expect(st.pausedSnapshot?.history[0]).toHaveLength(1);
    expect(st.pausedSnapshot?.sessionStart).toBe(startedAt);

    // The hub's "Continua" calls resumeSession() before routing back.
    act(() => {
      useWorkoutStore.getState().resumeSession();
    });
    render(<Workout />);
    await screen.findByTestId('rest-overlay');
    // Same session — the mount did NOT start a fresh one over it.
    expect(useWorkoutStore.getState().sessionStart).toBe(startedAt);
    expect(useWorkoutStore.getState().history[0]).toHaveLength(1);

    fireEvent.press(screen.getByTestId('rest-skip'));
    await logOneSet('potrivit');
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/post-rpe');

    await finishOnPostRpe('normala');
    st = useWorkoutStore.getState();
    expect(st.sessionsHistory).toHaveLength(1);
    expect(st.sessionsHistory[0]!.sets).toBe(2);
    expect(engineLogs().filter((l) => l.ex === ENGINE)).toHaveLength(2);
  });
});
