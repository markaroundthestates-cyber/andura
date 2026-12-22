// Two accounts on one device: nothing of A may reach B through a late answer, an owed
// push, the per-user archive or a leftover key.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AUTH_STORAGE_KEYS, signOut } from '../../../auth.js';
import { DATA_OWNER_UID_KEY, wipeUserDataOnLogout, enforceDataOwner } from '../../../util/dataReset.js';
import { runPostAuthSync, __resetReactBootGuards } from '../../lib/reactBoot';
import { hydrateStoresFromCloud, flushPendingStorePushes, startStoreSyncSubscriptions, stopStoreSyncSubscriptions, __resetStoreSyncForTest } from '../../lib/storeSync';
import { syncFromFirebase, syncToFirebase } from '../../../firebase.js';
import { resetInMemoryStores } from '../../lib/resetStores';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { closeDb, getNamespace, tier1Add, tier1All, STORES } from '../../../storage/db.js';

const A = 'isoUidA';
const B = 'isoUidB';
const A_SESSION = { title: 'A push day', meta: '5 seturi', ts: 1000 };

function signIn(uid: string): void {
  localStorage.setItem(AUTH_STORAGE_KEYS.uid, uid);
  localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'fake-id-token');
  localStorage.setItem(AUTH_STORAGE_KEYS.refreshToken, `r-${uid}`);
  localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 3_600_000));
}

let writes: Array<{ url: string; body: string }> = [];
let answers: Record<string, unknown> = {};
let holds: Array<{ match: string; gate: Promise<void> }> = [];
let held: string[] = [];
function hold(match: string): () => void {
  let open: () => void = () => {};
  holds.push({ match, gate: new Promise<void>((r) => { open = r; }) });
  return () => open();
}

beforeEach(async () => {
  localStorage.clear();
  await closeDb();
  localStorage.setItem('device-id', 'dev-iso');
  __resetReactBootGuards();
  __resetStoreSyncForTest();
  useWorkoutStore.getState().reset();
  useWorkoutStore.setState({ lastSession: null, sessionsHistory: [], deletedSessionTs: [] });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  writes = [];
  holds = [];
  held = [];
  answers = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if ((init?.method || 'GET') !== 'GET') {
      writes.push({ url, body: String(init?.body ?? '') });
      return { ok: true, json: async () => ({}) } as Response;
    }
    const h = holds.find((x) => url.includes(x.match));
    if (h) { held.push(h.match); await h.gate; }
    const a = Object.keys(answers).find((k) => url.includes(k));
    return { ok: true, json: async () => (a ? answers[a] : null) } as Response;
  }));
});
afterEach(() => {
  stopStoreSyncSubscriptions();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const leaked = (): string[] => writes.filter((w) => w.url.includes(`users/${B}`) && w.body.includes(A_SESSION.title)).map((w) => w.url);

describe('retired data', () => {
  it('a winner of the A/B experiment restored from the account is cleared at boot, here and there', async () => {
    signIn(A);
    localStorage.setItem(DATA_OWNER_UID_KEY, A);
    answers[`users/${A}.json`] = { 'dp-nof1-preference': [{ name: 'Leg Press', arm: 'volume', decidedTs: 1, slopeA: 2, slopeB: 1 }] };
    await runPostAuthSync();
    expect(JSON.parse(localStorage.getItem('dp-nof1-preference') ?? 'null')).toBeNull();
    writes = [];
    await syncToFirebase();
    const sent = JSON.parse(writes.find((w) => w.url.includes(`users/${A}.json`))!.body) as Record<string, { ts: number; v: unknown }>;
    expect(sent['_lww_dp-nof1-preference']).toEqual({ ts: expect.any(Number), v: null });
  });
});

describe('late answers', () => {
  it('A\'s workout push waiting on a read never lands in B\'s cloud', async () => {
    signIn(A);
    startStoreSyncSubscriptions();
    await hydrateStoresFromCloud();
    useWorkoutStore.setState({ sessionsHistory: [A_SESSION] });
    const open = hold('deletedSessionTs');
    const push = flushPendingStorePushes(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(held).toEqual(['deletedSessionTs']);
    signOut();
    signIn(B);
    open();
    await push;
    expect(leaked()).toEqual([]);
  });

  it('B signing in over A\'s session: A\'s data is gone before B\'s first slow read answers', async () => {
    localStorage.setItem(DATA_OWNER_UID_KEY, A);
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Squat', ts: 1 }]));
    useWorkoutStore.setState({ sessionsHistory: [A_SESSION] });
    signIn(B);
    startStoreSyncSubscriptions();
    const open = hold('/account.json');
    const boot = runPostAuthSync();
    await vi.waitFor(() => expect(held).toEqual(['/account.json']));
    // The 45 s pull ticks while the marker read is still out.
    expect(held).toEqual(['/account.json']);
    await hydrateStoresFromCloud();
    await flushPendingStorePushes(true);
    expect(leaked()).toEqual([]);
    expect(useWorkoutStore.getState().sessionsHistory).toEqual([]);
    expect(localStorage.getItem('logs')).toBeNull();
    open();
    await boot;
    expect(localStorage.getItem(DATA_OWNER_UID_KEY)).toBe(B);
  });
});

describe('switching accounts without a reload', () => {
  it('A\'s deletions and parked session do not follow into B', async () => {
    useWorkoutStore.setState({ deletedSessionTs: [1000], abandonedSession: { sessionStart: 5, history: {} } });
    resetInMemoryStores();
    expect(useWorkoutStore.getState().deletedSessionTs).toEqual([]);
    expect(useWorkoutStore.getState().abandonedSession).toBeNull();
  });

  it('while A\'s own sync is still out, no pull or push mixes A into B', async () => {
    signIn(A);
    localStorage.setItem(DATA_OWNER_UID_KEY, A);
    localStorage.setItem('logs', JSON.stringify([{ ex: A_SESSION.title, ts: 1 }]));
    useWorkoutStore.setState({ sessionsHistory: [A_SESSION] });
    startStoreSyncSubscriptions();
    const open = hold('/account.json');
    const bootA = runPostAuthSync();
    await new Promise((r) => setTimeout(r, 0));
    expect(held).toEqual(['/account.json']);
    signIn(B);
    const bootB = runPostAuthSync();
    answers[`users/${B}/wv2/workout.json`] = { data: { sessionsHistory: [{ title: 'B', meta: '', ts: 2000 }] }, updatedAt: 1 };
    answers[`users/${B}.json`] = { logs: [{ ex: 'B', ts: 2 }] };
    await syncFromFirebase();
    await syncToFirebase();
    await hydrateStoresFromCloud();
    await flushPendingStorePushes(true);
    expect(leaked()).toEqual([]);
    open();
    await bootA;
    await bootB;
    await flushPendingStorePushes(true);
    expect(leaked()).toEqual([]);
    expect(useWorkoutStore.getState().sessionsHistory.map((s) => s.ts)).toEqual([2000]);
  });

  it('B keeps the preferences saved before the stamps existed', async () => {
    signIn(A);
    localStorage.setItem(DATA_OWNER_UID_KEY, A);
    startStoreSyncSubscriptions();
    await hydrateStoresFromCloud();
    useSettingsStore.getState().setTheme('dark');
    await flushPendingStorePushes(true);
    signIn(B);
    answers[`users/${B}/wv2/settings.json`] = { data: { telemetryOptIn: false }, updatedAt: 100 };
    await runPostAuthSync();
    expect(useSettingsStore.getState().telemetryOptIn).toBe(false);
  });
});

describe('the per-user database', () => {
  it('follows the signed-in account without a restart', async () => {
    expect(getNamespace()).toBe('anonymous_dev_iso'); // opened while signed out
    signIn(B);
    await tier1Add(STORES.LOGS_TIER1, { id: 'b1', ts: 1 });
    expect(getNamespace()).toBe(B);
    signOut();
    signIn('isoUidC');
    expect(await tier1All(STORES.LOGS_TIER1)).toEqual([]);
  });

  it('a logout empties the account\'s own database even if this run never opened it', async () => {
    signIn(A);
    localStorage.setItem(DATA_OWNER_UID_KEY, A);
    await tier1Add(STORES.LOGS_TIER1, { id: 'a1', ts: 1 });
    await closeDb(); // app restarted
    signOut(); // the screen signs out first, then wipes
    await wipeUserDataOnLogout();
    await closeDb();
    signIn(A);
    expect(await tier1All(STORES.LOGS_TIER1)).toEqual([]);
  });

  it('a switch empties the previous owner\'s database, not the new one\'s', async () => {
    signIn(B);
    await tier1Add(STORES.LOGS_TIER1, { id: 'b1', ts: 1 });
    signIn(A);
    await closeDb();
    await tier1Add(STORES.LOGS_TIER1, { id: 'a1', ts: 1 });
    localStorage.setItem(DATA_OWNER_UID_KEY, A);
    await closeDb();
    signIn(B);
    expect(await enforceDataOwner(B)).toBe(true);
    expect(await tier1All(STORES.LOGS_TIER1)).toHaveLength(1);
    signIn(A);
    expect(await tier1All(STORES.LOGS_TIER1)).toEqual([]);
  });
});

it('a logout leaves no copy of the account\'s logs behind', async () => {
  signIn(A);
  localStorage.setItem('logs-backup-pre-utc-migration-1', '[{"ex":"Squat"}]');
  localStorage.setItem('cdl-backup-pre-utc-migration-1', '[{"ts":1}]');
  localStorage.setItem('andura-engine-signal', '[{"v":1}]');
  localStorage.setItem('goalRealism-shown', '{"sig":"80"}');
  signOut();
  await wipeUserDataOnLogout();
  expect(Object.keys(localStorage).filter((k) => /backup|signal|goalRealism/.test(k))).toEqual([]);
});
