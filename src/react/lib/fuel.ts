// What the body brings into today's session besides what the user says: yesterday's food
// against what he usually eats, and what the scale did lately. A long cut is already in
// the plan through the scale deficit (scaleEnergyBalance), so food counts here only when
// the day before was unusually low FOR HIM — against maintenance, every day of a cut would.
import { useNutritionStore } from '../stores/nutritionStore';
import { resolveEnergyMagnitude } from './engineWrappers.nutrition';
import { KCAL_PER_KG } from '../../engine/scaleEnergyBalance.js';
import { getComputedReadinessScore } from '../../engine/readiness.js';
import { isEnabled } from '../../util/featureFlags.js';
import { now as clockNow } from '../../engine/clock.js';
import { todDate } from '../../db.js';

const USUAL_DAYS = 14;
const USUAL_MIN_DAYS = 7;
/** Older days say what he ate in another phase, not now. */
const USUAL_MAX_AGE_DAYS = 28;

function yesterdayISO(nowMs: number): string {
  const d = new Date(nowMs);
  d.setDate(d.getDate() - 1);
  return todDate(d);
}

/** Median kcal of his last logged days before `dateISO`; null under a week of logs. */
export function usualKcalBefore(dateISO: string): number | null {
  const from = new Date(`${dateISO}T12:00:00`);
  from.setDate(from.getDate() - USUAL_MAX_AGE_DAYS);
  const oldest = isEnabled('dp_usual_food_recent_v1') ? todDate(from) : '';
  const kcals = useNutritionStore.getState().dailyLog
    .filter((e) => e.dateISO < dateISO && e.dateISO >= oldest && typeof e.kcal === 'number' && e.kcal > 0)
    .sort((a, b) => (a.dateISO < b.dateISO ? 1 : -1))
    .slice(0, USUAL_DAYS)
    .map((e) => e.kcal as number)
    .sort((a, b) => a - b);
  return kcals.length >= USUAL_MIN_DAYS ? kcals[Math.floor(kcals.length / 2)] ?? null : null;
}

/** Today's readiness score with yesterday's food read from the nutrition store. */
export function readinessWithFuel(maintenanceKcal: number | null, proteinG: number | null): number | null {
  const usual = isEnabled('dp_readiness_food_v1') ? usualKcalBefore(yesterdayISO(clockNow())) : null;
  return getComputedReadinessScore(usual ?? maintenanceKcal, proteinG, undefined, useNutritionStore.getState().getDaily);
}

export interface FuelSummary {
  /** Yesterday's kcal, when logged. */
  kcal: number | null;
  /** Yesterday against his usual day; null without a usual. */
  food: 'low' | 'usual' | 'high' | null;
  /** Scale trend, kg per week (negative = losing); null when the plan does not count it. */
  kgPerWeek: number | null;
}

/** What the energy screen shows as already counted. Null when there is nothing to show. */
export function fuelSummary(nowMs: number = clockNow()): FuelSummary | null {
  const yDate = yesterdayISO(nowMs);
  const raw = useNutritionStore.getState().getDaily(yDate)?.kcal;
  const kcal = typeof raw === 'number' && raw > 0 ? Math.round(raw) : null;
  const usual = kcal === null ? null : usualKcalBefore(yDate);
  const ratio = kcal !== null && usual ? kcal / usual : null;
  // The reading the plan uses: none on maintenance or in the first weeks of a phase.
  const energy = resolveEnergyMagnitude(nowMs);
  const kgPerWeek = energy?.source === 'scale' && energy.kcalPerDay !== undefined
    ? Math.round((-energy.kcalPerDay * 70) / KCAL_PER_KG) / 10 : null;
  if (kcal === null && kgPerWeek === null) return null;
  return { kcal, food: ratio === null ? null : ratio < 0.85 ? 'low' : ratio > 1.2 ? 'high' : 'usual', kgPerWeek };
}
