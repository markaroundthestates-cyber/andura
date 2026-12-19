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
}));

import { enableNativePush, disableNativePush, installNativePush } from '../nativePush';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';

const fetchMock = jest.fn(async () => ({ ok: true }));

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockUserPath.value = 'users/u1';
  mockPermission.value = true;
  fetchMock.mockClear();
  (globalThis as { fetch: unknown }).fetch = fetchMock;
});

describe('enableNativePush', () => {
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
  });

  it('registers again after a cloud sync (a fresh sign-in has no account at boot)', async () => {
    useSettingsStore.setState({ notificationsEnabled: true } as never);
    (globalThis as unknown as { dispatchEvent: (e: { type: string }) => void }).dispatchEvent({ type: 'andura:synced' });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledWith(
      'https://rtdb.example/users/u1/fcmTokens/fcm-token-1.json?auth=id-token',
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('notifications switched off → a sync writes nothing', async () => {
    useSettingsStore.setState({ notificationsEnabled: false } as never);
    (globalThis as unknown as { dispatchEvent: (e: { type: string }) => void }).dispatchEvent({ type: 'andura:synced' });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
