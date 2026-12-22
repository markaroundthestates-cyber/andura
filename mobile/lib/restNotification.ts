// ══ REST NOTIFICATION — OS background rest-timer (W-Final, D103 flagship) ════
// The in-app SVG countdown (RestOverlay) is the foreground UI; this is the
// BACKGROUND guarantee. When a rest starts, we schedule ONE local notification
// to fire at rest-end so the user is alerted even when the app is backgrounded
// (mid-TikTok). It is cancelled the moment the rest ends early (skip / next-set /
// session end) so a stale buzz never fires after the user is already lifting.
//
// Web/jest guard: expo-notifications is a native module — `Platform.OS === 'web'`
// (and jest, which runs the RN preset but has no native scheduler) must no-op so
// `expo export -p web` and the jest suite don't touch the native bridge. Every
// public fn early-returns on web and swallows scheduler errors (a denied
// permission must never break the workout FSM).

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import { t } from '../../src/i18n/index.js';
import { isNotificationEventOn } from '../../src/react/lib/notificationPrefsSync';
import { useSettingsStore } from '../../src/react/stores/settingsStore';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';

// One rest alert at a time, under a FIXED identifier: scheduling again replaces
// the pending one (Android keys the alarm by identifier) and a cancel reaches an
// alert scheduled before an app kill, which an in-memory id could not (a resume
// or relaunch mid-rest reschedules without leaving a duplicate behind).
export const REST_NOTIF_ID = 'andura-rest-end';
// Schedules and cancels run one after another in call order, so the last call
// always wins: a skip right after the set (while the first rest still awaits the
// permission prompt) can never be overtaken by that earlier schedule.
let queue: Promise<void> = Promise.resolve();
function serial(op: () => Promise<void>): Promise<void> {
  queue = queue.then(op).catch(() => undefined);
  return queue;
}
let permissionAsked = false;

const isNative = Platform.OS !== 'web';

// Present the rest-end alert even when the app is foregrounded (iOS suppresses
// foreground notifications by default). If the user is staring at the in-app
// countdown the OS banner is harmless; the point is it ALSO fires when they're
// backgrounded. Set once at module load, web/jest-guarded.
if (isNative) {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // Soft-fail — handler is best-effort.
  }
}

/**
 * Ask for notification permission once, gracefully. Returns true if granted.
 * A denied/undetermined result is fine — we just skip the background buzz and
 * keep the in-app countdown. Safe to call repeatedly (only prompts once).
 */
export async function ensureRestNotifPermission(): Promise<boolean> {
  if (!isNative) return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    if (permissionAsked && !current.canAskAgain) return false;
    permissionAsked = true;
    const req = await Notifications.requestPermissionsAsync();
    return req.granted;
  } catch {
    return false;
  }
}

/**
 * Schedule the rest-end alert to fire in `seconds`, replacing any pending one
 * (same identifier). A non-positive duration is a no-op (nothing to wait for).
 *
 * @param seconds rest duration remaining until the alert should fire.
 */
export async function scheduleRestEndNotification(seconds: number): Promise<void> {
  if (!isNative || !Number.isFinite(seconds) || seconds <= 0) return;
  // "Pauza intre seturi" off in Settings — or every notification off (the master switch
  // greys that row out, so it could not be turned off from there; audit 12-21).
  if (!useSettingsStore.getState().notificationsEnabled || !isNotificationEventOn('rest-timer')) return;
  // Measured from the call, not from when the queue reaches it (the first rest may
  // wait on the permission prompt).
  const endsAt = Date.now() + seconds * 1000;
  return serial(async () => {
    const granted = await ensureRestNotifPermission();
    const left = Math.round((endsAt - Date.now()) / 1000);
    if (!granted || left <= 0) return;
    await Notifications.scheduleNotificationAsync({
      identifier: REST_NOTIF_ID,
      content: {
        title: t('restOverlay.notifTitle'),
        body: t('restOverlay.notifBody'),
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: left,
      },
    });
  });
}

/**
 * Cancel the rest alert (early skip / next-set / session end / pause). Idempotent
 * and memory-free: it also clears an alert scheduled before an app kill.
 */
export async function cancelRestEndNotification(): Promise<void> {
  if (!isNative) return;
  return serial(() => Notifications.cancelScheduledNotificationAsync(REST_NOTIF_ID));
}

/**
 * A rest that stops before its end takes its alert with it, whatever stopped it: sign out,
 * reset data and an account switch empty the store without the workout screen (the alert
 * lives in the OS, so it still buzzed). A rest that ran out keeps its alert.
 */
export function installRestAlertCleanup(): () => void {
  return useWorkoutStore.subscribe((s, prev) => {
    if (prev.phase !== 'rest' || prev.sessionStart === null || (prev.restEndsAt ?? 0) <= Date.now()) return;
    if (s.phase !== 'rest' || s.sessionStart === null) void cancelRestEndNotification();
  });
}

/**
 * Re-arm the alert from the persisted rest (resume of a paused session, a remount
 * or relaunch mid-rest): schedules the time still left when the live session is
 * resting with a future end, else does nothing.
 */
export function rescheduleRestFromStore(s: {
  phase: string;
  sessionStart: number | null;
  restEndsAt: number | null;
}): void {
  if (s.phase !== 'rest' || s.sessionStart === null || s.restEndsAt == null) return;
  const left = Math.ceil((s.restEndsAt - Date.now()) / 1000);
  if (left > 0) void scheduleRestEndNotification(left);
}
