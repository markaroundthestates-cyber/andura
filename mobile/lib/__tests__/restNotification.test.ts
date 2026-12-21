// ══ REST NOTIFICATION — one fixed alert, last call wins, re-armed on resume ══
// The OS rest alert lives under ONE identifier: rescheduling replaces it (a resume
// or a relaunch mid-rest never leaves a duplicate) and a cancel reaches an alert
// scheduled before an app kill. Schedules and cancels apply in call order, and
// rescheduleRestFromStore re-arms only a live rest with time left.

import * as Notifications from 'expo-notifications';
import {
  REST_NOTIF_ID,
  scheduleRestEndNotification,
  cancelRestEndNotification,
  rescheduleRestFromStore,
} from '../restNotification';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';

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
