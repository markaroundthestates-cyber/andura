// ══ Native push (FCM) — the APK twin of src/react/lib/pushNotifications.ts ═
// The server scheduler (functions/) sends reminders/coach nudges to every token under
// users/<uid>/fcmTokens with a plain {title, body} notification + data.link — the
// same message works for an Android FCM token. The PWA registers a web token through
// the Firebase web SDK; the APK registers its device token (expo-notifications, FCM
// via google-services.json) at the same RTDB path, so nothing changes server-side.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { FIREBASE_URL, getUserPath } from '../../src/firebase.js';
import { getIdToken } from '../../src/auth.js';
import { useSettingsStore } from '../../src/react/stores/settingsStore';
import { ensureRestNotifPermission } from './restNotification';

export type NativePushResult = 'granted' | 'denied' | 'unsupported' | 'no-account' | 'error';

async function writeToken(userPath: string, token: string, method: 'PUT' | 'DELETE'): Promise<boolean> {
  const idToken = await getIdToken().catch(() => null);
  const url = `${FIREBASE_URL}/${userPath}/fcmTokens/${encodeURIComponent(token)}.json`
    + (idToken ? `?auth=${encodeURIComponent(idToken)}` : '');
  const res = await fetch(url, {
    method,
    ...(method === 'PUT' ? { body: 'true' } : {}),
    signal: AbortSignal.timeout(15000),
  });
  return res.ok;
}

async function deviceToken(): Promise<string | null> {
  const t = await Notifications.getDevicePushTokenAsync();
  return typeof t?.data === 'string' && t.data ? t.data : null;
}

/** Ask permission, register this device's FCM token for the signed-in account. */
export async function enableNativePush(): Promise<NativePushResult> {
  if (Platform.OS !== 'android') return 'unsupported';
  const userPath = getUserPath();
  if (!userPath) return 'no-account';
  try {
    if (!(await ensureRestNotifPermission())) return 'denied';
    const token = await deviceToken();
    if (!token) return 'error';
    return (await writeToken(userPath, token, 'PUT')) ? 'granted' : 'error';
  } catch {
    return 'error';
  }
}

/** Remove this device's token from the signed-in account (switch off / sign out). */
export async function disableNativePush(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const userPath = getUserPath();
    const token = await deviceToken();
    if (userPath && token) await writeToken(userPath, token, 'DELETE');
  } catch {
    // best effort
  }
}

let _installed = false;

/**
 * Once at boot: while notifications are on (and permitted), keep this device's token
 * registered (FCM rotates tokens; a reinstall gets a new one), and route a tapped
 * notification to its data.link (Coach) like the PWA's service worker does.
 */
export function installNativePush(): void {
  if (_installed || Platform.OS !== 'android') return;
  _installed = true;
  const linkOf = (r: Notifications.NotificationResponse | null): string | null => {
    const link = r?.notification?.request?.content?.data?.link;
    return typeof link === 'string' && link.startsWith('/app/') ? link : null;
  };
  try {
    Notifications.addNotificationResponseReceivedListener((r) => {
      const link = linkOf(r);
      if (link) router.push(link as never);
    });
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      const link = linkOf(r);
      if (link) router.push(link as never);
    }).catch(() => {});
    Notifications.addPushTokenListener(({ data }) => {
      const userPath = getUserPath();
      if (useSettingsStore.getState().notificationsEnabled && userPath && typeof data === 'string' && data) {
        void writeToken(userPath, data, 'PUT').catch(() => false);
      }
    });
  } catch {
    // notifications unavailable: nothing to route
  }
  void (async () => {
    try {
      if (!useSettingsStore.getState().notificationsEnabled) return;
      const userPath = getUserPath();
      if (!userPath || !(await Notifications.getPermissionsAsync()).granted) return;
      const token = await deviceToken();
      if (token) await writeToken(userPath, token, 'PUT');
    } catch {
      // next boot retries
    }
  })();
}
