// Metabolic Engine F1 — honest validation harness (protocol pre-declared in README.md).
import { predictB1, predictB2 } from './baselines';
import type { DayInput, MetabolicParams } from './model';
import { DEFAULT_PARAMS, predictWeight } from './model';
import { createRng } from './rng';

export const HORIZON = 14;
export const MIN_HISTORY = 28;
export const WIN_REL = 0.9;
export const BOOT_BLOCK = 2;
export const BOOT_RESAMPLES = 4000;
/** Fewest horizons for a bootstrap CI (protocol amendment 2026-12-16, README). */
export const MIN_BOOT_HORIZONS = 4;

export interface HorizonResult {
  origin: number;
  weighIns: number;
  errEngine: number;
  errB1: number;
  errB2: number;
  /** Weigh-ins inside the engine's 80% interval. */
  covered: number;
}

export type Verdict = 'engine better' | 'ship the simple model' | 'insufficient data';

export interface TrackReport {
  horizons: HorizonResult[];
  maeEngine: number;
  maeB1: number;
  maeB2: number;
  /** Share of all horizon weigh-ins inside the engine's 80% interval. */
  coverage80: number;
  bestBaseline: 'B1' | 'B2';
  /** Mean per-horizon difference engine - best baseline (kg; negative = engine better). */
  meanDiff: number;
  /** 90% moving-block bootstrap CI of meanDiff; null with < 4 horizons or a single block start. */
  ci90: [number, number] | null;
  verdict: Verdict;
}

export interface ValidationReport extends TrackReport {
  /**
   * Genuine prospective (unconditional) track: futureIntake = null[] so only
   * information available at `origin` is used (no ex-post actual intakes, no RTS).
   */
  prospective: TrackReport;
}

function mean(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return xs.length ? s / xs.length : Number.NaN;
}

function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? Number.NaN;
  const b = sorted[hi] ?? Number.NaN;
  return a + (b - a) * (pos - lo);
}

/**
 * Moving-block bootstrap of the mean; returns the [5%, 95%] percentile CI.
 * Null with fewer than MIN_BOOT_HORIZONS values or a single distinct block start:
 * every resample would be the same series, a zero-width CI that proves nothing.
 */
export function blockBootstrapCI90(
  values: readonly number[],
  seed = 1216,
  block = BOOT_BLOCK,
  resamples = BOOT_RESAMPLES,
): [number, number] | null {
  const n = values.length;
  if (n < MIN_BOOT_HORIZONS) return null;
  const L = Math.min(block, n);
  const starts = n - L + 1;
  if (starts <= 1) return null;
  const rng = createRng(seed);
  const means: number[] = [];
  for (let r = 0; r < resamples; r++) {
    let s = 0;
    let k = 0;
    while (k < n) {
      const st = Math.floor(rng.next() * starts);
      for (let j = 0; j < L && k < n; j++, k++) s += values[st + j] ?? 0;
    }
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  return [quantile(means, 0.05), quantile(means, 0.95)];
}

export function summarizeTrack(horizons: HorizonResult[], totalW: number, totalCovered: number, seed: number): TrackReport {
  const maeEngine = mean(horizons.map((h) => h.errEngine));
  const maeB1 = mean(horizons.map((h) => h.errB1));
  const maeB2 = mean(horizons.map((h) => h.errB2));
  const bestBaseline: 'B1' | 'B2' = maeB1 <= maeB2 ? 'B1' : 'B2';
  const diffs = horizons.map((h) => h.errEngine - (bestBaseline === 'B1' ? h.errB1 : h.errB2));
  const meanDiff = mean(diffs);
  const ci90 = blockBootstrapCI90(diffs, seed);
  const maeBest = Math.min(maeB1, maeB2);
  let verdict: Verdict;
  if (!ci90) verdict = 'insufficient data';
  else if (maeEngine <= WIN_REL * maeBest && ci90[1] < 0) verdict = 'engine better';
  else verdict = 'ship the simple model';
  return {
    horizons,
    maeEngine,
    maeB1,
    maeB2,
    coverage80: totalW ? totalCovered / totalW : Number.NaN,
    bestBaseline,
    meanDiff,
    ci90,
    verdict,
  };
}

/**
 * Rolling-origin backtest: origins every 14 days, non-overlapping 14-day horizons.
 * Reports both conditional forecasting (ex-post actual intake supplied to Kalman & B2)
 * and genuine prospective forecasting (`prospective`: futureIntake = null[], zero ex-post data).
 */
export function validate(
  days: readonly DayInput[],
  params?: Partial<MetabolicParams>,
  seed = 1216,
): ValidationReport {
  const rho = params?.rho ?? DEFAULT_PARAMS.rho;
  const horizons: HorizonResult[] = [];
  let totalW = 0;
  let totalCovered = 0;
  const pHorizons: HorizonResult[] = [];
  let pTotalW = 0;
  let pTotalCovered = 0;
  const nullFuture: (number | null)[] = new Array<number | null>(HORIZON).fill(null);

  for (let origin = MIN_HISTORY; origin + HORIZON < days.length; origin += HORIZON) {
    const future: (number | null)[] = [];
    for (let k = 0; k < HORIZON; k++) future.push(days[origin + k]?.intake ?? null);
    const eng = predictWeight(days, origin, future, HORIZON, params);
    const b1 = predictB1(days, origin, HORIZON);
    const b2 = predictB2(days, origin, future, HORIZON, rho);
    const pEng = predictWeight(days, origin, nullFuture, HORIZON, params);
    const pB2 = predictB2(days, origin, nullFuture, HORIZON, rho);

    const eE: number[] = [];
    const e1: number[] = [];
    const e2: number[] = [];
    let covered = 0;
    const peE: number[] = [];
    const pe2: number[] = [];
    let pCovered = 0;
    for (let h = 1; h <= HORIZON; h++) {
      const y = days[origin + h]?.weight ?? null;
      if (y === null || !Number.isFinite(y)) continue;
      const pe = eng[h - 1];
      const ppe = pEng[h - 1];
      if (!pe || !ppe) continue;
      eE.push(Math.abs(pe.mean - y));
      e1.push(Math.abs((b1[h - 1] ?? Number.NaN) - y));
      e2.push(Math.abs((b2[h - 1] ?? Number.NaN) - y));
      if (y >= pe.lo80 && y <= pe.hi80) covered++;
      peE.push(Math.abs(ppe.mean - y));
      pe2.push(Math.abs((pB2[h - 1] ?? Number.NaN) - y));
      if (y >= ppe.lo80 && y <= ppe.hi80) pCovered++;
    }
    if (eE.length === 0) continue;
    horizons.push({ origin, weighIns: eE.length, errEngine: mean(eE), errB1: mean(e1), errB2: mean(e2), covered });
    totalW += eE.length;
    totalCovered += covered;
    pHorizons.push({ origin, weighIns: peE.length, errEngine: mean(peE), errB1: mean(e1), errB2: mean(pe2), covered: pCovered });
    pTotalW += peE.length;
    pTotalCovered += pCovered;
  }
  const conditional = summarizeTrack(horizons, totalW, totalCovered, seed);
  const prospective = summarizeTrack(pHorizons, pTotalW, pTotalCovered, seed);
  return { ...conditional, prospective };
}
