// Metabolic Engine F2 — one shared summary for the app feed and the dashboard page.
// Pure: dates are 'YYYY-MM-DD' strings, "today" is explicit. B2 is the official
// maintenance (D180); the Kalman engine runs in shadow next to it.
import type { B2Fit } from './baselines';
import { fitB2 } from './baselines';
import type { DayInput } from './model';
import { DEFAULT_PARAMS, Z80, estimate, predictWeight } from './model';
import type { MetabolicStatus } from './status';
import { STATUS_RULES, metabolicStatus } from './status';
import type { ValidationReport, Verdict } from './validate';
import { HORIZON, MIN_HISTORY, validate } from './validate';

/** [date 'YYYY-MM-DD', value]. */
export type DatedValue = readonly [string, number];

export type EnergyBand = 'deficit' | 'mentenanta' | 'surplus';

/** Logged kcal within ±this of maintenance count as maintenance. */
export const MAINTENANCE_BAND_KCAL = 150;
export const SERIES_MAX_DAYS = 365;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar arithmetic on a 'YYYY-MM-DD' date (UTC math, no time-zone drift). */
export function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n));
  return t.toISOString().slice(0, 10);
}

export interface MetabolicSeries {
  /** One entry per calendar day, first day with data .. today. */
  dates: string[];
  days: DayInput[];
}

/**
 * Daily series from dated weigh-ins + logged kcal, limited to the last `maxDays`
 * days up to `todayIso`. Last value per date wins. Today's intake is left out of
 * the model input: the day is still in progress.
 */
export function buildSeries(
  weights: readonly DatedValue[],
  kcal: readonly DatedValue[],
  todayIso: string,
  maxDays = SERIES_MAX_DAYS,
): MetabolicSeries {
  const first = addDaysIso(todayIso, -(maxDays - 1));
  const inWindow = (d: unknown): d is string => typeof d === 'string' && DATE_RE.test(d) && d >= first && d <= todayIso;
  const w = new Map<string, number>();
  const k = new Map<string, number>();
  for (const [d, v] of weights) if (inWindow(d) && Number.isFinite(v) && v > 0) w.set(d, v);
  for (const [d, v] of kcal) if (inWindow(d) && Number.isFinite(v) && v > 0) k.set(d, v);
  const all = [...w.keys(), ...k.keys()].sort();
  const dates: string[] = [];
  const days: DayInput[] = [];
  if (all.length === 0) return { dates, days };
  // Only CLOSED days can start a logging stretch: today's partial intake never does.
  const logStart = loggingStart([...k.keys()].filter((d) => d < todayIso).sort());
  // Keep the last weigh-in from the week before logging began as the starting anchor.
  const anchor = logStart ? [...w.keys()].filter((d) => d < logStart && d >= addDaysIso(logStart, -7)).sort().pop() : undefined;
  const start = anchor ?? logStart ?? (all[0] as string);
  for (let d = start; d <= todayIso; d = addDaysIso(d, 1)) {
    dates.push(d);
    days.push({ intake: d === todayIso ? null : (k.get(d) ?? null), weight: w.get(d) ?? null });
  }
  return { dates, days };
}

/** Longest gap (days) inside one stretch of food logging. */
export const LOGGING_GAP_DAYS = 14;

/**
 * First day of the latest continuous stretch of kcal logging (no gap over
 * LOGGING_GAP_DAYS). The model needs intake: weigh-ins from months without
 * logged food would be read as intake = running mean and wreck the fit and the
 * backtest. Null when nothing is logged.
 */
export function loggingStart(sortedKcalDates: readonly string[]): string | null {
  let i = sortedKcalDates.length - 1;
  if (i < 0) return null;
  while (i > 0 && addDaysIso(sortedKcalDates[i - 1] as string, LOGGING_GAP_DAYS + 1) > (sortedKcalDates[i] as string)) i--;
  return sortedKcalDates[i] as string;
}

/** Closed days with logged kcal needed before any metabolic estimate. */
export const MIN_LOGGED_DAYS = STATUS_RULES.minDays;

/**
 * Food log behind the estimates:
 * - 'short': fewer than MIN_LOGGED_DAYS closed logged days in the series (none included);
 * - 'paused': the last closed logged day is more than LOGGING_GAP_DAYS before today;
 * - 'ok'.
 * Anything but 'ok' → no B2, no engine, no backtest, status Calibrare (the weigh-ins
 * still chart). Today is never a closed day.
 */
export type FoodLogState = 'ok' | 'short' | 'paused';

/** B2 guards (Codex review 12-16): the formula is unchanged, only when it may speak. */
export const B2_RULES = {
  /** Weigh-ins inside the 28-day weight window. */
  minWeighIns: 4,
  /** Days between the first and the last of those weigh-ins. */
  minSpanDays: 14,
  /** Share of the intake window days (clipped to the series) with logged kcal. */
  minFoodCoverage: 0.7,
  /** Plausible maintenance, logged kcal/day. */
  minKcal: 800,
  maxKcal: 6000,
} as const;

/** Days of weigh-ins behind one B2 estimate. */
export const B2_WINDOW = 28;

/** fitB2 at the origin, or null when its data is too thin or the result implausible. */
export function guardedB2(days: readonly DayInput[], origin: number): B2Fit | null {
  const fit = fitB2(days, origin);
  if (!fit) return null;
  let first = -1;
  let last = -1;
  let n = 0;
  for (let t = Math.max(0, origin - B2_WINDOW + 1); t <= origin; t++) {
    if (days[t]?.weight == null) continue;
    n++;
    if (first < 0) first = t;
    last = t;
  }
  if (n < B2_RULES.minWeighIns || last - first < B2_RULES.minSpanDays) return null;
  const windowDays = origin - Math.max(0, origin - B2_WINDOW);
  if (windowDays <= 0 || fit.loggedDays / windowDays < B2_RULES.minFoodCoverage) return null;
  if (!(fit.maintenance >= B2_RULES.minKcal && fit.maintenance <= B2_RULES.maxKcal)) return null;
  return fit;
}

export function energyBand(kcal: number | null, maintenance: number | null): EnergyBand | null {
  if (kcal === null || maintenance === null || !Number.isFinite(kcal) || !Number.isFinite(maintenance)) return null;
  if (kcal < maintenance - MAINTENANCE_BAND_KCAL) return 'deficit';
  if (kcal > maintenance + MAINTENANCE_BAND_KCAL) return 'surplus';
  return 'mentenanta';
}

export interface EngineShadow {
  /** TDEE today, logged kcal/day, with its 80% model interval. */
  tdee: number;
  lo80: number;
  hi80: number;
  /** Trend weight per day (smoothed), aligned with series.dates. */
  trend: number[];
}

export interface MetabolicSummary {
  series: MetabolicSeries;
  /** Days with a weigh-in or logged kcal. */
  dataDays: number;
  weighIns: number;
  status: MetabolicStatus;
  /** Closed days with logged kcal in the series. */
  loggedDays: number;
  foodLog: FoodLogState;
  /** Official estimate (D180); null unless the food log is 'ok' and the B2 guards pass. */
  b2: B2Fit | null;
  /** Kalman engine, shadow only. */
  engine: EngineShadow | null;
  /** Pre-declared backtest; null until one full horizon fits. */
  validation: ValidationReport | null;
}

/** `backtest: false` skips the replay of history (slow on a phone, and the app never shows it). */
export function summarize(series: MetabolicSeries, opts: { backtest?: boolean } = {}): MetabolicSummary {
  const { days } = series;
  const origin = days.length - 1;
  let weighIns = 0;
  let dataDays = 0;
  let loggedDays = 0;
  let lastLogged = -1;
  days.forEach((d, i) => {
    if (d.weight !== null) weighIns++;
    if (d.weight !== null || d.intake !== null) dataDays++;
    if (d.intake !== null) {
      loggedDays++;
      lastLogged = i;
    }
  });
  const foodLog: FoodLogState =
    loggedDays > 0 && origin - lastLogged > LOGGING_GAP_DAYS ? 'paused' : loggedDays < MIN_LOGGED_DAYS ? 'short' : 'ok';
  if (foodLog !== 'ok') {
    return { series, dataDays, weighIns, status: 'Calibrare', loggedDays, foodLog, b2: null, engine: null, validation: null };
  }
  const b2 = guardedB2(days, origin);
  let engine: EngineShadow | null = null;
  if (weighIns > 0) {
    const e = estimate(days);
    const last = e.filtered[origin];
    if (last) {
      engine = {
        tdee: last.tMean,
        lo80: last.tMean - Z80 * last.tSd,
        hi80: last.tMean + Z80 * last.tSd,
        trend: e.smoothed.map((s) => s.wMean),
      };
    }
  }
  const validation = opts.backtest !== false && days.length > MIN_HISTORY + HORIZON ? validate(days) : null;
  const status = metabolicStatus({
    days: dataDays,
    weighIns,
    verification:
      validation && validation.horizons.length > 0
        ? {
            windows: validation.horizons.length,
            coverage80: validation.coverage80,
            maeEngine: validation.maeEngine,
            maeB2: validation.maeB2,
            maeB1: validation.maeB1,
            ci90: validation.ci90,
            verdict: validation.verdict,
          }
        : null,
  });
  return { series, dataDays, weighIns, status, loggedDays, foodLog, b2, engine, validation };
}

export interface TodayFigures {
  /** B2 maintenance with its 80% range (null while calibrating); lo/hi null when the range is unknown. */
  maintenance: { value: number; lo: number | null; hi: number | null } | null;
  /** Weigh-ins and logged days behind that number (0 without one). */
  weighIns: number;
  foodDays: number;
  /** B2 slope over the last 28 days, kg/week (null while calibrating). */
  trendKgWeek: number | null;
  /** Kalman shadow (null while calibrating). */
  engine: EngineShadow | null;
  /** Backtest verdict, once at least one horizon was tested. */
  verdict: Verdict | null;
  /** Backtest MAE, kg: engine vs the best baseline (min of B1, B2), null while calibrating. */
  accuracy: { maeEngine: number; maeBaseline: number; improvementPct: number } | null;
}

/** Shared by the dashboard and the feed so both show the same numbers. */
export function todayFigures(s: MetabolicSummary): TodayFigures {
  const calibrating = s.status === 'Calibrare';
  const b2 = s.b2;
  const v = s.validation && s.validation.horizons.length > 0 ? s.validation : null;
  const maeBaseline = v ? Math.min(v.maeB1, v.maeB2) : Number.NaN;
  return {
    maintenance:
      !calibrating && b2 && Number.isFinite(b2.maintenance)
        ? {
            value: b2.maintenance,
            lo: Number.isFinite(b2.lo80) ? b2.lo80 : null,
            hi: Number.isFinite(b2.hi80) ? b2.hi80 : null,
          }
        : null,
    weighIns: !calibrating && b2 ? b2.weighIns : 0,
    foodDays: !calibrating && b2 ? b2.loggedDays : 0,
    trendKgWeek: !calibrating && s.b2 ? s.b2.slope * 7 : null,
    engine: calibrating ? null : s.engine,
    verdict: v ? v.verdict : null,
    accuracy:
      !calibrating && v && Number.isFinite(v.maeEngine) && maeBaseline > 0
        ? { maeEngine: v.maeEngine, maeBaseline, improvementPct: (1 - v.maeEngine / maeBaseline) * 100 }
        : null,
  };
}

export interface PlanPrediction {
  /** Weight `horizon` days from today at the planned intake; lo/hi null when the range is unknown. */
  b2: { mean: number; lo: number | null; hi: number | null } | null;
  engine: { mean: number; lo80: number; hi80: number } | null;
}

/**
 * Prediction Lab: weight after `horizon` days at `plannedKcal`/day.
 * B2 range = the maintenance 80% range carried through; engine = its own 80%
 * predictive interval.
 */
export function predictPlan(s: MetabolicSummary, plannedKcal: number, horizon: number): PlanPrediction {
  const rho = DEFAULT_PARAMS.rho;
  const origin = s.series.days.length - 1;
  let b2: PlanPrediction['b2'] = null;
  if (s.b2) {
    const at = (m: number) => s.b2!.atOrigin + (horizon * (plannedKcal - m)) / rho;
    const mean = at(s.b2.maintenance);
    const a = at(s.b2.hi80);
    const b = at(s.b2.lo80);
    b2 = Number.isFinite(a) && Number.isFinite(b) ? { mean, lo: Math.min(a, b), hi: Math.max(a, b) } : { mean, lo: null, hi: null };
  }
  let engine: PlanPrediction['engine'] = null;
  if (s.engine && origin >= 0) {
    const p = predictWeight(s.series.days, origin, new Array<number>(horizon).fill(plannedKcal), horizon);
    const last = p[p.length - 1];
    if (last) engine = { mean: last.mean, lo80: last.lo80, hi80: last.hi80 };
  }
  return { b2, engine };
}
