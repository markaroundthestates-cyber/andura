// ══ Background Health Connect import (replaces Andura Bridge) ══════════════════
// Android runs this task through WorkManager (modules/health-sync: no notification,
// nothing on screen), roughly every INTERVAL_MIN and after a reboot, even when the app
// is closed, only with network. The worker starts it as a headless JS task: without one,
// React Native fires no JS timers off screen and the import never finishes (which is
// why the older expo-background-fetch alarm never completed a run).
// Each run: pull the cloud copy first (so a weight logged on the PWA is
// never overwritten), import Weight + Nutrition from Health Connect through the
// same merge as the foreground sync (today excluded, manual entries win), then push
// only the stores that changed. Needs the Health Connect background-read
// permission (requested by the Health Connect button on Android 14+).
//
// The task must be registered at module scope of the JS entry (mobile/index.js), so
// a headless launch by the OS finds it before any screen renders.
import { AppRegistry, Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import { isAuthenticated } from '../../src/auth.js';
import {
  hydrateStoresFromCloud,
  pushStoreNow,
  flushPendingStorePushes,
} from '../../src/react/lib/storeSync';
import { useProgresStore } from '../../src/react/stores/progresStore';
import { useNutritionStore } from '../../src/react/stores/nutritionStore';
import { syncHealthConnect } from './healthConnect';
import { runMetabolicLedger } from '../../src/react/lib/metabolicLedger';
import { finishHealthSync, scheduleHealthSync } from '../modules/health-sync';
import { athleteWidgetStale, refreshAthleteWidgetLight } from './athleteWidget';

/** Same key as HealthSyncWorker.NAME. */
export const HEALTH_SYNC_TASK = 'andura-health-sync';
/** The expo-background-fetch task of APK <= 0.30, removed on the first start. */
export const OLD_HEALTH_TASK = 'andura-health-connect-import';
const INTERVAL_MIN = 2 * 60;

/** One background import. Returns true when new data was saved to the account. */
export async function runBackgroundHealthImport(): Promise<boolean> {
  if (!isAuthenticated()) return false;
  await hydrateStoresFromCloud();
  const weightsBefore = useProgresStore.getState().weightLog;
  const mealsBefore = useNutritionStore.getState().dailyLog;
  const res = await syncHealthConnect({ requestIfMissing: false });
  const weightsChanged = res.ok && useProgresStore.getState().weightLog !== weightsBefore;
  const mealsChanged = res.ok && useNutritionStore.getState().dailyLog !== mealsBefore;
  // Forecast ledger: after the import, so yesterday's weigh-in is in.
  // Its failure must not keep the weigh-ins below from being sent.
  let ledgerWritten = false;
  try { ledgerWritten = runMetabolicLedger(); } catch { /* tried again by the next run */ }
  await Promise.all([
    ledgerWritten ? pushStoreNow('metabolic') : Promise.resolve(true),
    weightsChanged ? pushStoreNow('progres') : Promise.resolve(true),
    mealsChanged ? pushStoreNow('nutrition') : Promise.resolve(true),
    // Anything the cloud pull itself scheduled (merges) leaves now, before the OS
    // suspends the process.
    flushPendingStorePushes(true),
  ]);
  // Home-screen widget: the imported weight/kcal, and the first run of a new day
  // rebuilds today's snapshot (the only re-plan this job ever does: once a day).
  if (weightsChanged || mealsChanged || athleteWidgetStale()) await refreshAthleteWidgetLight().catch(() => {});
  return weightsChanged || mealsChanged;
}

if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask(HEALTH_SYNC_TASK, () => async () => {
    // Best-effort: a failed run is retried by the next period.
    await runBackgroundHealthImport().catch(() => {});
    finishHealthSync();
  });
}

/** Schedule the import (idempotent). Called once the app has started. */
export async function registerBackgroundHealthImport(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await scheduleHealthSync(INTERVAL_MIN);
    if (await TaskManager.isTaskRegisteredAsync(OLD_HEALTH_TASK)) {
      await TaskManager.unregisterTaskAsync(OLD_HEALTH_TASK);
    }
  } catch {
    // Scheduling is best-effort: the foreground import still runs on every open.
  }
}
