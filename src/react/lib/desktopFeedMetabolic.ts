// ══ DESKTOP FEED — metabolic block (D178 / D180) ═══════════════════════════
// Loaded lazily by desktopFeed.ts, ONLY when the user turned on "Date metabolice
// in feed" (separate opt-in, OFF by default: health data). Packs the dated weight
// log + logged kcal of the last 365 days for the metabolic.html dashboard, plus
// today's B2 maintenance (official estimate, D180), the status and the same
// headline figures the dashboard shows (todayFigures). TDEE is in logged kcal.

import { useProgresStore } from '../stores/progresStore';
import { useNutritionStore } from '../stores/nutritionStore';
import { addDaysIso, buildSeries, energyBand, summarize, todayFigures, SERIES_MAX_DAYS } from '../../engine/metabolic/summary';
import type { DatedValue, EnergyBand } from '../../engine/metabolic/summary';
import type { MetabolicStatus } from '../../engine/metabolic/status';
import type { Verdict } from '../../engine/metabolic/validate';
import { resolveActivePhase } from './phaseResolution';
import { localKey } from './useSessionsByDate';

export interface DesktopFeedMetabolic {
  v: 1;
  /** Publisher's local date (YYYY-MM-DD) the figures were computed for; the dashboard computes on it. */
  refDate: string;
  /** [local date, kg] — 1 decimal, one per date, oldest first. */
  weights: Array<[string, number]>;
  /** [local date, logged kcal] — integer, one per date, oldest first. */
  kcal: Array<[string, number]>;
  phase?: string;
  /** Last closed day: logged kcal + band vs today's maintenance (only with both). */
  yesterday?: { kcal: number; energy: EnergyBand };
  today?: {
    /** Logged so far today (partial day: no energy band). */
    kcal?: number;
    maintenance?: number;
    status?: MetabolicStatus;
    /** 'paused' = no closed logged day in the last LOGGING_GAP_DAYS days: estimates suspended (status Calibrare). Omitted otherwise. */
    foodLog?: 'paused';
    /** B2 80% half-width, logged kcal/day (not while calibrating; omitted when unknown). */
    maintenanceRange?: number;
    /** B2 slope over the last 28 days, kg/week, 2 decimals (not while calibrating). */
    trendKgWeek?: number;
    /** Kalman shadow TDEE, logged kcal/day (not while calibrating). */
    engine?: number;
    /** Engine 80% half-width, logged kcal/day (not while calibrating). */
    engineRange?: number;
    /** Backtest verdict, once a horizon was tested. */
    engineVerdict?: Verdict;
    /** Backtest MAE of the engine, kg, 2 decimals (not while calibrating). */
    maeEngine?: number;
    /** Backtest MAE of the best baseline (min of B1, B2), kg, 2 decimals. */
    maeBaseline?: number;
    /** (1 - maeEngine / maeBaseline) * 100, 1 decimal; negative = engine worse. */
    improvementPct?: number;
    /** Weigh-in dates in the last 28 days (today included). */
    weighIns28?: number;
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Latest write per date (ts/editedAt), dates inside [first, today], sorted. */
function latestPerDate<T>(
  rows: readonly T[],
  date: (r: T) => unknown,
  value: (r: T) => unknown,
  stamp: (r: T) => number,
  first: string,
  today: string,
  round: (n: number) => number,
): Array<[string, number]> {
  const best = new Map<string, { v: number; ts: number }>();
  for (const r of rows) {
    const d = date(r);
    const v = value(r);
    if (typeof d !== 'string' || !DATE_RE.test(d) || d < first || d > today) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    const ts = stamp(r);
    const prev = best.get(d);
    if (!prev || ts >= prev.ts) best.set(d, { v: round(v), ts });
  }
  return [...best.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, { v }]) => [d, v]);
}

function stampOf(r: { ts?: unknown; editedAt?: unknown }): number {
  const e = typeof r.editedAt === 'number' ? r.editedAt : 0;
  const t = typeof r.ts === 'number' ? r.ts : 0;
  return Math.max(e, t);
}

/** Same rounding as the dashboard text (toFixed); -0 → 0. */
function round(n: number, decimals: number): number {
  return Number(n.toFixed(decimals)) + 0;
}

/** Never throws; a broken piece is just left out. */
export function buildMetabolicBlock(now: number = Date.now()): DesktopFeedMetabolic {
  const today = localKey(now);
  const d = new Date(now);
  const first = localKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (SERIES_MAX_DAYS - 1)).getTime());
  const block: DesktopFeedMetabolic = { v: 1, refDate: today, weights: [], kcal: [] };
  try {
    block.weights = latestPerDate(
      useProgresStore.getState().weightLog ?? [],
      (r) => r.date, (r) => r.kg, stampOf, first, today,
      (n) => Math.round(n * 10) / 10,
    );
  } catch {
    // no weights
  }
  try {
    block.kcal = latestPerDate(
      useNutritionStore.getState().dailyLog ?? [],
      (r) => r.dateISO, (r) => r.kcal, stampOf, first, today,
      Math.round,
    );
  } catch {
    // no kcal
  }
  try {
    const phase = resolveActivePhase();
    if (phase) block.phase = phase;
  } catch {
    // unknown phase
  }
  try {
    const todayBlock: NonNullable<DesktopFeedMetabolic['today']> = {};
    const kcalToday = block.kcal.find(([dd]) => dd === today)?.[1] ?? null;
    if (kcalToday !== null) todayBlock.kcal = kcalToday;
    const s = summarize(buildSeries(block.weights, block.kcal as DatedValue[], today));
    // Same figures as the dashboard. Calibrare = too few days/weigh-ins for an honest
    // number → no maintenance, trend, engine or accuracy. Today is a partial day: no energy band.
    const f = todayFigures(s);
    if (f.maintenance) {
      todayBlock.maintenance = Math.round(f.maintenance.value);
      const { lo, hi } = f.maintenance;
      const half = lo !== null && hi !== null ? Math.round((hi - lo) / 2) : 0;
      if (half > 0) todayBlock.maintenanceRange = half;
      const yIso = addDaysIso(today, -1);
      const kcalY = block.kcal.find(([dd]) => dd === yIso)?.[1] ?? null;
      const energyY = energyBand(kcalY, f.maintenance.value);
      if (kcalY !== null && energyY) block.yesterday = { kcal: kcalY, energy: energyY };
    }
    todayBlock.status = s.status;
    if (s.foodLog === 'paused') todayBlock.foodLog = 'paused';
    if (f.trendKgWeek !== null && Number.isFinite(f.trendKgWeek)) todayBlock.trendKgWeek = round(f.trendKgWeek, 2);
    if (f.engine && Number.isFinite(f.engine.tdee)) {
      todayBlock.engine = Math.round(f.engine.tdee);
      const half = Math.round((f.engine.hi80 - f.engine.lo80) / 2);
      if (Number.isFinite(half)) todayBlock.engineRange = half;
    }
    if (f.verdict) todayBlock.engineVerdict = f.verdict;
    if (f.accuracy) {
      todayBlock.maeEngine = round(f.accuracy.maeEngine, 2);
      todayBlock.maeBaseline = round(f.accuracy.maeBaseline, 2);
      todayBlock.improvementPct = round(f.accuracy.improvementPct, 1);
    }
    const from28 = addDaysIso(today, -27);
    todayBlock.weighIns28 = block.weights.filter(([dd]) => dd >= from28).length;
    block.today = todayBlock;
  } catch {
    // no today block
  }
  return block;
}
