// Metabolic Engine F1 — simple baselines B1/B2 for a fair comparison (see README.md).
import type { DayInput } from './model';
import { DEFAULT_PARAMS, Z80 } from './model';

const WINDOW = 28;
/**
 * How much of today's water is still there tomorrow, for the width of the range only.
 * An assumption, fixed on synthetic people (README "The 80% range of B2"), never on real data.
 */
const WATER_CARRY = 0.6;

interface Fit {
  /** Regression weight at the origin day. */
  atOrigin: number;
  /** kg/day. */
  slope: number;
  /** Half-width of the slope's 80% range (kg/day); NaN with < 3 weigh-ins. */
  slopeHalf80: number;
  weighIns: number;
}

/** Student t for a central 80% interval (series in 1/df; df need not be whole). */
function t80(df: number): number {
  const z = Z80;
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2);
}

/**
 * 80% half-width of an OLS slope when the errors are not independent: water carries over
 * from day to day, so close weigh-ins repeat each other. The plain formula takes each of
 * them as new evidence and comes out far too narrow.
 */
function slopeHalf80(xs: readonly number[], mx: number, sxx: number, sse: number): number {
  const n = xs.length;
  let explained = 0;
  let spread = 0;
  for (const a of xs) {
    for (const b of xs) {
      const r = WATER_CARRY ** Math.abs(a - b);
      const dd = (a - mx) * (b - mx);
      explained += (1 / n + dd / sxx) * r;
      spread += dd * r;
    }
  }
  const df = n - explained;
  return (t80(df) * Math.sqrt((sse / df) * spread)) / sxx;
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
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const r = (ys[i] ?? 0) - (my + slope * ((xs[i] ?? 0) - mx));
    sse += r * r;
  }
  const half = n > 2 && sxx > 0 ? slopeHalf80(xs, mx, sxx, sse) : Number.NaN;
  return { atOrigin: my + slope * (origin - mx), slope, slopeHalf80: half, weighIns: n };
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

export interface B2Fit {
  /** Fixed maintenance M, logged kcal/day. */
  maintenance: number;
  /** 80% range of M from the slope's 80% range (NaN with < 3 weigh-ins). */
  lo80: number;
  hi80: number;
  /** Trend slope, kg/day. */
  slope: number;
  /** Regression weight at the origin day. */
  atOrigin: number;
  loggedDays: number;
  weighIns: number;
}

/**
 * B2 maintenance at the origin, same windows as predictB2 (weigh-ins in
 * [origin-27, origin], logged intake in [origin-28, origin)). Null without a fit
 * or without any logged day.
 */
export function fitB2(days: readonly DayInput[], origin: number, rho = DEFAULT_PARAMS.rho): B2Fit | null {
  const fit = fitWindow(days, origin);
  if (!fit) return null;
  const logged: number[] = [];
  for (let t = Math.max(0, origin - WINDOW); t < origin; t++) {
    const i = days[t]?.intake ?? null;
    if (i !== null && Number.isFinite(i)) logged.push(i);
  }
  if (logged.length === 0) return null;
  const maintenance = logged.reduce((a, b) => a + b, 0) / logged.length - rho * fit.slope;
  const half = rho * fit.slopeHalf80;
  return {
    maintenance,
    lo80: maintenance - half,
    hi80: maintenance + half,
    slope: fit.slope,
    atOrigin: fit.atOrigin,
    loggedDays: logged.length,
    weighIns: fit.weighIns,
  };
}
