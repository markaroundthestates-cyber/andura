// ══ POST-RPE — finalize parity with the PWA ═════════════════════════════════
// The saved session must match what PWA PostRpe writes: the finish-early intent
// skips the "log another today?" gate (it used to drop the partial session), a
// plan without a real title saves the generic fallback (Istoric derives the
// group from the logged sets), duration recovers from the earliest set when the
// start was lost, and no automatic copy goes to training friends.

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/post-rpe',
  useLocalSearchParams: () => mockParams,
  Redirect: () => null,
}));

jest.mock('../../../../../src/react/lib/partner', () => ({
  ...jest.requireActual('../../../../../src/react/lib/partner'),
  partnerEnabled: () => true,
  sendSessionToFriend: jest.fn(() => Promise.resolve(true)),
}));

import { router } from 'expo-router';
import PostRpe from '../post-rpe';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../../../../src/react/lib/scheduleAdapterAggregate';
import { sendSessionToFriend } from '../../../../../src/react/lib/partner';
import { DB } from '../../../../../src/db.js';
import { t } from '../../../../../src/i18n/index.js';

const SET = { kg: 60, reps: 10, rating: 'potrivit' as const, engineName: 'Wide-Grip Lat Pulldown', exerciseName: 'Tractiuni la helcometru' };

let planSpy: jest.SpyInstance;

function seed(over: Record<string, unknown> = {}): void {
  useWorkoutStore.setState({
    phase: 'logging',
    sessionStart: Date.now() - 30 * 60_000,
    history: { 0: [{ ...SET, timestamp: Date.now() - 20 * 60_000 }] },
    sessionsHistory: [],
    lastSession: null,
    lastRating: null,
    sessionContext: null,
    sessionEnergy: null,
    liveSession: null,
    sessionTrainWith: [],
    sessionExercises: null,
    performedExercises: {},
    ...over,
  });
}

async function saveWith(rating: 'usoara' | 'normala' | 'grea'): Promise<void> {
  render(<PostRpe />);
  fireEvent.press(screen.getByTestId(`post-rpe-rating-${rating}`));
  await act(async () => {
    fireEvent.press(screen.getByTestId('post-rpe-save'));
  });
}

beforeEach(() => {
  mockParams = {};
  (router.push as jest.Mock).mockClear();
  (sendSessionToFriend as jest.Mock).mockClear();
  DB.set('logs', []);
  planSpy = jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({
    workoutTitle: ENGINE_WORKOUT_TITLE_FALLBACK,
    sessionType: 'PULL',
    exercises: [],
  } as never);
});

afterEach(() => planSpy.mockRestore());

// Logged just now — "today" whatever the hour the suite runs.
const today = { title: 'x', meta: '', ts: Date.now(), sets: 3, durationMin: 30, volumeKg: 900, exercises: [] };

it('finish-early saves the partial session in one tap even with a session already logged today', async () => {
  mockParams = { finishEarly: '1' };
  seed({ sessionsHistory: [today] });
  await saveWith('normala');
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/app/antrenor/post-summary'));
  expect(screen.queryByTestId('post-rpe-already-logged')).toBeNull();
  expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(2);
});

it('a normal finish still asks "log another?" when a session is already logged today', async () => {
  seed({ sessionsHistory: [today] });
  await saveWith('normala');
  expect(await screen.findByTestId('post-rpe-already-logged')).toBeTruthy();
  expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(1);
});

it('saves the generic fallback title when the plan has none (not the plan session type)', async () => {
  seed();
  await saveWith('grea');
  await waitFor(() => expect(useWorkoutStore.getState().lastSession).not.toBeNull());
  expect(useWorkoutStore.getState().lastSession?.title).toBe(t('postRpe.fallbackTitle'));
});

it('recovers the duration from the earliest set when the session start was lost', async () => {
  seed({ sessionStart: null });
  await saveWith('normala');
  await waitFor(() => expect(useWorkoutStore.getState().lastSession).not.toBeNull());
  expect(useWorkoutStore.getState().lastSession?.durationMin).toBeGreaterThanOrEqual(19);
});

it('keeps who was in the live session on the saved one', async () => {
  seed({ liveSession: { host: 'f1', startedAt: 1, friends: ['f2'] } });
  await saveWith('normala');
  await waitFor(() => expect(useWorkoutStore.getState().lastSession?.liveWith).toEqual(['f1', 'f2']));
});

it('does not auto-send a copy of the session to training friends', async () => {
  seed({ sessionTrainWith: ['friend-uid'] });
  await saveWith('normala');
  await waitFor(() => expect(useWorkoutStore.getState().lastSession).not.toBeNull());
  expect(sendSessionToFriend).not.toHaveBeenCalled();
  expect(useWorkoutStore.getState().lastSession).not.toHaveProperty('liveWith');
});
