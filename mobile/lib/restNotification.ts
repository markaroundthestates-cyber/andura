// ══ REST NOTIFICATION — OS background rest-timer (W-Final, D103 flagship) ════
// The in-app SVG countdown (RestOverlay) is the foreground UI and the only one there:
// with the app on screen this alert says nothing (founder 2026-12-22: twenty of them
// per workout, one in the middle of a set). It is for the screen off or another app in
// front: ONE local notification at rest-end, one short vibration, no sound. It is
// cancelled the moment the rest ends any other way, or ends while he is watching, and
// taken down when he comes back.
//
// Web/jest guard: expo-notifications is a native module — `Platform.OS === 'web'`
// (and jest, which runs the RN preset but has no native scheduler) must no-op so
// `expo export -p web` and the jest suite don't touch the native bridge. Every
// public fn early-returns on web and swallows scheduler errors (a denied
// permission must never break the workout FSM).

import { AppState, Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import { t } from '../../src/i18n/index.js';
import { toast } from '../../src/react/lib/toast';
import { isNotificationEventOn } from '../../src/react/lib/notificationPrefsSync';
import { useSettingsStore } from '../../src/react/stores/settingsStore';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';

// One rest alert at a time, under a FIXED identifier: scheduling again replaces
// the pending one (Android keys the alarm by identifier) and a cancel reaches an
// alert scheduled before an app kill, which an in-memory id could not (a resume
// or relaunch mid-rest reschedules without leaving a duplicate behind).
export const REST_NOTIF_ID = 'andura-rest-end';
/** The target of a timed hold (hold_timer_v1): the same quiet buzz, only for the screen off. */
export const HOLD_NOTIF_ID = 'andura-hold-target';
// Its own Android channel: sound and vibration belong to the channel and cannot change
// once it exists, and the reminders keep theirs (nativePush.ts).
export const REST_CHANNEL_ID = 'andura-rest-vibrate';
const VIBRATION = [0, 250];
let channelReady = false;
async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android' || channelReady) return;
  await Notifications.setNotificationChannelAsync(REST_CHANNEL_ID, {
    name: t('restOverlay.notifTitle'),
    importance: Notifications.AndroidImportance.DEFAULT, // vibrates, no banner over the other app
    sound: null,
    enableVibrate: true,
    vibrationPattern: VIBRATION,
  });
  channelReady = true;
}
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

// Asked only while the app is on screen: the rest-end alert stays silent there, every
// other notification (reminders, coach) shows. Set once at module load, web/jest-guarded.
if (isNative) {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (n) => {
        const show = n.request.identifier !== REST_NOTIF_ID && n.request.identifier !== HOLD_NOTIF_ID;
        return {
          shouldShowAlert: show,
          shouldShowBanner: show,
          shouldShowList: show,
          shouldPlaySound: show,
          shouldSetBadge: false,
        };
      },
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

// Without "Alarms & reminders" Android may deliver the alert minutes late
// (setAndAllowWhileIdle). Android 14+ leaves it off for a new install and has no
// permission dialog for it, only a settings page. Offered once, during a rest (nothing
// else to tap); refused or ignored, the alert still comes, just less exact.
const EXACT_ASKED_KEY = 'andura-exact-alarm-asked';
function offerExactAlarms(): void {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 34 || AppState.currentState !== 'active') return;
  if (localStorage.getItem(EXACT_ASKED_KEY)) return;
  localStorage.setItem(EXACT_ASKED_KEY, '1');
  toast.show({
    message: t('restOverlay.exactAsk'),
    durationMs: 15_000,
    action: {
      label: t('restOverlay.exactCta'),
      onPress: () => { void Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM').catch(() => undefined); },
    },
  });
}

/**
 * Schedule the rest-end alert to fire in `seconds`, replacing any pending one
 * (same identifier). A non-positive duration is a no-op (nothing to wait for).
 *
 * @param seconds rest duration remaining until the alert should fire.
 */
export async function scheduleRestEndNotification(seconds: number): Promise<void> {
  return scheduleBuzz(REST_NOTIF_ID, 'restOverlay', seconds);
}

export async function scheduleHoldNotification(seconds: number): Promise<void> {
  return scheduleBuzz(HOLD_NOTIF_ID, 'setLog.hold', seconds);
}

async function scheduleBuzz(identifier: string, texts: 'restOverlay' | 'setLog.hold', seconds: number): Promise<void> {
  if (!isNative || !Number.isFinite(seconds) || seconds <= 0) return;
  // "Pauza intre seturi" off in Settings — or every notification off (the master switch
  // greys that row out, so it could not be turned off from there; audit 12-21).
  if (!useSettingsStore.getState().notificationsEnabled || !isNotificationEventOn('rest-timer')) return;
  // Measured from the call, not from when the queue reaches it (the first rest may
  // wait on the permission prompt).
  const endsAt = Date.now() + seconds * 1000;
  return serial(async () => {
    // Nobody is asked for permission in the middle of a hold.
    const granted = identifier === REST_NOTIF_ID ? await ensureRestNotifPermission() : (await Notifications.getPermissionsAsync()).granted;
    const left = Math.round((endsAt - Date.now()) / 1000);
    if (!granted || left <= 0) return;
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: t(`${texts}.notifTitle`),
        body: t(`${texts}.notifBody`),
        sound: false,
        // Without it expo marks a soundless notification silent: no vibration either.
        vibrate: VIBRATION,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: left,
        channelId: REST_CHANNEL_ID,
      },
    });
    if (identifier === REST_NOTIF_ID) offerExactAlarms();
  });
}

/**
 * Cancel the rest alert (early skip / next-set / session end / pause), and take it down
 * if it is already shown. Idempotent and memory-free: it also clears an alert scheduled
 * before an app kill.
 */
export async function cancelRestEndNotification(): Promise<void> {
  return cancelBuzz(REST_NOTIF_ID);
}

export async function cancelHoldNotification(): Promise<void> {
  return cancelBuzz(HOLD_NOTIF_ID);
}

async function cancelBuzz(identifier: string): Promise<void> {
  if (!isNative) return;
  return serial(async () => {
    await Notifications.cancelScheduledNotificationAsync(identifier);
    await Notifications.dismissNotificationAsync(identifier);
  });
}

/**
 * A rest that stops before its end takes its alert with it, whatever stopped it: sign out,
 * reset data and an account switch empty the store without the workout screen (the alert
 * lives in the OS, so it still buzzed). A rest that ran out keeps its alert only with the
 * app away: on screen he saw the end, and an alert Android is still holding back would
 * come in the middle of the set. The same check on every way in and out of the app: a
 * rest that is over has nothing left to say.
 */
export function installRestAlertCleanup(): () => void {
  const settle = (): void => {
    if ((useWorkoutStore.getState().restEndsAt ?? 0) <= Date.now()) void cancelRestEndNotification();
  };
  settle();
  const sub = AppState.addEventListener('change', settle);
  const unsubscribe = useWorkoutStore.subscribe((s, prev) => {
    if (prev.phase !== 'rest' || prev.sessionStart === null) return;
    if (s.phase === 'rest' && s.sessionStart !== null) return;
    if ((prev.restEndsAt ?? 0) <= Date.now() && AppState.currentState !== 'active') return;
    void cancelRestEndNotification();
  });
  return () => { sub.remove(); unsubscribe(); };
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
