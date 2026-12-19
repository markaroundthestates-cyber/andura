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

function localIsoFromTs(ts: number): string {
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

export async function syncHealthConnect(options?: {
  requestIfMissing?: boolean;
  days?: number;
}): Promise<HealthConnectSyncResult> {
  if (Platform.OS !== 'android') {
    return { ok: false, reason: 'unsupported' };
  }
  const requestIfMissing = options?.requestIfMissing ?? false;
  const days = options?.days ?? 14;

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
    if (!hasWeight || !hasNutrition || (requestIfMissing && !hasBackground)) {
      if (!requestIfMissing) {
        return { ok: false, reason: 'denied' };
      }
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
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
    const timeRangeFilter = {
      operator: 'between' as const,
      startTime: start.toISOString(),
      endTime: now.toISOString(),
    };

    const daysMap: Record<string, { kg?: number; kcal?: number }> = {};

    // 1. Weight records -> latest measurement per local calendar day (in kg).
    if (granted.some((p) => p.accessType === 'read' && p.recordType === 'Weight')) {
      const weightRes = await readRecords('Weight', { timeRangeFilter });
      const latestByDay = new Map<string, { ts: number; kg: number }>();
      for (const rec of weightRes.records ?? []) {
        const ts = Date.parse(rec.time);
        const kg = rec.weight?.inKilograms;
        if (!Number.isFinite(ts) || typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0 || kg > 700) continue;
        const day = localIsoFromTs(ts);
        const prev = latestByDay.get(day);
        if (!prev || ts >= prev.ts) {
          latestByDay.set(day, { ts, kg: Math.round(kg * 100) / 100 });
        }
      }
      for (const [day, val] of latestByDay.entries()) {
        daysMap[day] = { ...(daysMap[day] ?? {}), kg: val.kg };
      }
    }

    // 2. Nutrition records -> summed daily kcal per local calendar day.
    if (granted.some((p) => p.accessType === 'read' && p.recordType === 'Nutrition')) {
      const nutRes = await readRecords('Nutrition', { timeRangeFilter });
      const sumByDay = new Map<string, number>();
      for (const rec of nutRes.records ?? []) {
        const ts = Date.parse(rec.endTime || rec.startTime);
        const kcal = rec.energy?.inKilocalories;
        if (!Number.isFinite(ts) || typeof kcal !== 'number' || !Number.isFinite(kcal) || kcal <= 0) continue;
        const day = localIsoFromTs(ts);
        sumByDay.set(day, (sumByDay.get(day) ?? 0) + kcal);
      }
      for (const [day, sum] of sumByDay.entries()) {
        const rounded = Math.round(sum);
        if (rounded > 0 && rounded <= 30000) {
          daysMap[day] = { ...(daysMap[day] ?? {}), kcal: rounded };
        }
      }
    }

    const prevWeights = useProgresStore.getState().weightLog;
    const prevMeals = useNutritionStore.getState().dailyLog;
    const merged = mergeHealthDays(daysMap, prevWeights, prevMeals, now);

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
