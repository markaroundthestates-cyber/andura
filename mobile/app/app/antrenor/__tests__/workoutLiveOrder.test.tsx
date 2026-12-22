// ══ WORKOUT — the order follows the friend in a live session (native) ═══════
// Founder 2026-12-21, APK, live with Dan: he marked DB Hammer Curl busy to do Incline
// DB Curl first; Dan's phone kept Hammer Curl current and they logged each other's
// sets. On the native screen, a friend's "Ocupat" defers the same lift here and his
// "Fa-l acum" pulls it forward here — matched by the lift, not its exact name.

import { render, screen, act, waitFor, within } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout',
  useLocalSearchParams: () => ({}),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native');
    return <Text testID="redirect">{href}</Text>;
  },
}));

const mockReadLive = jest.fn();
jest.mock('../../../../../src/react/lib/liveSession', () => ({
  ...jest.requireActual('../../../../../src/react/lib/liveSession'),
  readLive: (...a: unknown[]) => mockReadLive(...a),
  writeBeat: jest.fn(() => Promise.resolve()),
  endLive: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../../../src/react/lib/partner', () => ({
  ...jest.requireActual('../../../../../src/react/lib/partner'),
  partnerUid: () => 'dan',
}));

import Workout from '../workout';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { toast } from '../../../../../src/react/lib/toast';
import { DB } from '../../../../../src/db.js';
import { setLocale } from '../../../../../src/i18n/index.js';

const EXERCISES = [
  { id: 'hammer-0', name: 'Ciocan', engineName: 'Hammer Curl', sets: 3, targetKg: 12, targetReps: 10, restSec: 90 },
  { id: 'incline-1', name: 'Flexii inclinat', engineName: 'Incline DB Curl', sets: 3, targetKg: 10, targetReps: 10, restSec: 90 },
  { id: 'push-2', name: 'Extensii triceps', engineName: 'Cable Triceps Pushdown Straight Bar', sets: 3, targetKg: 25, targetReps: 12, restSec: 60 },
];
const LAT = { id: 'lat-9', name: 'Helcometru', engineName: 'Lat Pulldown', sets: 3, targetKg: 50, targetReps: 10, restSec: 90 };
const PLAN = { workoutTitle: 'Arms', sessionType: 'ARMS', estimatedDuration: 40, exerciseCount: 3, volumeKg: 1000, intensityMod: 'normal', exercises: EXERCISES };

const hostBeat = (marks: Record<string, unknown>) => ({
  hostName: 'Daniel',
  endedAt: null,
  beats: { daniel: { name: 'Daniel', exName: 'Ciocan', engineName: 'DB Hammer Curl Standing', setIdx: 0, sets: 3, restEndsAt: null, joinedAt: 1, ts: Date.now(), ...marks } },
});

const onCurrent = (name: string): boolean => within(screen.getByTestId('wv2-exname')).queryByText(name) !== null;
let planSpy: jest.SpyInstance;

beforeEach(() => {
  mockReadLive.mockReset();
  setLocale('ro');
  toast.clear();
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  DB.set('logs', []);
  useWorkoutStore.setState({
    phase: 'idle', sessionStart: null, pausedSnapshot: null, lastSession: null, exIdx: 0, setIdx: 0, history: {},
    prHit: false, prData: null, sessionsHistory: [], sessionContext: null, sessionPlanOptions: null,
    sessionExercises: null, performedExercises: {}, droppedExercises: {}, deferredExercises: {}, refusalTriedByEx: {},
    restEndsAt: null, restInitialSec: 0, pendingAdvance: false, liveRec: null,
    liveSession: { host: 'daniel', startedAt: Date.now() },
  });
  planSpy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue(PLAN as never);
});

afterEach(() => {
  planSpy.mockRestore();
  useWorkoutStore.setState({ liveSession: null });
  toast.clear();
});

jest.setTimeout(20_000);

describe('Workout (native) — the order follows the friend', () => {
  it('his "Ocupat" on DB Hammer Curl Standing defers my Hammer Curl: Incline DB Curl is current here too', async () => {
    mockReadLive.mockResolvedValue(hostBeat({ busy: [{ engineName: 'DB Hammer Curl Standing', at: Date.now(), after: 'Incline DB Curl' }] }));
    render(<Workout />);
    await act(async () => {});
    await waitFor(() => expect(mockReadLive).toHaveBeenCalled(), { timeout: 5000 });
    await waitFor(() => expect(onCurrent('Flexii inclinat')).toBe(true), { timeout: 8000 });
    expect(useWorkoutStore.getState().sessionExercises?.list.map((e) => e.engineName)).toEqual(['Incline DB Curl', 'Hammer Curl', 'Cable Triceps Pushdown Straight Bar']);
  });

  it('his "Fa-l acum" pulls the same exercise forward here, with who', async () => {
    mockReadLive.mockResolvedValue(hostBeat({ now: [{ engineName: 'Pushdown', at: Date.now() }] }));
    render(<Workout />);
    await act(async () => {});
    await waitFor(() => expect(onCurrent('Extensii triceps')).toBe(true), { timeout: 5000 });
    expect(toast.getSnapshot().map((x) => x.message).join(' ')).toMatch(/Daniel face acum Extensii triceps/);
  });

  it('notes who is in the session with me', async () => {
    mockReadLive.mockResolvedValue(hostBeat({}));
    render(<Workout />);
    await act(async () => {});
    await waitFor(() => expect(useWorkoutStore.getState().liveSession?.friends).toEqual(['daniel']), { timeout: 5000 });
  });

  it('a mark landing after an exercise I do not have moves mine once, also after the app is killed; a new mark still works', async () => {
    const names = () => useWorkoutStore.getState().sessionExercises?.list.map((e) => e.engineName);
    const old = { engineName: 'Hammer Curl', at: Date.now(), after: 'Leg Press' };
    const once = ['Lat Pulldown', 'Incline DB Curl', 'Hammer Curl', 'Cable Triceps Pushdown Straight Bar'];
    planSpy.mockResolvedValue({ ...PLAN, exerciseCount: 4, exercises: [LAT, ...EXERCISES] } as never);
    mockReadLive.mockResolvedValue(hostBeat({ busy: [old] }));
    const view = render(<Workout />);
    await act(async () => {});
    await waitFor(() => expect(names()).toEqual(once), { timeout: 8000 });

    // The app dies: only what was persisted comes back.
    view.unmount();
    const disk = localStorage.getItem('wv2-workout-store')!;
    act(() => useWorkoutStore.getState().reset());
    localStorage.setItem('wv2-workout-store', disk);
    await act(async () => { await useWorkoutStore.persist.rehydrate(); });
    expect(names()).toEqual(once);
    const polls = mockReadLive.mock.calls.length;
    render(<Workout />);
    await waitFor(() => expect(mockReadLive.mock.calls.length).toBeGreaterThan(polls + 1), { timeout: 8000 });
    await act(async () => {});
    expect(names()).toEqual(once);

    mockReadLive.mockResolvedValue(hostBeat({ busy: [old, { ...old, at: old.at + 1 }] }));
    await waitFor(() => expect(names()).toEqual(['Lat Pulldown', 'Incline DB Curl', 'Cable Triceps Pushdown Straight Bar', 'Hammer Curl']), { timeout: 8000 });
  });
});
