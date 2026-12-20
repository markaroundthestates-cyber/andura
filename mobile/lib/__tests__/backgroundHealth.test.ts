// Background Health Connect import (replaces Andura Bridge): pull the cloud first,
// import, then push only the stores that changed — never overwrite cloud data with
// a stale local copy, never write when nothing changed.
const calls: string[] = [];

jest.mock('expo-task-manager', () => ({
  isTaskRegisteredAsync: jest.fn(async () => false),
  unregisterTaskAsync: jest.fn(async () => undefined),
}));
jest.mock('../../modules/health-sync', () => ({
  scheduleHealthSync: jest.fn(async () => undefined),
  finishHealthSync: jest.fn(),
}));
jest.mock('../../../src/auth.js', () => ({ isAuthenticated: jest.fn(() => true) }));
jest.mock('../../../src/react/lib/storeSync', () => ({
  hydrateStoresFromCloud: jest.fn(async () => { calls.push('hydrate'); }),
  pushStoreNow: jest.fn(async (node: string) => { calls.push(`push:${node}`); return true; }),
  flushPendingStorePushes: jest.fn(async () => { calls.push('flush'); return true; }),
}));
jest.mock('../athleteWidget', () => ({ athleteWidgetStale: jest.fn(() => false), refreshAthleteWidgetLight: jest.fn(async () => undefined) }));
const mockLedger = jest.fn(() => false);
jest.mock('../../../src/react/lib/metabolicLedger', () => ({ runMetabolicLedger: () => mockLedger() }));
const mockSync = jest.fn();
jest.mock('../healthConnect', () => ({ syncHealthConnect: (...a: unknown[]) => mockSync(...a) }));

import { runBackgroundHealthImport, registerBackgroundHealthImport, HEALTH_SYNC_TASK, OLD_HEALTH_TASK } from '../backgroundHealth';
import { useNutritionStore } from '../../../src/react/stores/nutritionStore';
import * as TaskManager from 'expo-task-manager';
import { scheduleHealthSync } from '../../modules/health-sync';
import { isAuthenticated } from '../../../src/auth.js';
import { Platform } from 'react-native';
import { readFileSync } from 'fs';
import { join } from 'path';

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

it('the forecast ledger runs after the import and is sent; its failure never blocks the rest', async () => {
  mockSync.mockImplementation(async () => {
    calls.push('import');
    useNutritionStore.setState({ dailyLog: [{ dateISO: '2026-12-22', kcal: 1410 } as never] });
    return { ok: true, addedWeight: 0, addedKcal: 1 };
  });
  mockLedger.mockImplementationOnce(() => { calls.push('ledger'); return true; });
  await runBackgroundHealthImport();
  expect(calls).toEqual(['hydrate', 'import', 'ledger', 'push:metabolic', 'push:nutrition', 'flush']);
  calls.length = 0;
  mockLedger.mockImplementationOnce(() => { throw new Error('boom'); });
  await runBackgroundHealthImport();
  expect(calls).toEqual(['hydrate', 'import', 'push:nutrition', 'flush']);
});

it('does nothing when signed out', async () => {
  (isAuthenticated as jest.Mock).mockReturnValueOnce(false);
  expect(await runBackgroundHealthImport()).toBe(false);
  expect(calls).toEqual([]);
});

it('schedules every 2 h and removes the old alarm task only where it exists', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  await registerBackgroundHealthImport();
  expect(scheduleHealthSync).toHaveBeenCalledWith(120);
  expect(TaskManager.unregisterTaskAsync).not.toHaveBeenCalled();
  (TaskManager.isTaskRegisteredAsync as jest.Mock).mockResolvedValueOnce(true);
  await registerBackgroundHealthImport();
  expect(TaskManager.unregisterTaskAsync).toHaveBeenCalledWith(OLD_HEALTH_TASK);
  os.restore();
});

it('registers the headless task under the key the native worker starts, and reports the end even when it fails', async () => {
  const register = jest.fn();
  let finish: jest.Mock | undefined;
  jest.isolateModules(() => {
    // A fresh module registry has its own react-native.
    const rn = require('react-native');
    rn.Platform.OS = 'android';
    rn.AppRegistry.registerHeadlessTask = register;
    finish = require('../../modules/health-sync').finishHealthSync;
    require('../backgroundHealth');
  });
  expect(register).toHaveBeenCalledWith(HEALTH_SYNC_TASK, expect.any(Function));
  mockSync.mockRejectedValueOnce(new Error('boom'));
  await register.mock.calls[0][1]()();
  expect(finish).toHaveBeenCalledTimes(1);
  const worker = readFileSync(join(__dirname, '../../modules/health-sync/android/src/main/java/expo/modules/healthsync/HealthSyncWorker.kt'), 'utf8');
  expect(worker).toContain(`const val NAME = "${HEALTH_SYNC_TASK}"`);
});
