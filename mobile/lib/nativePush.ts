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
import { adoptNotificationEvents, syncNotificationPrefs } from '../../src/react/lib/notificationPrefsSync';

export type NativePushResult = 'granted' | 'denied' | 'unsupported' | 'no-account' | 'error';

// "<userPath>|<token>" this process already registered: a sync every ~45 s must not
// re-PUT the same token.
let _registered: string | null = null;

async function writeToken(userPath: string, token: string, method: 'PUT' | 'DELETE'): Promise<boolean> {
  const idToken = await getIdToken().catch(() => null);
  const url = `${FIREBASE_URL}/${userPath}/fcmTokens/${encodeURIComponent(token)}.json`
    + (idToken ? `?auth=${encodeURIComponent(idToken)}` : '');
  const res = await fetch(url, {
    method,
    ...(method === 'PUT' ? { body: 'true' } : {}),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) console.warn(`[push] ${method} token: HTTP ${res.status}`);
  return res.ok;
}

/**
 * The server sends nothing to an account without notificationPrefs, and only the
 * Settings screen wrote them: a new APK user with notifications on (the default) got
 * no reminder ever (audit 12-21). With a token registered and no prefs on the account,
 * this phone writes its own; prefs already there (set elsewhere) are left alone.
 */
async function ensureServerPrefs(userPath: string): Promise<void> {
  const idToken = await getIdToken().catch(() => null);
  const res = await fetch(`${FIREBASE_URL}/${userPath}/notificationPrefs.json`
    + (idToken ? `?auth=${encodeURIComponent(idToken)}` : ''), { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return;
  const prefs: unknown = await res.json();
  if (prefs === null) await syncNotificationPrefs();
  else if (getUserPath() === userPath) adoptNotificationEvents(prefs);
}
const ensureServerPrefsQuiet = (userPath: string): Promise<void> => ensureServerPrefs(userPath).catch(() => {});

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
    if (!(await writeToken(userPath, token, 'PUT'))) return 'error';
    await ensureServerPrefsQuiet(userPath);
    return 'granted';
  } catch (e) {
    console.warn('[push] enable failed:', String(e));
    return 'error';
  }
}

/** Remove this device's token from the signed-in account (switch off / sign out). */
export async function disableNativePush(): Promise<void> {
  if (Platform.OS !== 'android') return;
  _registered = null; // switched back on later (even from another device's sync) → PUT again
  try {
    const userPath = getUserPath();
    const token = await deviceToken();
    if (userPath && token) await writeToken(userPath, token, 'DELETE');
  } catch {
    // best effort
  }
}

let _installed = false;
// expo-notifications' fallback channel (BaseNotificationBuilder.FALLBACK_CHANNEL_ID).
const FALLBACK_CHANNEL_ID = 'expo_notifications_fallback_notification_channel';
// A notification may only open a tab root (the server sends /app/antrenor); never a
// screen that acts on mount, like the workout (it starts a session).
const SAFE_LINK = /^\/app\/(antrenor|progres|istoric|cont)\/?$/;

/** While notifications are on (and permitted), make sure this device's token is on the account. */
async function registerIfEnabled(): Promise<void> {
  try {
    if (!useSettingsStore.getState().notificationsEnabled) return;
    const userPath = getUserPath();
    if (!userPath || !(await Notifications.getPermissionsAsync()).granted) return;
    const token = await deviceToken();
    if (!token) { console.warn('[push] no device token'); return; }
    const key = `${userPath}|${token}`;
    if (key === _registered) return;
    if (await writeToken(userPath, token, 'PUT')) { _registered = key; await ensureServerPrefsQuiet(userPath); }
  } catch (e) {
    // the next boot / sync retries
    console.warn('[push] registration failed:', String(e));
  }
}

/**
 * Once at boot: while notifications are on (and permitted), keep this device's token
 * registered (FCM rotates tokens; a reinstall gets a new one) — at boot and after each
 * cloud sync (a fresh sign-in restores the account's notification setting only then) —
 * and route a tapped notification to its data.link (Coach) like the PWA's service worker.
 */
export function installNativePush(): void {
  if (_installed || Platform.OS !== 'android') return;
  _installed = true;
  // Reminders, coach nudges and the rest-end alert all land on expo's fallback channel,
  // which Android settings list as "Miscellaneous". Same id + importance (HIGH, expo's
  // own) renames it — an existing channel keeps its user-set importance.
  void Notifications.setNotificationChannelAsync(FALLBACK_CHANNEL_ID, {
    name: 'Andura',
    importance: Notifications.AndroidImportance.HIGH,
  }).catch(() => {});
  const linkOf = (r: Notifications.NotificationResponse | null): string | null => {
    const link = r?.notification?.request?.content?.data?.link;
    return typeof link === 'string' && SAFE_LINK.test(link) ? link : null;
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
        void writeToken(userPath, data, 'PUT').then((ok) => { if (ok) _registered = `${userPath}|${data}`; }).catch(() => false);
      }
    });
  } catch {
    // notifications unavailable: nothing to route
  }
  void registerIfEnabled();
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('andura:synced', () => { void registerIfEnabled(); });
    // Every sign-out path (menu, forced, restore, delete): retire this device's token so
    // the old account's reminders stop even if its DELETE never reached the server
    // (offline, or a registration still in flight); the server prunes the dead entry
    // and the next sign-in gets a fresh token.
    window.addEventListener('andura:signedout', () => {
      _registered = null;
      void Notifications.unregisterForNotificationsAsync().catch(() => {});
    });
  }
}
