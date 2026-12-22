// ══ THE GYM WITH NO SIGNAL — the whole session, on the real screens ══════════
// Real Workout + PostRpe screens, real stores, real boot and sync, over a disk that
// survives (the op-sqlite file) and a cloud that answers only when there is signal.
// A kill drops every module and timer and starts the app again from that disk. The test
// keeps its own list of the sets it logged; the history, the engine rows and the cloud
// must hold exactly those, once each.

import type * as RNTL from '@testing-library/react-native';

type Row = { id: string; doc: string };
type Logged = { ts: number; ex: string; kg: number; reps: number };
type LogRow = { ts: number; ex: string; w: number; reps: string };
type StoredSet = { timestamp: number; kg: number; reps: number };
type Session = { ts: number; sets: number; exercises: Array<{ engineName: string; sets: StoredSet[] }> };

const UID = 'uid-gym';
const T0 = new Date(2026, 11, 14, 18, 0, 0).getTime();

// ── The phone's disk ────────────────────────────────────────────────────────
const disk = new Map<string, string>();
let alive = {}; // the running process: a killed one no longer reaches the disk
function openFake(): unknown {
  const mine = alive;
  return {
    execute: (sql: string, p: string[] = []): { rows: Row[] } => {
      if (/^SELECT id, doc/i.test(sql)) return { rows: [...disk].map(([id, doc]) => ({ id, doc })) };
      if (mine !== alive) return { rows: [] };
      if (/^INSERT/i.test(sql)) disk.set(p[0]!, p[1]!);
      else if (/^DELETE FROM \w+ WHERE/i.test(sql)) disk.delete(p[0]!);
      return { rows: [] };
    },
    close: () => undefined,
  };
}

// ── The cloud (RTDB: PATCH merges the named children, null deletes) ─────────
type Tree = Record<string, unknown>;
let cloud: Tree = {};
let signal = false;
const at = (path: string): unknown => path.split('/').reduce<unknown>((n, k) => (n as Tree | undefined)?.[k], cloud) ?? null;
async function fakeFetch(url: string, init?: { method?: string; body?: string }): Promise<unknown> {
  if (!signal) throw new TypeError('Network request failed');
  const path = decodeURIComponent(new URL(url, 'https://cloud.test').pathname).replace(/^\//, '').replace(/\.json$/, '');
  if (init?.method === 'PATCH') {
    let n = cloud;
    for (const k of path.split('/')) n = (n[k] ??= {}) as Tree;
    for (const [k, v] of Object.entries(JSON.parse(init.body!) as Tree)) {
      if (v === null) delete n[k];
      else n[k] = v;
    }
  }
  const body = init?.method ? null : at(path);
  return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) };
}

// ── The app ─────────────────────────────────────────────────────────────────
const ex = (id: string, engineName: string, sets: number, targetKg: number) =>
  ({ id, name: engineName, engineName, sub: '', sets, targetKg, targetReps: 10, restSec: 90 });
const PLAN = {
  workoutTitle: 'Antrenament', sessionType: 'PULL', estimatedDuration: 45, exerciseCount: 4, volumeKg: 1000, intensityMod: 'normal',
  exercises: [ex('a', 'Wide-Grip Lat Pulldown', 2, 60), ex('b', 'Leg Press', 2, 100), ex('c', 'DB Hammer Curl', 1, 12), ex('d', 'Leg Extension', 1, 40)],
};

interface App {
  R: typeof RNTL;
  push: jest.Mock;
  store: typeof import('../../../src/react/stores/workoutStore').useWorkoutStore;
  DB: { get: <T>(k: string) => T | null };
  Workout: React.ComponentType;
  PostRpe: React.ComponentType;
}
let app: App;

async function settle(ms = 0): Promise<void> {
  const step = 250;
  for (let left = ms; left >= 0; left -= step) {
    await app.R.act(async () => { await jest.advanceTimersByTimeAsync(Math.min(step, left)); });
  }
}

/** A cold start from the disk (after a kill, when an app was running). */
async function boot(): Promise<void> {
  alive = {};
  const now = Date.now();
  jest.clearAllTimers();
  jest.resetModules();
  const g = globalThis as Record<string, unknown>;
  for (const k of ['localStorage', 'addEventListener', 'removeEventListener', 'dispatchEvent']) delete g[k];
  jest.doMock('@op-engineering/op-sqlite', () => ({ open: openFake }));
  const push = jest.fn();
  jest.doMock('expo-router', () => ({
    router: { push, replace: push, navigate: push, back: jest.fn(), canGoBack: () => false },
    usePathname: () => '/app/antrenor/workout',
    useLocalSearchParams: () => ({}),
    Redirect: () => null,
  }));
  const R = require('@testing-library/react-native/pure');
  jest.setSystemTime(now); // loading it put the fake clock back to the real time
  require('../nativePolyfills');
  g.fetch = fakeFetch;
  localStorage.setItem('firebase-uid', UID);
  localStorage.setItem('firebase-id-token', 'tok');
  localStorage.setItem('firebase-id-token-expiry', String(T0 + 10 * 365 * 86_400_000));
  const wrappers = require('../../../src/react/lib/engineWrappers');
  jest.spyOn(wrappers, 'getTodayWorkout').mockImplementation(async () => PLAN);
  app = {
    R,
    push,
    store: require('../../../src/react/stores/workoutStore').useWorkoutStore,
    DB: require('../../../src/db.js').DB,
    Workout: require('../../app/app/antrenor/workout').default,
    PostRpe: require('../../app/app/antrenor/post-rpe').default,
  };
  // jest has no dynamic import(), so the two lazy lines of reactBoot that save a session
  // left open are called here.
  const { rescueAbandonedSession } = require('../../../src/react/lib/abandonedSession');
  app.store.subscribe((s, prev) => { if (s.abandonedSession && s.abandonedSession !== prev.abandonedSession) void Promise.resolve().then(rescueAbandonedSession); });
  void require('../../../src/react/lib/reactBoot').runReactBoot();
  rescueAbandonedSession();
  await settle(2000);
}

async function show(Screen: React.ComponentType): Promise<void> {
  await app.R.cleanupAsync();
  await settle();
  app.R.render(<Screen />);
  await settle(500);
}
const openWorkout = (): Promise<void> => show(app.Workout);

const tap = async (id: string, wait = 250): Promise<void> => {
  app.R.fireEvent.press(app.R.screen.getByTestId(id));
  await settle(wait);
};
const shown = (id: string): boolean => app.R.screen.queryByTestId(id) !== null;
const live = () => app.store.getState();
const flat = (): Logged[] =>
  Object.values(live().history).flat().map((s) => ({ ts: s.timestamp!, ex: s.engineName!, kg: s.kg, reps: s.reps }));
const byTs = (a: { ts: number }, b: { ts: number }): number => a.ts - b.ts;

const sets: Logged[] = [];
const currentLift = (): string => live().sessionExercises!.list[live().exIdx]!.engineName!;

/** One set on whatever lift is on screen; the rest that follows is skipped. */
async function logSet(): Promise<void> {
  const lift = currentLift();
  const before = new Set(flat().map((s) => s.ts));
  await settle(30_000); // the set itself
  await tap('setlog-tinta-log-btn');
  await tap('setrating-potrivit');
  if (shown('aa-friction-continue')) await tap('aa-friction-continue');
  const added = flat().filter((s) => !before.has(s.ts));
  expect(added.map((s) => s.ex)).toEqual([lift]);
  sets.push(added[0]!);
}
async function skipRest(): Promise<void> {
  if (shown('rest-skip')) await tap('rest-skip', 2000); // + the next-exercise splash
}
async function save(): Promise<void> {
  await show(app.PostRpe);
  await tap('post-rpe-rating-normala');
  await tap('post-rpe-save');
}

const setsOf = (list: Session[]): Logged[] =>
  list.flatMap((s) => s.exercises.flatMap((e) => e.sets.map((x) => ({ ts: x.timestamp, ex: e.engineName, kg: x.kg, reps: x.reps })))).sort(byTs);
const rowsOf = (rows: LogRow[] | null): Logged[] =>
  (rows ?? []).map((l) => ({ ts: l.ts, ex: l.ex, kg: l.w, reps: Number(l.reps) })).sort(byTs);
function expectPhone(sessions: number): void {
  expect(live().sessionsHistory).toHaveLength(sessions);
  expect(setsOf(live().sessionsHistory as unknown as Session[])).toEqual([...sets].sort(byTs));
  expect(rowsOf(app.DB.get<LogRow[]>('logs'))).toEqual([...sets].sort(byTs));
}
const listOf = <T,>(v: unknown): T[] => (Array.isArray(v) ? v : Object.values((v ?? {}) as Record<string, T>)).filter(Boolean) as T[];
function expectCloud(sessions: number): void {
  const saved = listOf<Session>(at(`users/${UID}/wv2/workout/data/sessionsHistory`));
  expect(saved).toHaveLength(sessions);
  expect(setsOf(saved)).toEqual([...sets].sort(byTs));
  expect(rowsOf(listOf<LogRow>(at(`users/${UID}/logs`)))).toEqual([...sets].sort(byTs));
}

beforeEach(async () => {
  disk.clear();
  cloud = {};
  signal = false;
  sets.length = 0;
  jest.useFakeTimers({ now: T0, doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate', 'performance'] });
  await boot();
});
afterEach(async () => {
  await app.R.cleanupAsync();
  jest.clearAllTimers();
  jest.useRealTimers();
});
jest.setTimeout(240_000);

/** Swap mid-exercise, busy, missing machine; `between` runs after every step. */
async function wholeSession(between: () => Promise<void>): Promise<void> {
  await openWorkout();
  const step = async (fn: () => Promise<void>): Promise<void> => { await fn(); await between(); };
  await step(logSet);
  await step(skipRest);
  // The machine is taken mid-exercise: pick a replacement; the set done stays.
  await step(async () => {
    await tap('wv2-ex-action-ocupat');
    await tap('swap-pick-row-0');
    expect(currentLift()).not.toBe('Wide-Grip Lat Pulldown');
    expect(flat()).toHaveLength(1);
  });
  // Leg Press is taken before it starts: it goes behind, and comes back later.
  let moved = false;
  let missing = false;
  for (let i = 0; i < 12 && !app.push.mock.calls.flat().includes('/app/antrenor/post-rpe'); i++) {
    if (!moved && currentLift() === 'Leg Press') {
      await step(async () => { await tap('wv2-ex-action-ocupat'); });
      expect(currentLift()).not.toBe('Leg Press');
      moved = true;
    }
    if (!missing && currentLift() === 'Leg Extension') {
      await step(async () => { await tap('wv2-ex-action-lipsa'); await tap('missing-confirm-yes'); });
      expect(currentLift()).not.toBe('Leg Extension');
      missing = true;
    }
    await logSet();
    if (app.push.mock.calls.flat().includes('/app/antrenor/post-rpe')) break;
    await between();
    await step(skipRest);
  }
  expect([moved, missing]).toEqual([true, true]);
  expect(sets.filter((s) => s.ex === 'Leg Press')).toHaveLength(2);
}

it('swap, busy, missing machine, finish with no signal, then the network: every set lands once', async () => {
  await wholeSession(async () => undefined);
  await save();
  expectPhone(1);
  await boot(); // closed in the locker room, still no signal
  expectPhone(1);
  signal = true;
  await boot();
  await settle(60_000);
  expectPhone(1);
  expectCloud(1);
});

it('the app dies after every single step: the session goes on where it was', async () => {
  await wholeSession(async () => {
    const before = { ex: currentLift(), sets: flat(), phase: live().phase };
    await boot();
    expect({ sets: flat(), phase: live().phase }).toEqual({ sets: before.sets, phase: before.phase });
    await openWorkout();
    expect(currentLift()).toBe(before.ex);
  });
  await boot(); // on the rating screen
  await save();
  signal = true;
  await settle(400_000);
  expectPhone(1);
  expectCloud(1);
});

it('left open and never finished: the next morning it is saved on its own day, once', async () => {
  await openWorkout();
  await logSet();
  await skipRest();
  await logSet();
  jest.setSystemTime(T0 + 14 * 3_600_000);
  await boot();
  expectPhone(1);
  expect(new Date(live().sessionsHistory[0]!.ts).getDate()).toBe(14);
  await boot();
  signal = true;
  await boot();
  await settle(60_000);
  expectPhone(1);
  expectCloud(1);
});

it('discarded during a rest: nothing is saved, here or in the cloud', async () => {
  await openWorkout();
  await logSet();
  await tap('workout-exit-trigger');
  await tap('exit-discard');
  sets.length = 0;
  await boot();
  expect(live().sessionStart).toBeNull();
  signal = true;
  await settle(400_000);
  expectPhone(0);
  expectCloud(0);
});

it('paused at noon, resumed in the evening, a kill right after a set: still the same session', async () => {
  await openWorkout();
  await logSet();
  await tap('workout-exit-trigger');
  await tap('exit-pause');
  await app.R.cleanupAsync();
  jest.setSystemTime(T0 + 7 * 3_600_000);
  await boot();
  live().resumeSession(); // the hub's Continue
  await openWorkout();
  await skipRest();
  await logSet();
  await boot();
  expect(live().sessionStart).not.toBeNull();
  expect(flat().sort(byTs)).toEqual([...sets].sort(byTs));
});

it('paused, then a new workout started over it: both are kept', async () => {
  await openWorkout();
  await logSet();
  await tap('workout-exit-trigger');
  await tap('exit-pause');
  await app.R.cleanupAsync();
  await openWorkout();
  await logSet();
  await settle(2000);
  expect(live().sessionsHistory).toHaveLength(1);
  await save();
  if (shown('post-rpe-already-logged-yes')) await tap('post-rpe-already-logged-yes');
  signal = true;
  await settle(400_000);
  expectPhone(2);
  expectCloud(2);
});
