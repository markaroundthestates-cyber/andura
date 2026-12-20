// Sign-out then sign-in WITHOUT a reload (the APK; seen on the A13 2026-12-19): the
// logout wipe resets every store to defaults. Before the fix the defaults won on the
// next sign-in — the prefs clock still held the last push time (and the wipe's own
// push stamped it again) so the cloud's settings looked older: avatar, accent and the
// telemetry opt-out were replaced by defaults and pushed over the account. A flush in
// the window before the restore could also PATCH the wiped, empty nodes to the cloud.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AUTH_STORAGE_KEYS } from '../../../auth.js';
import {
  hydrateStoresFromCloud,
  __resetStoreSyncForTest,
  startStoreSyncSubscriptions,
  stopStoreSyncSubscriptions,
  flushPendingStorePushes,
  hasPendingStorePushes,
  pushStoreNow,
} from '../../lib/storeSync';
import { useSettingsStore } from '../../stores/settingsStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const UID = 'storesync-signout-uid';

function signIn(): void {
  localStorage.setItem(AUTH_STORAGE_KEYS.uid, UID);
  localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'fake-id-token');
  localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 60 * 60 * 1000));
}
function signOut(): void {
  localStorage.removeItem(AUTH_STORAGE_KEYS.uid);
  localStorage.removeItem(AUTH_STORAGE_KEYS.idToken);
  localStorage.removeItem(AUTH_STORAGE_KEYS.expiry);
  window.dispatchEvent(new Event('andura:signedout'));
}

// The account's cloud prefs as they were (values shaped like the real account's).
const CLOUD_SETTINGS_AT = 1_797_711_722_931;
const cloudSettings = { accent: 'aqua', avatarId: 'ai-03', telemetryOptIn: false };

let patches: Array<{ url: string; body: unknown }> = [];
function stubFetch(): void {
  patches = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      patches.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return { ok: true, json: async () => ({}) } as Response;
    }
    if (url.includes(`users/${UID}/wv2/settings`)) {
      return { ok: true, json: async () => ({ data: cloudSettings, updatedAt: CLOUD_SETTINGS_AT }) } as Response;
    }
    return { ok: true, json: async () => null } as Response;
  }));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  __resetStoreSyncForTest();
  useSettingsStore.getState().reset();
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubFetch();
});

afterEach(() => {
  stopStoreSyncSubscriptions();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sign-out → sign-in in the same process', () => {
  it('the next sign-in adopts the account\'s settings, not the wiped defaults', async () => {
    signIn();
    startStoreSyncSubscriptions();
    // A settings push while signed in stamps the prefs clock (later than the cloud's).
    useSettingsStore.getState().setAccent('volt');
    await vi.advanceTimersByTimeAsync(3500);

    signOut();
    useSettingsStore.getState().reset(); // the logout wipe
    await vi.advanceTimersByTimeAsync(3500); // the wipe's push fires while signed out

    signIn();
    await hydrateStoresFromCloud();
    const st = useSettingsStore.getState();
    expect(st.accent).toBe('aqua');
    expect(st.avatarId).toBe('ai-03');
    expect(st.telemetryOptIn).toBe(false);
  });

  it('a flush before the restore never sends the wiped stores; after the restore it does', async () => {
    signIn();
    startStoreSyncSubscriptions();
    signOut();
    useWorkoutStore.setState({ sessionsHistory: [] }); // wiped
    await vi.advanceTimersByTimeAsync(3500);
    expect(hasPendingStorePushes()).toBe(false); // nothing owed while nobody is signed in

    signIn();
    useSettingsStore.getState().acceptDisclaimer(); // a write before the restore
    patches = [];
    await flushPendingStorePushes(true); // e.g. the app went to the background
    expect(patches).toEqual([]);
    expect(await pushStoreNow('workout')).toBe(false);
    expect(patches).toEqual([]);

    await hydrateStoresFromCloud();
    await flushPendingStorePushes(true);
    const settingsPatch = patches.find((p) => p.url.includes('wv2/settings'));
    expect(settingsPatch).toBeTruthy();
    expect((settingsPatch!.body as { data: { avatarId: string } }).data.avatarId).toBe('ai-03');
  });
});
