// ══ REST NOTIFICATION — one fixed alert, last call wins, re-armed on resume ══
// The OS rest alert lives under ONE identifier: rescheduling replaces it (a resume
// or a relaunch mid-rest never leaves a duplicate) and a cancel reaches an alert
// scheduled before an app kill. Schedules and cancels apply in call order, and
// rescheduleRestFromStore re-arms only a live rest with time left.

import { AppState, Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  REST_NOTIF_ID,
  REST_CHANNEL_ID,
  installRestAlertCleanup,
  scheduleRestEndNotification,
  cancelRestEndNotification,
  rescheduleRestFromStore,
  HOLD_NOTIF_ID,
} from '../restNotification';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { toast } from '../../../src/react/lib/toast';
import { buzzHoldTargetIn } from '../holdBuzz';

// Registered at import, before any mockClear.
const handler = (Notifications.setNotificationHandler as jest.Mock).mock.calls[0][0] as {
  handleNotification: (n: unknown) => Promise<Record<string, boolean>>;
};
const dismissMock = Notifications.dismissNotificationAsync as jest.Mock;
const channelMock = Notifications.setNotificationChannelAsync as jest.Mock;

const scheduleMock = Notifications.scheduleNotificationAsync as jest.Mock;
const cancelMock = Notifications.cancelScheduledNotificationAsync as jest.Mock;
const permMock = Notifications.getPermissionsAsync as jest.Mock;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

beforeEach(() => {
  scheduleMock.mockClear();
  cancelMock.mockClear();
  permMock.mockClear();
  dismissMock.mockClear();
});

it('schedules under the fixed identifier, so a reschedule replaces instead of adding', async () => {
  await scheduleRestEndNotification(90);
  await scheduleRestEndNotification(45);
  expect(scheduleMock).toHaveBeenCalledTimes(2);
  const [first, second] = scheduleMock.mock.calls.map((c) => c[0]);
  expect(first.identifier).toBe(REST_NOTIF_ID);
  expect(second.identifier).toBe(REST_NOTIF_ID);
  expect(first.trigger.seconds).toBe(90);
  expect(second.trigger.seconds).toBe(45);
});

it('cancels the fixed identifier even from a fresh module (an alert armed before an app kill)', async () => {
  let fresh: typeof import('../restNotification') | undefined;
  jest.isolateModules(() => {
    fresh = require('../restNotification');
  });
  await fresh!.cancelRestEndNotification();
  expect(cancelMock).toHaveBeenCalledWith(REST_NOTIF_ID);
});

it('a skip right after the set wins over the schedule still waiting on the permission', async () => {
  let grant: (v: { granted: boolean; canAskAgain: boolean }) => void = () => undefined;
  permMock.mockImplementationOnce(
    () =>
      new Promise((res) => {
        grant = res;
      }),
  );
  const order: string[] = [];
  scheduleMock.mockImplementationOnce(() => {
    order.push('schedule');
    return Promise.resolve(REST_NOTIF_ID);
  });
  cancelMock.mockImplementationOnce(() => {
    order.push('cancel');
    return Promise.resolve();
  });
  const scheduled = scheduleRestEndNotification(60);
  const cancelled = cancelRestEndNotification();
  await flush();
  expect(order).toEqual([]);
  grant({ granted: true, canAskAgain: true });
  await Promise.all([scheduled, cancelled]);
  expect(order).toEqual(['schedule', 'cancel']);
});

it('a non-positive duration schedules nothing', async () => {
  await scheduleRestEndNotification(0);
  await scheduleRestEndNotification(-5);
  expect(scheduleMock).not.toHaveBeenCalled();
});

describe('rescheduleRestFromStore', () => {
  it('re-arms a live rest for the time left', async () => {
    rescheduleRestFromStore({ phase: 'rest', sessionStart: Date.now() - 60_000, restEndsAt: Date.now() + 42_000 });
    await flush();
    expect(scheduleMock).toHaveBeenCalledTimes(1);
    expect(scheduleMock.mock.calls[0][0].identifier).toBe(REST_NOTIF_ID);
    expect(scheduleMock.mock.calls[0][0].trigger.seconds).toBeGreaterThanOrEqual(41);
    expect(scheduleMock.mock.calls[0][0].trigger.seconds).toBeLessThanOrEqual(42);
  });

  it('leaves a paused, finished or expired rest alone', async () => {
    rescheduleRestFromStore({ phase: 'idle', sessionStart: null, restEndsAt: null });
    rescheduleRestFromStore({ phase: 'logging', sessionStart: Date.now(), restEndsAt: null });
    rescheduleRestFromStore({ phase: 'rest', sessionStart: null, restEndsAt: Date.now() + 30_000 });
    rescheduleRestFromStore({ phase: 'rest', sessionStart: Date.now(), restEndsAt: Date.now() - 1_000 });
    await flush();
    expect(scheduleMock).not.toHaveBeenCalled();
  });
});

it('Settings "Pauza intre seturi" off: nothing is scheduled', async () => {
  localStorage.setItem('wv2-notif-event-rest-timer', '0');
  await scheduleRestEndNotification(90);
  expect(scheduleMock).not.toHaveBeenCalled();
  localStorage.removeItem('wv2-notif-event-rest-timer');
  await scheduleRestEndNotification(90);
  expect(scheduleMock).toHaveBeenCalledTimes(1);
});

it('every notification off (master switch): no rest alert either', async () => {
  useSettingsStore.setState({ notificationsEnabled: false } as never);
  await scheduleRestEndNotification(90);
  expect(scheduleMock).not.toHaveBeenCalled();
  useSettingsStore.setState({ notificationsEnabled: true } as never);
});

describe('app on screen: nothing but the countdown', () => {
  it('the rest alert shows nothing and makes no sound; other notifications still do', async () => {
    const rest = await handler.handleNotification({ request: { identifier: REST_NOTIF_ID } });
    expect(Object.values(rest)).toEqual([false, false, false, false, false]);
    expect(await handler.handleNotification({ request: { identifier: 'coach' } })).toMatchObject({ shouldShowAlert: true, shouldPlaySound: true });
  });
});

describe('one short vibration, no sound', () => {
  it('on its own channel; the content keeps the vibration a soundless one would lose', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await scheduleRestEndNotification(90);
    const req = scheduleMock.mock.calls[0][0];
    expect(req.content).toMatchObject({ sound: false, vibrate: [0, 250] });
    expect(req.trigger.channelId).toBe(REST_CHANNEL_ID);
    expect(REST_CHANNEL_ID).not.toBe('expo_notifications_fallback_notification_channel');
    expect(channelMock).toHaveBeenCalledWith(REST_CHANNEL_ID, expect.objectContaining({ sound: null, enableVibrate: true, vibrationPattern: [0, 250] }));
    jest.restoreAllMocks();
  });
});

describe('never in the middle of a set', () => {
  const start = Date.now() - 60_000;
  let change: (s: string) => void = () => undefined;
  let stop: () => void = () => undefined;
  const state = (s: string): void => { (AppState as { currentState: unknown }).currentState = s; };
  const resting = (left: number): void => { useWorkoutStore.setState({ phase: 'rest', sessionStart: start, restEndsAt: Date.now() + left, restInitialSec: 90 }); };
  const restOver = (): void => useWorkoutStore.getState().setRestState({ restEndsAt: null, restInitialSec: 0, pendingAdvance: false, phase: 'logging' });

  beforeEach(async () => {
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, cb: (s: string) => void) => {
      change = cb;
      return { remove: () => undefined };
    }) as never);
    resting(60_000);
    stop = installRestAlertCleanup();
    await flush();
    expect(cancelMock).not.toHaveBeenCalled(); // a rest still running keeps its alert
  });
  afterEach(() => {
    stop();
    jest.restoreAllMocks();
    useWorkoutStore.setState({ phase: 'idle', sessionStart: null, restEndsAt: null });
  });

  it('a rest that ends on screen takes the alert Android is still holding back', async () => {
    state('active');
    resting(-300);
    restOver();
    await flush();
    expect(cancelMock).toHaveBeenCalledWith(REST_NOTIF_ID);
  });

  it('a rest that ends with the app away keeps it; coming back takes it down', async () => {
    state('background');
    resting(-300);
    restOver();
    await flush();
    expect(cancelMock).not.toHaveBeenCalled();
    state('active');
    change('active');
    await flush();
    expect(cancelMock).toHaveBeenCalledWith(REST_NOTIF_ID);
    expect(dismissMock).toHaveBeenCalledWith(REST_NOTIF_ID);
  });

  it('leaving the app mid-rest keeps it; leaving after the end does not', async () => {
    change('background');
    await flush();
    expect(cancelMock).not.toHaveBeenCalled();
    resting(-300);
    change('background');
    await flush();
    expect(cancelMock).toHaveBeenCalled();
  });

  it('reopened from the icon after the end: the notification goes too', async () => {
    resting(-300);
    stop();
    stop = installRestAlertCleanup();
    await flush();
    expect(dismissMock).toHaveBeenCalledWith(REST_NOTIF_ID);
  });
});

describe('exact timing (Android 14+)', () => {
  const on = (version: number): void => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version as never);
    (AppState as { currentState: unknown }).currentState = 'active';
  };
  beforeEach(() => { localStorage.removeItem('andura-exact-alarm-asked'); toast.clear(); });
  afterEach(() => { jest.restoreAllMocks(); toast.clear(); });

  it('asked once, opens the system page, and the alert is scheduled either way', async () => {
    on(34);
    const intent = jest.spyOn(Linking, 'sendIntent').mockRejectedValue(new Error('no such page'));
    await scheduleRestEndNotification(90);
    expect(scheduleMock).toHaveBeenCalledTimes(1);
    const [ask] = toast.getSnapshot();
    ask!.action!.onPress();
    expect(intent).toHaveBeenCalledWith('android.settings.REQUEST_SCHEDULE_EXACT_ALARM');
    toast.clear();
    await scheduleRestEndNotification(90);
    expect(scheduleMock).toHaveBeenCalledTimes(2);
    expect(toast.getSnapshot()).toHaveLength(0);
  });

  it('Android 13 and older grant it at install: nothing to ask', async () => {
    on(33);
    await scheduleRestEndNotification(90);
    expect(toast.getSnapshot()).toHaveLength(0);
  });

  it('the app declares it, and not the Play-restricted USE_EXACT_ALARM', () => {
    const perms: string[] = require('../../app.json').expo.android.permissions;
    expect(perms).toContain('android.permission.SCHEDULE_EXACT_ALARM');
    expect(perms).not.toContain('android.permission.USE_EXACT_ALARM');
  });
});

describe('the target of a timed hold', () => {
  it('buzzes with the screen off on the quiet rest channel, says nothing on screen, never touches the rest', async () => {
    buzzHoldTargetIn(40);
    await flush();
    expect(scheduleMock).toHaveBeenCalledTimes(1);
    const [req] = scheduleMock.mock.calls[0];
    expect(req).toMatchObject({ identifier: HOLD_NOTIF_ID, content: { sound: false, vibrate: [0, 250] }, trigger: { seconds: 40, channelId: REST_CHANNEL_ID } });
    expect(await handler.handleNotification({ request: { identifier: HOLD_NOTIF_ID } })).toMatchObject({ shouldShowBanner: false, shouldPlaySound: false });
    buzzHoldTargetIn(null);
    await flush();
    expect(cancelMock).toHaveBeenCalledWith(HOLD_NOTIF_ID);
    expect(cancelMock).not.toHaveBeenCalledWith(REST_NOTIF_ID);
  });

  it('asks for no permission in the middle of the hold', async () => {
    permMock.mockResolvedValueOnce({ granted: false, canAskAgain: true });
    const ask = Notifications.requestPermissionsAsync as jest.Mock;
    ask.mockClear();
    buzzHoldTargetIn(40);
    await flush();
    expect(ask).not.toHaveBeenCalled();
    expect(scheduleMock).not.toHaveBeenCalled();
  });
});
