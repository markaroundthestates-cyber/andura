// Background Health Connect import (replaces Andura Bridge): pull the cloud first,
// import, then push only the stores that changed — never overwrite cloud data with
// a stale local copy, never write when nothing changed.
const calls: string[] = [];

jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
}));
jest.mock('expo-background-fetch', () => ({
  BackgroundFetchResult: { NewData: 2, NoData: 1, Failed: 3 },
  BackgroundFetchStatus: { Available: 3 },
  getStatusAsync: jest.fn(async () => 3),
  registerTaskAsync: jest.fn(async () => undefined),
}));
jest.mock('../../../src/auth.js', () => ({ isAuthenticated: jest.fn(() => true) }));
jest.mock('../../../src/react/lib/storeSync', () => ({
  hydrateStoresFromCloud: jest.fn(async () => { calls.push('hydrate'); }),
  pushStoreNow: jest.fn(async (node: string) => { calls.push(`push:${node}`); return true; }),
  flushPendingStorePushes: jest.fn(async () => { calls.push('flush'); return true; }),
}));
const mockSync = jest.fn();
jest.mock('../healthConnect', () => ({ syncHealthConnect: (...a: unknown[]) => mockSync(...a) }));

import { runBackgroundHealthImport, registerBackgroundHealthImport, HEALTH_SYNC_TASK } from '../backgroundHealth';
import { useNutritionStore } from '../../../src/react/stores/nutritionStore';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import { isAuthenticated } from '../../../src/auth.js';
import { Platform } from 'react-native';

beforeEach(() => {
  calls.length = 0;
  mockSync.mockReset();
});

it('pulls the cloud before importing, then pushes only the changed store', async () => {
  mockSync.mockImplementation(async () => {
    calls.push('import');
    useNutritionStore.setState({ dailyLog: [...useNutritionStore.getState().dailyLog, { dateISO: '2026-12-18', kcal: 1430 } as never] });
    return { ok: true, addedWeight: 0, addedKcal: 1 };
  });
  expect(await runBackgroundHealthImport()).toBe(true);
  expect(calls).toEqual(['hydrate', 'import', 'push:nutrition', 'flush']);
  expect(mockSync).toHaveBeenCalledWith({ requestIfMissing: false });
});

it('writes nothing of its own when Health Connect has nothing new', async () => {
  mockSync.mockImplementation(async () => { calls.push('import'); return { ok: true, addedWeight: 0, addedKcal: 0 }; });
  expect(await runBackgroundHealthImport()).toBe(false);
  expect(calls).toEqual(['hydrate', 'import', 'flush']);
});

it('does nothing when signed out', async () => {
  (isAuthenticated as jest.Mock).mockReturnValueOnce(false);
  expect(await runBackgroundHealthImport()).toBe(false);
  expect(calls).toEqual([]);
});

it('schedules the task once, surviving app close and reboot', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  await registerBackgroundHealthImport();
  expect(BackgroundFetch.registerTaskAsync).toHaveBeenCalledWith(HEALTH_SYNC_TASK, expect.objectContaining({ stopOnTerminate: false, startOnBoot: true }));
  (TaskManager.isTaskRegisteredAsync as jest.Mock).mockResolvedValueOnce(true);
  (BackgroundFetch.registerTaskAsync as jest.Mock).mockClear();
  await registerBackgroundHealthImport();
  expect(BackgroundFetch.registerTaskAsync).not.toHaveBeenCalled();
  os.restore();
});
