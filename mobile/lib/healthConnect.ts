// ══ Native Android Health Connect integration ════════════════════════════════
// Reads Weight + Nutrition (kcal) directly from Android Health Connect inside
// Andura Native (replacing the standalone Andura Bridge app) and merges them
// through the shared `mergeHealthDays()` contract (src/react/lib/healthInbox.ts)
// so manual entries and explicit clears always win and today is excluded.
import { Platform } from 'react-native';
import {
  initialize,
  getSdkStatus,
  SdkAvailabilityStatus,
  getGrantedPermissions,
  requestPermission,
  readRecords,
} from 'react-native-health-connect';
import { mergeHealthDays } from '../../src/react/lib/healthInbox';
import { useProgresStore } from '../../src/react/stores/progresStore';
import { useNutritionStore } from '../../src/react/stores/nutritionStore';
import { useAppStore } from '../../src/react/stores/appStore';
import { getAuthState } from '../../src/auth.js';

// Health Connect belongs to the PHONE, Andura's data to the account: the automatic
// import fills only the account that first used it here. Another account on the same
// phone has to tap the Health button itself. Survives a sign-out on purpose.
const OWNER_KEY = 'health-connect-owner';
const LOCAL_OWNER = 'local'; // trained without an account; the first sign-in takes it over

function currentAccount(): string | null {
  return getAuthState()?.uid ?? (useAppStore.getState().isSkipAuth ? LOCAL_OWNER : null);
}

/** The phone's data was wiped with the account (delete): nobody inherits the import. */
export function disownHealthConnect(): void {
  localStorage.setItem(OWNER_KEY, 'none');
}

// A record that carries its own zone offset keeps the calendar day it was made on, also
// after the phone moved to another time zone.
function localIsoFromTs(ts: number, zone?: { totalSeconds?: number } | null): string {
  if (typeof zone?.totalSeconds === 'number') return new Date(ts + zone.totalSeconds * 1000).toISOString().slice(0, 10);
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export type HealthConnectSyncResult =
  | { ok: true; addedWeight: number; addedKcal: number }
  | { ok: false; reason: 'unsupported' | 'unavailable' | 'denied' | 'error' };

const REQUIRED_PERMISSIONS = [
  { accessType: 'read' as const, recordType: 'Weight' as const },
  { accessType: 'read' as const, recordType: 'Nutrition' as const },
];

// Android 14+ gates reads while Andura is not in the foreground (the overnight
// background import that replaces Andura Bridge) behind its own permission.
const BACKGROUND_PERMISSION = { accessType: 'read' as const, recordType: 'BackgroundAccessPermission' as const };
const wantsBackgroundPermission = (): boolean => Platform.OS === 'android' && Number(Platform.Version) >= 34;

type Zoned = { zoneOffset?: { totalSeconds?: number } | null; startZoneOffset?: { totalSeconds?: number } | null };

/** True when tapping the Health button would open the system permission screen: the app
 *  first says what it reads and where it goes. */
export async function healthPermissionMissing(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    if ((await getSdkStatus()) !== SdkAvailabilityStatus.SDK_AVAILABLE || !(await initialize())) return false;
    const granted = await getGrantedPermissions();
    const wanted = wantsBackgroundPermission() ? [...REQUIRED_PERMISSIONS, BACKGROUND_PERMISSION] : REQUIRED_PERMISSIONS;
    return wanted.some((w) => !granted.some((p) => p.accessType === w.accessType && p.recordType === w.recordType));
  } catch {
    return false; // the sync itself reports the failure
  }
}

/** Every page (the library returns at most 1000 records per read). */
async function readAll<T extends 'Weight' | 'Nutrition'>(type: T, timeRangeFilter: { operator: 'between'; startTime: string; endTime: string }) {
  let page = await readRecords(type, { timeRangeFilter });
  const records = [...(page.records ?? [])];
  while (page.pageToken) {
    page = await readRecords(type, { timeRangeFilter, pageToken: page.pageToken });
    records.push(...(page.records ?? []));
  }
  return records;
}

export async function syncHealthConnect(options?: {
  requestIfMissing?: boolean;
  days?: number;
}): Promise<HealthConnectSyncResult> {
  if (Platform.OS !== 'android') {
    return { ok: false, reason: 'unsupported' };
  }
  const requestIfMissing = options?.requestIfMissing ?? false;
  const days = options?.days ?? 14;
  const account = currentAccount();
  if (account === null) return { ok: false, reason: 'denied' };
  const owner = localStorage.getItem(OWNER_KEY);
  // No owner yet (a phone updated from an APK older than the owner key): the data may be the
  // previous account's, so only the explicit button claims it, never an automatic run.
  if (!requestIfMissing && owner !== account && owner !== LOCAL_OWNER) {
    return { ok: false, reason: 'denied' };
  }

  try {
    const status = await getSdkStatus();
    if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) {
      return { ok: false, reason: 'unavailable' };
    }
    const inited = await initialize();
    if (!inited) {
      return { ok: false, reason: 'unavailable' };
    }

    let granted: Awaited<ReturnType<typeof requestPermission>> = await getGrantedPermissions();
    const hasWeight = granted.some(
      (p) => p.accessType === 'read' && p.recordType === 'Weight',
    );
    const hasNutrition = granted.some(
      (p) => p.accessType === 'read' && p.recordType === 'Nutrition',
    );

    const hasBackground =
      !wantsBackgroundPermission() ||
      granted.some((p) => p.accessType === 'read' && p.recordType === 'BackgroundAccessPermission');

    // The explicit button also asks for the background permission when it is missing,
    // so a user who granted Weight + Nutrition earlier gets the overnight import too.
    if (!requestIfMissing) {
      // One of the two is enough: the user may have allowed (or kept) only that one.
      if (!hasWeight && !hasNutrition) return { ok: false, reason: 'denied' };
    } else if (!hasWeight || !hasNutrition || !hasBackground) {
      granted = await requestPermission(
        wantsBackgroundPermission() ? [...REQUIRED_PERMISSIONS, BACKGROUND_PERMISSION] : REQUIRED_PERMISSIONS,
      );
      const stillMissing =
        !granted.some((p) => p.accessType === 'read' && p.recordType === 'Weight') &&
        !granted.some((p) => p.accessType === 'read' && p.recordType === 'Nutrition');
      if (stillMissing) {
        return { ok: false, reason: 'denied' };
      }
    }

    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days - 1);
    const timeRangeFilter = {
      operator: 'between' as const,
      startTime: start.toISOString(),
      endTime: now.toISOString(),
    };

    // The read starts one day earlier: across time zones that first day may be partial.
    const firstDay = localIsoFromTs(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime());

    const daysMap: Record<string, { kg?: number; kcal?: number }> = {};

    // 1. Weight records -> the day's FIRST weigh-in (morning, fasted: the one a trend reads;
    //    an evening weigh-in carries the day's food and water), per local calendar day (kg).
    if (granted.some((p) => p.accessType === 'read' && p.recordType === 'Weight')) {
      const latestByDay = new Map<string, { ts: number; kg: number }>();
      for (const rec of await readAll('Weight', timeRangeFilter)) {
        const ts = Date.parse(rec.time);
        const kg = rec.weight?.inKilograms;
        if (!Number.isFinite(ts) || typeof kg !== 'number' || !Number.isFinite(kg) || kg < 30 || kg > 250) continue;
        const day = localIsoFromTs(ts, (rec as Zoned).zoneOffset);
        if (day < firstDay) continue;
        const prev = latestByDay.get(day);
        if (!prev || ts < prev.ts) {
          latestByDay.set(day, { ts, kg: Math.round(kg * 100) / 100 });
        }
      }
      for (const [day, val] of latestByDay.entries()) {
        daysMap[day] = { ...(daysMap[day] ?? {}), kg: val.kg };
      }
    }

    // 2. Nutrition records -> summed daily kcal per local calendar day.
    if (granted.some((p) => p.accessType === 'read' && p.recordType === 'Nutrition')) {
      const sumByDay = new Map<string, number>();
      // The same meal copied into Health Connect by a second app (same start, same kcal)
      // counts once; equal records of ONE app are separate portions.
      const firstSource = new Map<string, string>();
      for (const rec of await readAll('Nutrition', timeRangeFilter)) {
        // A meal belongs to the day it started (a whole-day record ends at the next midnight).
        const ts = Date.parse(rec.startTime || rec.endTime);
        const kcal = rec.energy?.inKilocalories;
        if (!Number.isFinite(ts) || typeof kcal !== 'number' || !Number.isFinite(kcal) || kcal <= 0) continue;
        const day = localIsoFromTs(ts, (rec as Zoned).startZoneOffset);
        if (day < firstDay) continue;
        const source = rec.metadata?.dataOrigin ?? '';
        const mealKey = `${ts}|${kcal}`;
        if ((firstSource.get(mealKey) ?? source) !== source) continue;
        firstSource.set(mealKey, source);
        sumByDay.set(day, (sumByDay.get(day) ?? 0) + kcal);
      }
      for (const [day, sum] of sumByDay.entries()) {
        const rounded = Math.round(sum);
        if (rounded > 0 && rounded <= 30000) {
          daysMap[day] = { ...(daysMap[day] ?? {}), kcal: rounded };
        }
      }
    }

    // Signed out or switched while Health Connect was answering: not this account's data.
    if (currentAccount() !== account) return { ok: false, reason: 'error' };
    if (owner !== account) localStorage.setItem(OWNER_KEY, account);

    const prevWeights = useProgresStore.getState().weightLog;
    const prevMeals = useNutritionStore.getState().dailyLog;
    const merged = mergeHealthDays(daysMap, prevWeights, prevMeals, now, { grow: true });

    const addedWeight =
      merged.weightLog !== prevWeights ? merged.weightLog.length - prevWeights.length : 0;
    const addedKcal =
      merged.dailyLog !== prevMeals
        ? merged.dailyLog.filter((e) => e.kcal != null).length -
          prevMeals.filter((e) => e.kcal != null).length
        : 0;

    if (merged.weightLog !== prevWeights) {
      useProgresStore.setState({ weightLog: merged.weightLog });
    }
    if (merged.dailyLog !== prevMeals) {
      useNutritionStore.setState({ dailyLog: merged.dailyLog });
    }

    return { ok: true, addedWeight: Math.max(0, addedWeight), addedKcal: Math.max(0, addedKcal) };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
