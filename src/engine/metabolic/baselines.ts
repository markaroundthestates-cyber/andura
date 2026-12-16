// Metabolic Engine F1 — simple baselines B1/B2 for a fair comparison (see README.md).
import type { DayInput } from './model';
import { DEFAULT_PARAMS } from './model';

const WINDOW = 28;

interface Fit {
  /** Regression weight at the origin day. */
  atOrigin: number;
  /** kg/day. */
  slope: number;
}

/** OLS over the weigh-ins in days [origin-27, origin]. Null with < 2 weigh-ins. */
function fitWindow(days: readonly DayInput[], origin: number): Fit | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let t = Math.max(0, origin - WINDOW + 1); t <= origin; t++) {
    const y = days[t]?.weight ?? null;
    if (y !== null && Number.isFinite(y)) {
      xs.push(t);
      ys.push(y);
    }
  }
  if (xs.length < 2) return null;
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] ?? 0) - mx;
    sxy += dx * ((ys[i] ?? 0) - my);
    sxx += dx * dx;
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  return { atOrigin: my + slope * (origin - mx), slope };
}

function lastWeight(days: readonly DayInput[], origin: number): number {
  for (let t = origin; t >= 0; t--) {
    const y = days[t]?.weight ?? null;
    if (y !== null && Number.isFinite(y)) return y;
  }
  return Number.NaN;
}

/** B1: linear trend of the last 28 days of weigh-ins, extrapolated h = 1..horizon. */
export function predictB1(days: readonly DayInput[], origin: number, horizon = 14): number[] {
  const fit = fitWindow(days, origin);
  const out: number[] = [];
  for (let h = 1; h <= horizon; h++) out.push(fit ? fit.atOrigin + fit.slope * h : lastWeight(days, origin));
  return out;
}

/**
 * B2: fixed maintenance M = mean logged kcal - rho * slope over the last 28 days;
 * prediction = regression weight at origin + sum(I_future - M) / rho.
 * Unknown future intake is taken as the 28-day mean.
 */
export function predictB2(
  days: readonly DayInput[],
  origin: number,
  futureIntake: readonly (number | null)[],
  horizon = 14,
  rho = DEFAULT_PARAMS.rho,
): number[] {
  const fit = fitWindow(days, origin);
  const logged: number[] = [];
  for (let t = Math.max(0, origin - WINDOW); t < origin; t++) {
    const i = days[t]?.intake ?? null;
    if (i !== null && Number.isFinite(i)) logged.push(i);
  }
  const out: number[] = [];
  if (!fit || logged.length === 0) {
    for (let h = 1; h <= horizon; h++) out.push(fit ? fit.atOrigin + fit.slope * h : lastWeight(days, origin));
    return out;
  }
  const meanI = logged.reduce((a, b) => a + b, 0) / logged.length;
  const M = meanI - rho * fit.slope;
  let cum = 0;
  for (let h = 1; h <= horizon; h++) {
    cum += ((futureIntake[h - 1] ?? meanI) - M) / rho;
    out.push(fit.atOrigin + cum);
  }
  return out;
}
