// ══ Background Health Connect import (replaces Andura Bridge) ══════════════════
// Android runs this task through its job scheduler (no notification, nothing on
// screen), roughly every MIN_INTERVAL_S and after a reboot, even when the app is
// closed. Each run: pull the cloud copy first (so a weight logged on the PWA is
// never overwritten), import Weight + Nutrition from Health Connect through the
// same merge as the foreground sync (today excluded, manual entries win), then push
// only the stores that changed. Needs the Health Connect background-read
// permission (requested by the Health Connect button on Android 14+).
//
// The task must be defined at module scope of the JS entry (mobile/index.js), so
// a headless launch by the OS finds it before any screen renders.
import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import { isAuthenticated } from '../../src/auth.js';
import {
  hydrateStoresFromCloud,
  pushStoreNow,
  flushPendingStorePushes,
} from '../../src/react/lib/storeSync';
import { useProgresStore } from '../../src/react/stores/progresStore';
import { useNutritionStore } from '../../src/react/stores/nutritionStore';
import { syncHealthConnect } from './healthConnect';
import { athleteWidgetStale, refreshAthleteWidgetLight } from './athleteWidget';

export const HEALTH_SYNC_TASK = 'andura-health-connect-import';
const MIN_INTERVAL_S = 2 * 60 * 60;

/** One background import. Returns true when new data was saved to the account. */
export async function runBackgroundHealthImport(): Promise<boolean> {
  if (!isAuthenticated()) return false;
  await hydrateStoresFromCloud();
  const weightsBefore = useProgresStore.getState().weightLog;
  const mealsBefore = useNutritionStore.getState().dailyLog;
  const res = await syncHealthConnect({ requestIfMissing: false });
  const weightsChanged = res.ok && useProgresStore.getState().weightLog !== weightsBefore;
  const mealsChanged = res.ok && useNutritionStore.getState().dailyLog !== mealsBefore;
  await Promise.all([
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
  TaskManager.defineTask(HEALTH_SYNC_TASK, async () => {
    try {
      return (await runBackgroundHealthImport())
        ? BackgroundFetch.BackgroundFetchResult.NewData
        : BackgroundFetch.BackgroundFetchResult.NoData;
    } catch {
      return BackgroundFetch.BackgroundFetchResult.Failed;
    }
  });
}

/** Schedule the import (idempotent). Called once the app has started. */
export async function registerBackgroundHealthImport(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const status = await BackgroundFetch.getStatusAsync();
    if (status !== BackgroundFetch.BackgroundFetchStatus.Available) return;
    if (await TaskManager.isTaskRegisteredAsync(HEALTH_SYNC_TASK)) return;
    await BackgroundFetch.registerTaskAsync(HEALTH_SYNC_TASK, {
      minimumInterval: MIN_INTERVAL_S,
      stopOnTerminate: false,
      startOnBoot: true,
    });
  } catch {
    // Scheduling is best-effort: the foreground import still runs on every open.
  }
}
