// ══ DESKTOP FEED — unit tests ════════════════════════════════════════════
// Snapshot shape (contract Rainmeter/ANDURA_FEED.md v1) incl. missing data, no
// weight/uid/email leakage, token format, publish no-op anonymous/disabled,
// enable/disable REST sequence, launch throttle + nutrition debounce.
// firebase.js / auth.js / engine adapters mocked; stores are real.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const UID = 'kQ7vR2xYp9MzT4bN8cWd3LfH1sA6';
const DB_URL = 'https://fittracker-c34e8-default-rtdb.example.app';

const h = vi.hoisted(() => ({
  userPath: vi.fn<() => string | null>(),
  authState: vi.fn<() => { uid: string; email?: string } | null>(),
  idToken: vi.fn<() => Promise<string | null>>(),
  todayWorkout: vi.fn(),
  nutritionTargets: vi.fn(),
  readiness: vi.fn<() => number | null>(),
}));

vi.mock('../../../firebase.js', () => ({
  getUserPath: () => h.userPath(),
  FIREBASE_URL: 'https://fittracker-c34e8-default-rtdb.example.app',
}));
vi.mock('../../../auth.js', () => ({
  getAuthState: () => h.authState(),
  getIdToken: () => h.idToken(),
}));
vi.mock('../../lib/engineWrappers', () => ({
  getTodayWorkout: (...a: unknown[]) => h.todayWorkout(...a),
  getNutritionTargetsToday: (...a: unknown[]) => h.nutritionTargets(...a),
  getUserReadinessScore: () => h.readiness(),
  getLaggingSignal: () => null,
  getCalibrationMaturity: () => null,
  resolveSessionTitle: (st: string | null | undefined) => (st === 'PUSH' ? 'Push (piept si umeri)' : 'Antrenament'),
}));

import {
  buildDesktopFeed,
  publishDesktopFeed,
  publishDesktopFeedOnLaunch,
  scheduleDesktopFeedPublish,
  enableDesktopFeed,
  disableDesktopFeed,
  generateFeedToken,
  getDesktopFeedUrl,
  FEED_LAUNCH_THROTTLE_MS,
  FEED_NUTRITION_DEBOUNCE_MS,
} from '../../lib/desktopFeed';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useNutritionStore } from '../../stores/nutritionStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../lib/scheduleAdapterAggregate';
import { _resetI18nCache, setLocale } from '../../../i18n/index.js';

const TOKEN = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';
// Wed 2 Dec 2026 15:40 local.
const NOW = new Date(2026, 11, 2, 15, 40, 12).getTime();
const YESTERDAY_TS = new Date(2026, 11, 1, 19, 12, 47).getTime();
const MONDAY_TS = new Date(2026, 10, 30, 18, 5, 3).getTime();
const LAST_WEEK_TS = new Date(2026, 10, 27, 18, 31, 0).getTime();

function realisticPlan() {
  return {
    workoutTitle: ENGINE_WORKOUT_TITLE_FALLBACK,
    sessionType: 'PUSH',
    exerciseCount: 3,
    estimatedDuration: 63,
    intensityMod: 'normal',
    deloadKind: null,
    volumeKg: 9840,
    coachAdaptations: [],
    exercises: [
      { id: 'e1', name: 'Impins cu bara la piept', engineName: 'Flat DB Press', sets: 4, targetReps: 7, repsBand: '6-8', targetKg: 32.5, restSec: 150, recReason: { status: 'INCREASE', note: 'Usor data trecuta → urcam la 32.5 kg.' } },
      { id: 'e2', name: 'Ridicari laterale la cablu', engineName: 'Cable Lateral Raise', sets: 3, targetReps: 12, repsBand: '12-15', targetKg: 7.5, restSec: 75 },
      { id: 'e3', name: 'Flotari', engineName: 'Push-Up', sets: 3, targetReps: 15, targetKg: 0, restSec: 60, isBodyweight: true, bwFraction: 0.65 },
      { id: 'e4', name: 'Fara cheie engine', sets: 2, targetReps: 10, targetKg: 20, restSec: 60 },
    ],
  };
}

function seedHistory() {
  const yesterday = {
    title: 'Workout',
    meta: '22 seturi · 72 min · 14 236 kg',
    ts: YESTERDAY_TS,
    sets: 22,
    durationMin: 71.6,
    volumeKg: 14236.4,
    exercises: [
      {
        exerciseId: 'x1', exerciseName: 'Ramat cu bara', engineName: 'Barbell Row',
        sets: [
          { kg: 85, reps: 8, rating: 'potrivit', timestamp: YESTERDAY_TS - 3_000_000 },
          { kg: 92.5, reps: 6, rating: 'greu', timestamp: YESTERDAY_TS - 2_800_000, isPR: true, prType: 'weight' },
          { kg: 90, reps: 7, rating: 'greu', timestamp: YESTERDAY_TS - 2_600_000, isPR: true, prType: 'reps' },
        ],
      },
      {
        exerciseId: 'x2', exerciseName: 'Tractiuni la helcometru', engineName: 'Lat Pulldown',
        sets: [{ kg: 66, reps: 10, rating: 'potrivit', timestamp: YESTERDAY_TS - 2_000_000 }],
      },
    ],
  };
  const monday = { title: 'Workout', meta: '', ts: MONDAY_TS, sets: 19, durationMin: 64, volumeKg: 11870 };
  const lastWeek = { title: 'Workout', meta: '', ts: LAST_WEEK_TS, sets: 18, durationMin: 60, volumeKg: 10950 };
  useWorkoutStore.setState({
    sessionsHistory: [lastWeek, monday, yesterday] as never,
    lastSession: yesterday as never,
  });
}

function seedSignedIn() {
  h.userPath.mockReturnValue(`users/${UID}`);
  h.authState.mockReturnValue({ uid: UID, email: 'lifter.example@andura.test' });
  h.idToken.mockResolvedValue('id-token-abc');
}

function enableLocally() {
  localStorage.setItem('andura-desktop-feed', JSON.stringify({ uid: UID, token: TOKEN }));
}

function okJson(body: unknown) {
  return { ok: true, json: async () => body } as Response;
}

beforeEach(() => {
  localStorage.clear();
  _resetI18nCache();
  setLocale('ro');
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null } as never);
  useNutritionStore.getState().reset();
  useSettingsStore.getState().reset();
  useOnboardingStore.getState().reset();
  h.userPath.mockReset().mockReturnValue(null);
  h.authState.mockReset().mockReturnValue(null);
  h.idToken.mockReset().mockResolvedValue(null);
  h.todayWorkout.mockReset().mockResolvedValue(null);
  h.nutritionTargets.mockReset().mockResolvedValue({ kcalTarget: 2381, proteinTargetG: 173, fatG: 70, carbsG: 250, source: 'engine', confidence: 0.62 });
  h.readiness.mockReset().mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('generateFeedToken', () => {
  it('is 32 lowercase hex chars and random', () => {
    const a = generateFeedToken();
    const b = generateFeedToken();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(b).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });
});

describe('buildDesktopFeed', () => {
  it('builds the full contract shape from a realistic day', async () => {
    seedSignedIn();
    seedHistory();
    h.todayWorkout.mockResolvedValue(realisticPlan());
    h.readiness.mockReturnValue(71.6);
    useNutritionStore.getState().setDailyKcal('2026-12-02', 1265);
    useNutritionStore.getState().setDailyProtein('2026-12-02', 94);
    useSettingsStore.setState({ notificationsEnabled: true, notificationTime: '17:30' });
    useOnboardingStore.setState((s) => ({ data: { ...s.data, frequency: '4', weight: 86.5 } }) as never);

    const feed = await buildDesktopFeed(NOW);

    expect(feed.v).toBe(1);
    expect(feed.ts).toBe(NOW);
    expect(feed.lang).toBe('ro');
    expect(feed.today).toMatchObject({
      date: '2026-12-02',
      planned: true,
      done: false,
      title: 'Push (piept si umeri)',
      estMin: 63,
      remindAt: '17:30',
    });
    expect(feed.today?.groups).toEqual(['Chest', 'Shoulders']);
    expect(feed.today?.exercises).toEqual([
      { name: 'Flat DB Press', sets: 4, reps: '6-8', kg: 32.5 },
      { name: 'Cable Lateral Raise', sets: 3, reps: '12-15', kg: 7.5 },
      { name: 'Push-Up', sets: 3, reps: '15' },
    ]);
    expect(feed.today?.coach).toEqual(['Flat DB Press: Usor data trecuta → urcam la 32.5 kg.']);
    expect(feed.last).toEqual({
      id: String(YESTERDAY_TS),
      date: '2026-12-01',
      title: expect.any(String),
      durationMin: 72,
      sets: 22,
      volumeKg: 14236,
      prs: [{ name: 'Barbell Row', kg: 92.5, reps: 6, kind: 'weight' }],
    });
    expect(feed.week).toEqual({ done: 2, planned: 4 });
    expect(feed.nutrition).toMatchObject({ protein: 173, loggedKcal: 1265, loggedProtein: 94 });
    expect(typeof feed.nutrition?.kcal).toBe('number');
    expect(feed.recovery).toEqual({ score: 72, deload: false });
  });

  it('never leaks body weight, uid or email', async () => {
    seedSignedIn();
    seedHistory();
    h.todayWorkout.mockResolvedValue(realisticPlan());
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 86.5 } }) as never);
    const json = JSON.stringify(await buildDesktopFeed(NOW));
    expect(json).not.toContain(UID);
    expect(json).not.toContain('lifter.example');
    expect(json).not.toContain('86.5');
    // No such KEY anywhere (the PR kind value 'weight' is allowed — it is a PR type).
    expect(json).not.toMatch(/"(weight|weightKg|bodyweight|bodyWeight|email|uid)":/);
    // RO display names stay out — canonical engine names only.
    expect(json).not.toContain('Impins cu bara');
    expect(json).not.toContain('Fara cheie engine');
  });

  it('missing data → only v/ts + honest empty blocks, never throws', async () => {
    h.nutritionTargets.mockRejectedValue(new Error('engine down'));
    h.todayWorkout.mockRejectedValue(new Error('pipeline halt'));
    useSettingsStore.setState({ notificationsEnabled: false });
    const feed = await buildDesktopFeed(NOW);
    expect(feed.v).toBe(1);
    expect(feed.ts).toBe(NOW);
    expect(feed.today).toEqual({ date: '2026-12-02', planned: false, done: false });
    expect(feed.last).toBeUndefined();
    expect(feed.nutrition).toBeUndefined();
    expect(feed.recovery).toBeUndefined();
    expect(feed.week).toEqual({ done: 0 });
  });

  it('rest day after a session today: planned false, done true; no reminder when notifications off', async () => {
    useWorkoutStore.setState({ sessionsHistory: [{ title: 'Workout', meta: '', ts: NOW - 2 * 3_600_000, sets: 17 }] as never });
    useSettingsStore.setState({ notificationsEnabled: false });
    const feed = await buildDesktopFeed(NOW);
    expect(feed.today).toEqual({ date: '2026-12-02', planned: false, done: true });
    expect(feed.last?.prs).toEqual([]);
  });

  it('EN app language drops the RO-only engine progression notes', async () => {
    setLocale('en');
    h.todayWorkout.mockResolvedValue(realisticPlan());
    const feed = await buildDesktopFeed(NOW);
    expect(feed.lang).toBe('en');
    expect(feed.today?.coach).toBeUndefined();
  });

  it('active deload is reported on recovery', async () => {
    h.todayWorkout.mockResolvedValue({ ...realisticPlan(), deloadKind: 'scheduled' });
    h.readiness.mockReturnValue(58.2);
    const feed = await buildDesktopFeed(NOW);
    expect(feed.recovery).toEqual({ score: 58, deload: true });
  });
});

describe('publishDesktopFeed', () => {
  it('no-op when anonymous', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    enableLocally();
    expect(await publishDesktopFeed()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('no-op when signed in but the feed is disabled', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await publishDesktopFeed()).toBe(false);
    expect(getDesktopFeedUrl()).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('ignores a cached token that belongs to another account', async () => {
    seedSignedIn();
    localStorage.setItem('andura-desktop-feed', JSON.stringify({ uid: 'someoneElse', token: TOKEN }));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await publishDesktopFeed()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('authenticated PUT to feeds/<token>.json when enabled', async () => {
    seedSignedIn();
    enableLocally();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okJson(null));
    expect(await publishDesktopFeed()).toBe(true);
    // The metabolic opt-in is read from the account first (D178), then the feed PUT.
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]![0])).toBe(`${DB_URL}/users/${UID}/feedMetabolic.json?auth=id-token-abc`);
    const [url, init] = fetchSpy.mock.calls[1]!;
    expect(url).toBe(`${DB_URL}/feeds/${TOKEN}.json?auth=id-token-abc`);
    expect((init as RequestInit).method).toBe('PUT');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.v).toBe(1);
    expect(typeof body.ts).toBe('number');
    expect(getDesktopFeedUrl()).toBe(`${DB_URL}/feeds/${TOKEN}.json`);
  });

  it('never throws on network failure', async () => {
    seedSignedIn();
    enableLocally();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(publishDesktopFeed()).resolves.toBe(false);
  });
});

describe('enable / disable', () => {
  it('enable generates a token, claims it, stores it at users/<uid>/feedToken BEFORE writing the feed', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) =>
      okJson((init as RequestInit | undefined)?.method === 'GET' ? null : null),
    );
    const url = await enableDesktopFeed();
    expect(url).toMatch(new RegExp(`^${DB_URL}/feeds/[0-9a-f]{32}\\.json$`));
    const calls = fetchSpy.mock.calls.map(([u, i]) => `${(i as RequestInit).method} ${String(u).split('?')[0]}`);
    const token = url!.match(/feeds\/([0-9a-f]{32})/)![1];
    expect(calls).toEqual([
      `GET ${DB_URL}/users/${UID}/feedToken.json`,
      `PUT ${DB_URL}/feedOwners/${token}.json`,
      `PUT ${DB_URL}/users/${UID}/feedToken.json`,
      `GET ${DB_URL}/users/${UID}/feedMetabolic.json`,
      `PUT ${DB_URL}/feeds/${token}.json`,
    ]);
    expect(JSON.parse((fetchSpy.mock.calls[1]![1] as RequestInit).body as string)).toBe(UID);
    expect(JSON.parse((fetchSpy.mock.calls[2]![1] as RequestInit).body as string)).toBe(token);
  });

  it('enable reuses the token another device already stored', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) =>
      okJson((init as RequestInit).method === 'GET' ? TOKEN : null),
    );
    expect(await enableDesktopFeed()).toBe(`${DB_URL}/feeds/${TOKEN}.json`);
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes('feedToken')).length).toBe(1); // only the GET
  });

  it('enable returns null when the claim is refused — no token stored (Codex audit 12-15)', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) =>
      String(u).includes('/feedOwners/')
        ? ({ ok: false, status: 401, json: async () => null } as Response)
        : okJson((init as RequestInit).method === 'GET' ? null : null),
    );
    expect(await enableDesktopFeed()).toBeNull();
    expect(fetchSpy.mock.calls.some(([u, i]) => String(u).includes('/feedToken') && (i as RequestInit).method === 'PUT')).toBe(false);
  });

  it('enable returns null when anonymous', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await enableDesktopFeed()).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('disable deletes the token first, then the feed, then the claim, and clears the cache', async () => {
    seedSignedIn();
    enableLocally();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okJson(null));
    await disableDesktopFeed();
    const calls = fetchSpy.mock.calls.map(([u, i]) => `${(i as RequestInit).method} ${String(u).split('?')[0]}`);
    expect(calls).toEqual([
      `DELETE ${DB_URL}/users/${UID}/feedToken.json`,
      `DELETE ${DB_URL}/feeds/${TOKEN}.json`,
      `DELETE ${DB_URL}/feedOwners/${TOKEN}.json`,
    ]);
    expect(getDesktopFeedUrl()).toBeNull();
  });

  it('disable on a device that never enabled it asks the server for the token (account deletion)', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) =>
      okJson((init as RequestInit).method === 'GET' ? TOKEN : null),
    );
    await disableDesktopFeed();
    const calls = fetchSpy.mock.calls.map(([u, i]) => `${(i as RequestInit).method} ${String(u).split('?')[0]}`);
    expect(calls).toEqual([
      `GET ${DB_URL}/users/${UID}/feedToken.json`,
      `DELETE ${DB_URL}/users/${UID}/feedToken.json`,
      `DELETE ${DB_URL}/feeds/${TOKEN}.json`,
      `DELETE ${DB_URL}/feedOwners/${TOKEN}.json`,
    ]);
    expect(getDesktopFeedUrl()).toBeNull();
  });

  it('disable offline returns false and keeps the token — the feed must still read ON', async () => {
    seedSignedIn();
    enableLocally();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await disableDesktopFeed()).toBe(false);
    expect(getDesktopFeedUrl()).not.toBeNull();
  });

  it('a failed first DELETE stops there and keeps the local token', async () => {
    seedSignedIn();
    enableLocally();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 503, json: async () => null } as Response);
    expect(await disableDesktopFeed()).toBe(false);
    const calls = fetchSpy.mock.calls.map(([u, i]) => `${(i as RequestInit).method} ${String(u).split('?')[0]}`);
    expect(calls).toEqual([`DELETE ${DB_URL}/users/${UID}/feedToken.json`]);
    expect(getDesktopFeedUrl()).not.toBeNull();
  });

  // Codex fix-review 12-16 auth #4 (P6): the feed rule emulated — feeds/<t> writable by
  // the claim owner, a PUT only while users/<uid>/feedToken names the token.
  function emulatedDb(opts: { failTokenDeleteOnce?: boolean }) {
    const db = { owner: UID as string | null, feed: true, serverToken: TOKEN as string | null };
    let failToken = opts.failTokenDeleteOnce === true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
      const path = String(u).replace(`${DB_URL}/`, '').split('.json')[0];
      const method = (init as RequestInit).method;
      const refuse = { ok: false, status: 401, json: async () => null } as Response;
      if (path === `users/${UID}/feedToken`) {
        if (method === 'GET') return okJson(db.serverToken);
        if (method === 'DELETE' && failToken) { failToken = false; return { ok: false, status: 503, json: async () => null } as Response; }
        db.serverToken = method === 'DELETE' ? null : JSON.parse((init as RequestInit).body as string);
        return okJson(null);
      }
      if (path === `feeds/${TOKEN}`) {
        if (db.owner !== UID) return refuse;
        if (method === 'DELETE') { db.feed = false; return okJson(null); }
        if (db.serverToken !== TOKEN) return refuse;
        db.feed = true;
        return okJson(null);
      }
      if (path === `feedOwners/${TOKEN}`) {
        if (method === 'DELETE') { if (db.owner !== UID) return refuse; db.owner = null; }
        return okJson(null);
      }
      return okJson(null);
    });
    return { db, fetchSpy };
  }

  it('a failed feedToken DELETE never strands the feed: the retry finishes (P6)', async () => {
    seedSignedIn();
    enableLocally();
    const { db } = emulatedDb({ failTokenDeleteOnce: true });
    expect(await disableDesktopFeed()).toBe(false);
    expect(db.owner).toBe(UID); // still claimed → the retry can finish
    expect(getDesktopFeedUrl()).not.toBeNull();
    expect(await disableDesktopFeed()).toBe(true);
    expect(db).toEqual({ owner: null, feed: false, serverToken: null });
    expect(getDesktopFeedUrl()).toBeNull();
  });

  it('disable with an unreadable server token and nothing cached reports failure', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 503, json: async () => null } as Response);
    expect(await disableDesktopFeed()).toBe(false);
    expect(fetchSpy.mock.calls.map(([, i]) => (i as RequestInit).method)).toEqual(['GET']);
  });

  it('enable aborts when the token read fails and nothing is cached (no second token, no orphaned feed)', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 503, json: async () => null } as Response);
    expect(await enableDesktopFeed()).toBeNull();
    expect(fetchSpy.mock.calls.map(([, i]) => (i as RequestInit).method)).toEqual(['GET']);
  });

  it('enable returns null when the first publish is refused', async () => {
    seedSignedIn();
    const { db } = emulatedDb({});
    db.owner = null; // a token whose claim is gone: the publish is refused
    expect(await enableDesktopFeed()).toBeNull();
  });
});

describe('triggers', () => {
  it('launch publish runs at most once per hour', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) =>
      okJson((init as RequestInit).method === 'GET' ? TOKEN : null),
    );
    await publishDesktopFeedOnLaunch(NOW);
    expect(fetchSpy).toHaveBeenCalledTimes(3); // GET token + GET metabolic opt-in + PUT feed
    await publishDesktopFeedOnLaunch(NOW + 17 * 60_000);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    await publishDesktopFeedOnLaunch(NOW + FEED_LAUNCH_THROTTLE_MS + 1);
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });

  it('launch picks up a disable done on another device (server token gone)', async () => {
    seedSignedIn();
    enableLocally();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okJson(null));
    await publishDesktopFeedOnLaunch(NOW);
    expect(fetchSpy).toHaveBeenCalledTimes(1); // GET only, no PUT
    expect(getDesktopFeedUrl()).toBeNull();
  });

  it('launch is a no-op when anonymous', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await publishDesktopFeedOnLaunch(NOW);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem('andura-desktop-feed-launch-ts')).toBeNull();
  });

  it('nutrition edits are debounced into one publish', async () => {
    vi.useFakeTimers();
    seedSignedIn();
    enableLocally();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okJson(null));
    scheduleDesktopFeedPublish();
    await vi.advanceTimersByTimeAsync(1_200);
    scheduleDesktopFeedPublish();
    await vi.advanceTimersByTimeAsync(FEED_NUTRITION_DEBOUNCE_MS - 1);
    expect(fetchSpy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5);
    expect(fetchSpy.mock.calls.filter(([, i]) => (i as RequestInit).method === 'PUT')).toHaveLength(1);
  });

  it('nutrition trigger does nothing when the feed is off', async () => {
    vi.useFakeTimers();
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    scheduleDesktopFeedPublish();
    await vi.advanceTimersByTimeAsync(FEED_NUTRITION_DEBOUNCE_MS + 10);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
