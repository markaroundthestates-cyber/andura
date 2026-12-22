// Native push: the APK registers its FCM device token at the same RTDB path the PWA
// uses (users/<uid>/fcmTokens/<token>), so the server scheduler reaches it unchanged.
import { Platform } from 'react-native';

const mockUserPath = { value: 'users/u1' as string | null };
jest.mock('../../../src/firebase.js', () => ({
  FIREBASE_URL: 'https://rtdb.example',
  getUserPath: () => mockUserPath.value,
}));
jest.mock('../../../src/auth.js', () => ({ getIdToken: async () => 'id-token' }));
const mockPermission = { value: true };
jest.mock('../restNotification', () => ({ ensureRestNotifPermission: async () => mockPermission.value }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
let mockResponseListener: ((r: unknown) => void) | null = null;
jest.mock('expo-notifications', () => ({
  getDevicePushTokenAsync: async () => ({ type: 'android', data: 'fcm-token-1' }),
  getPermissionsAsync: async () => ({ granted: true }),
  addNotificationResponseReceivedListener: (fn: (r: unknown) => void) => { mockResponseListener = fn; return { remove() {} }; },
  getLastNotificationResponseAsync: async () => null,
  addPushTokenListener: () => ({ remove() {} }),
  unregisterForNotificationsAsync: (...a: unknown[]) => mockUnregister(...a),
  setNotificationChannelAsync: (...a: unknown[]) => mockSetChannel(...a),
  AndroidImportance: { HIGH: 4 },
}));
const mockSetChannel = jest.fn(async (..._a: unknown[]) => null);
const mockUnregister = jest.fn(async (..._a: unknown[]) => {});

import { enableNativePush, disableNativePush, installNativePush } from '../nativePush';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';

// Prefs already on the account by default (json → {}); a test sets null for a new account.
const mockPrefs: { value: unknown } = { value: {} };
const fetchMock = jest.fn(async () => ({ ok: true, json: async () => mockPrefs.value }));
const dispatch = (type: string): void => {
  (globalThis as unknown as { dispatchEvent: (e: { type: string }) => void }).dispatchEvent({ type });
};
const flush = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockUserPath.value = 'users/u1';
  mockPermission.value = true;
  fetchMock.mockClear();
  mockPrefs.value = {};
  (globalThis as { fetch: unknown }).fetch = fetchMock;
});

describe('enableNativePush', () => {
  it('an account with no notificationPrefs gets this phone\'s (the server sends nothing without them)', async () => {
    mockPrefs.value = null;
    expect(await enableNativePush()).toBe('granted');
    const urls = (fetchMock.mock.calls as unknown as [string, { method?: string }][]).map(([u, i]) => `${i?.method ?? 'GET'} ${u.split('?')[0]}`);
    expect(urls).toContain('PUT https://rtdb.example/users/u1/notificationPrefs.json');
  });

  it('prefs already on the account are left alone', async () => {
    expect(await enableNativePush()).toBe('granted');
    const puts = (fetchMock.mock.calls as unknown as [string, { method?: string }][]).filter(([u, i]) => u.includes('notificationPrefs') && i?.method === 'PUT');
    expect(puts).toHaveLength(0);
  });

  it('after a reinstall the phone takes the account\'s event switches', async () => {
    localStorage.removeItem('wv2-notif-event-daily-coach');
    mockPrefs.value = { events: { 'daily-coach': false } };
    expect(await enableNativePush()).toBe('granted');
    expect(localStorage.getItem('wv2-notif-event-daily-coach')).toBe('0');
  });

  it('registers the device token under the account\'s fcmTokens', async () => {
    expect(await enableNativePush()).toBe('granted');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { method: string; body?: string }];
    expect(url).toBe('https://rtdb.example/users/u1/fcmTokens/fcm-token-1.json?auth=id-token');
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('true');
  });

  it('no account → nothing written', async () => {
    mockUserPath.value = null;
    expect(await enableNativePush()).toBe('no-account');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('permission refused → denied, nothing written', async () => {
    mockPermission.value = false;
    expect(await enableNativePush()).toBe('denied');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('not Android → unsupported', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(await enableNativePush()).toBe('unsupported');
  });
});

describe('disableNativePush', () => {
  it('deletes this device\'s token from the account', async () => {
    await disableNativePush();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { method: string }];
    expect(url).toBe('https://rtdb.example/users/u1/fcmTokens/fcm-token-1.json?auth=id-token');
    expect(init.method).toBe('DELETE');
  });
});

describe('installNativePush', () => {
  it('re-registers the token at boot while notifications are on, and routes a tap to its link', async () => {
    useSettingsStore.setState({ notificationsEnabled: true } as never);
    installNativePush();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledWith(
      'https://rtdb.example/users/u1/fcmTokens/fcm-token-1.json?auth=id-token',
      expect.objectContaining({ method: 'PUT' }),
    );
    mockResponseListener?.({ notification: { request: { content: { data: { link: '/app/antrenor' } } } } });
    expect(mockPush).toHaveBeenCalledWith('/app/antrenor');
    mockResponseListener?.({ notification: { request: { content: { data: { link: 'https://evil.example' } } } } });
    expect(mockPush).toHaveBeenCalledTimes(1);
    // The notifications' Android channel shows as "Andura", not "Miscellaneous".
    expect(mockSetChannel).toHaveBeenCalledWith('expo_notifications_fallback_notification_channel', { name: 'Andura', importance: 4 });
  });

  it('registers again after a cloud sync (a fresh sign-in has no account at boot)', async () => {
    mockUserPath.value = 'users/u2';
    useSettingsStore.setState({ notificationsEnabled: true } as never);
    (globalThis as unknown as { dispatchEvent: (e: { type: string }) => void }).dispatchEvent({ type: 'andura:synced' });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledWith(
      'https://rtdb.example/users/u2/fcmTokens/fcm-token-1.json?auth=id-token',
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('the same token for the same account is not PUT again on every sync', async () => {
    mockUserPath.value = 'users/u2'; // registered by the previous test
    useSettingsStore.setState({ notificationsEnabled: true } as never);
    dispatch('andura:synced');
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sign-out retires the device token (old account stops getting reminders), next sync registers anew', async () => {
    mockUserPath.value = 'users/u2';
    useSettingsStore.setState({ notificationsEnabled: true } as never);
    dispatch('andura:signedout');
    expect(mockUnregister).toHaveBeenCalledTimes(1);
    dispatch('andura:synced');
    await flush();
    const tokenPuts = (fetchMock.mock.calls as unknown as [string, { method?: string }][]).filter(([u, i]) => u.includes('/fcmTokens/') && i?.method === 'PUT');
    expect(tokenPuts).toHaveLength(1);
  });

  it('a tap only opens a tab root, never a screen that acts on mount', () => {
    mockPush.mockClear();
    mockResponseListener?.({ notification: { request: { content: { data: { link: '/app/antrenor/workout' } } } } });
    mockResponseListener?.({ notification: { request: { content: { data: { link: '/app/progres' } } } } });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/app/progres');
  });

  it('notifications switched off → a sync writes nothing', async () => {
    useSettingsStore.setState({ notificationsEnabled: false } as never);
    (globalThis as unknown as { dispatchEvent: (e: { type: string }) => void }).dispatchEvent({ type: 'andura:synced' });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
