// Metabolic Engine F1 — Kalman filter + RTS smoother over (trend weight W, TDEE T).
// Pure: days are array indices, all inputs explicit. See README.md.

/** One calendar day. Weigh-in (if any) is taken before that day's intake. */
export interface DayInput {
  /** Logged kcal for the day; null = not logged (or partial day, excluded). */
  intake: number | null;
  /** Intake is a whole-meal/whole-day estimate: kept, with inflated variance. */
  estimate?: boolean;
  /** Morning scale weight (kg); null = no weigh-in. */
  weight: number | null;
}

export interface MetabolicParams {
  /** kcal per kg of trend weight change. */
  rho: number;
  /** Daily scale (water) noise sd, kg. */
  sigmaV: number;
  /** Intrinsic W process noise sd per day, kg. */
  sigmaW: number;
  /** TDEE random-walk sd per day, logged kcal. */
  sigmaT: number;
  /** Logging noise sd of a normal logged day, kcal. */
  intakeSd: number;
  /** Multiplier on intakeSd for estimate-flagged days. */
  estimateSdMultiplier: number;
  /** Intake sd used for a missing day (filled with the running mean). */
  missingIntakeSd: number;
  /** Logged days in the running mean used to fill missing days. */
  runningMeanDays: number;
  /** Prior mean of the initial TDEE (diffuse, causal — never peeks ahead). */
  priorTMean: number;
  /** Prior sd of the initial TDEE (diffuse). */
  priorTSd: number;
  /** Prior sd of the initial trend weight. */
  priorWSd: number;
}

export const DEFAULT_PARAMS: MetabolicParams = {
  rho: 7700,
  sigmaV: 0.7,
  sigmaW: 0.02,
  sigmaT: 20,
  intakeSd: 150,
  estimateSdMultiplier: 3,
  missingIntakeSd: 400,
  runningMeanDays: 14,
  priorTMean: 2000,
  priorTSd: 800,
  priorWSd: 3,
};

/** z for a central 80% interval. */
export const Z80 = 1.2815515655446004;

/** 2x2 symmetric covariance [[ww, wt], [wt, tt]]. */
export interface Cov {
  ww: number;
  wt: number;
  tt: number;
}

export interface GaussState {
  w: number;
  t: number;
  P: Cov;
}

export interface DayEstimate {
  wMean: number;
  wSd: number;
  tMean: number;
  tSd: number;
}

export interface FilterRun {
  /** Filtered state on day t (includes the day-t weigh-in). */
  filtered: GaussState[];
  /** Predicted state on day t before the day-t weigh-in. */
  predicted: GaussState[];
  /** Intake actually used for the t -> t+1 step (filled if missing). */
  intakeUsed: number[];
  /** Intake variance used for the t -> t+1 step. */
  intakeVar: number[];
}

function resolveParams(p?: Partial<MetabolicParams>): MetabolicParams {
  return { ...DEFAULT_PARAMS, ...(p ?? {}) };
}

/**
 * Intake used for each day + its variance. Strictly causal: missing days take
 * the running mean of previously logged days, or `initialFallback` (diffuse
 * prior `priorTMean`) before the first logged day. Never looks ahead.
 */
export function resolveIntakes(
  days: readonly DayInput[],
  params?: Partial<MetabolicParams>,
  initialFallback?: number,
): { intake: number[]; variance: number[]; lastFallback: number } {
  const p = resolveParams(params);
  const intake: number[] = [];
  const variance: number[] = [];
  const recent: number[] = [];
  let fallback = initialFallback !== undefined && Number.isFinite(initialFallback) ? initialFallback : p.priorTMean;
  for (const d of days) {
    if (d.intake !== null && Number.isFinite(d.intake)) {
      const sd = d.estimate ? p.intakeSd * p.estimateSdMultiplier : p.intakeSd;
      intake.push(d.intake);
      variance.push(sd * sd);
      recent.push(d.intake);
      if (recent.length > p.runningMeanDays) recent.shift();
      fallback = mean(recent);
    } else {
      intake.push(fallback);
      variance.push(p.missingIntakeSd * p.missingIntakeSd);
    }
  }
  return { intake, variance, lastFallback: fallback };
}

function mean(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return xs.length ? s / xs.length : 0;
}

/**
 * One day of dynamics: W += (I - T)/rho, T random walk.
 * EXTENSION POINT (not implemented, see README): a water/glycogen state driven by
 * intake increases would be added here. It cannot be validated on a cut history.
 */
export function transition(
  s: GaussState,
  intake: number,
  intakeVar: number,
  p: MetabolicParams,
): GaussState {
  const a = -1 / p.rho; // dW/dT
  const w = s.w + (intake - s.t) / p.rho;
  const t = s.t;
  // F P F^T with F = [[1, a], [0, 1]]
  const ww = s.P.ww + 2 * a * s.P.wt + a * a * s.P.tt;
  const wt = s.P.wt + a * s.P.tt;
  const tt = s.P.tt;
  const qW = p.sigmaW * p.sigmaW + intakeVar / (p.rho * p.rho);
  const qT = p.sigmaT * p.sigmaT;
  return { w, t, P: { ww: ww + qW, wt, tt: tt + qT } };
}

/** Joseph stabilized covariance update: preserves symmetry & PSD numerically. */
export function josephUpdate(s: GaussState, y: number, sigmaV: number): GaussState {
  const R = sigmaV * sigmaV;
  const S = s.P.ww + R;
  const kW = s.P.ww / S;
  const kT = s.P.wt / S;
  const r = y - s.w;
  const oneMinusKW = 1 - kW;
  const ww = oneMinusKW * oneMinusKW * s.P.ww + kW * kW * R;
  const wt = oneMinusKW * (s.P.wt - kT * s.P.ww) + kW * kT * R;
  const tt = kT * kT * s.P.ww - 2 * kT * s.P.wt + s.P.tt + kT * kT * R;
  return {
    w: s.w + kW * r,
    t: s.t + kT * r,
    P: { ww: Math.max(0, ww), wt, tt: Math.max(0, tt) },
  };
}

function initialState(days: readonly DayInput[], p: MetabolicParams): { state: GaussState; hasWeight: boolean } {
  const w0 = days[0]?.weight;
  const hasWeight = w0 !== null && w0 !== undefined && Number.isFinite(w0);
  const i0 = days[0]?.intake;
  // Strictly causal diffuse prior: uses only day-0 info (or priorTMean), never peeks ahead.
  const t0 = i0 !== null && i0 !== undefined && Number.isFinite(i0) ? i0 : p.priorTMean;
  return {
    state: { w: hasWeight ? w0 : 0, t: t0, P: { ww: p.priorWSd * p.priorWSd, wt: 0, tt: p.priorTSd * p.priorTSd } },
    hasWeight,
  };
}

/** Forward Kalman filter over all days (strictly causal). */
export function runFilter(days: readonly DayInput[], params?: Partial<MetabolicParams>): FilterRun {
  const p = resolveParams(params);
  const { intake, variance } = resolveIntakes(days, p);
  const filtered: GaussState[] = [];
  const predicted: GaussState[] = [];
  let { state: s, hasWeight } = initialState(days, p);
  for (let t = 0; t < days.length; t++) {
    if (t > 0) s = transition(s, intake[t - 1] ?? 0, variance[t - 1] ?? 0, p);
    const y = days[t]?.weight ?? null;
    if (!hasWeight && y !== null && Number.isFinite(y)) {
      // Anchor weight causally at the first observed weigh-in without peeking ahead.
      s = { w: y, t: s.t, P: { ww: p.priorWSd * p.priorWSd, wt: 0, tt: s.P.tt } };
      hasWeight = true;
    }
    predicted.push(s);
    if (y !== null && Number.isFinite(y)) s = josephUpdate(s, y, p.sigmaV);
    filtered.push(s);
  }
  return { filtered, predicted, intakeUsed: intake, intakeVar: variance };
}

/** Rauch-Tung-Striebel smoother over a filter run. */
export function smooth(run: FilterRun, params?: Partial<MetabolicParams>): GaussState[] {
  const p = resolveParams(params);
  const n = run.filtered.length;
  const out: GaussState[] = new Array<GaussState>(n);
  if (n === 0) return out;
  out[n - 1] = run.filtered[n - 1] as GaussState;
  const a = -1 / p.rho;
  for (let t = n - 2; t >= 0; t--) {
    const f = run.filtered[t] as GaussState;
    const pr = run.predicted[t + 1] as GaussState;
    const sn = out[t + 1] as GaussState;
    // C = P_f F^T Pp^-1
    const PfFt = {
      a11: f.P.ww + a * f.P.wt, // row W, col W
      a12: f.P.wt, // row W, col T
      a21: f.P.wt + a * f.P.tt, // row T, col W
      a22: f.P.tt,
    };
    const det = pr.P.ww * pr.P.tt - pr.P.wt * pr.P.wt;
    const i11 = pr.P.tt / det;
    const i12 = -pr.P.wt / det;
    const i22 = pr.P.ww / det;
    const c11 = PfFt.a11 * i11 + PfFt.a12 * i12;
    const c12 = PfFt.a11 * i12 + PfFt.a12 * i22;
    const c21 = PfFt.a21 * i11 + PfFt.a22 * i12;
    const c22 = PfFt.a21 * i12 + PfFt.a22 * i22;
    const dw = sn.w - pr.w;
    const dt = sn.t - pr.t;
    const dP = { ww: sn.P.ww - pr.P.ww, wt: sn.P.wt - pr.P.wt, tt: sn.P.tt - pr.P.tt };
    // P_s = P_f + C dP C^T
    const m11 = c11 * dP.ww + c12 * dP.wt;
    const m12 = c11 * dP.wt + c12 * dP.tt;
    const m21 = c21 * dP.ww + c22 * dP.wt;
    const m22 = c21 * dP.wt + c22 * dP.tt;
    out[t] = {
      w: f.w + c11 * dw + c12 * dt,
      t: f.t + c21 * dw + c22 * dt,
      P: {
        ww: f.P.ww + m11 * c11 + m12 * c12,
        wt: f.P.wt + m11 * c21 + m12 * c22,
        tt: f.P.tt + m21 * c21 + m22 * c22,
      },
    };
  }
  return out;
}

function toEstimate(s: GaussState): DayEstimate {
  return { wMean: s.w, wSd: Math.sqrt(Math.max(0, s.P.ww)), tMean: s.t, tSd: Math.sqrt(Math.max(0, s.P.tt)) };
}

/** Filter + smoother; per-day W and T mean/sd (smoothed uses all days). */
export function estimate(
  days: readonly DayInput[],
  params?: Partial<MetabolicParams>,
): { smoothed: DayEstimate[]; filtered: DayEstimate[] } {
  const run = runFilter(days, params);
  return { smoothed: smooth(run, params).map(toEstimate), filtered: run.filtered.map(toEstimate) };
}

export interface WeightPrediction {
  /** Days after the origin (1..horizon). */
  h: number;
  mean: number;
  /** Predictive sd of a scale reading (state + sigmaV). */
  sd: number;
  lo80: number;
  hi80: number;
}

/**
 * Predict scale weight for days origin+1 .. origin+horizon.
 * History = days[0..origin] (weigh-ins up to and including the origin day);
 * futureIntake[k] = planned intake of day origin+k (k = 0..horizon-1), null = unknown
 * (filled with the running mean, as in the filter).
 */
export function predictWeight(
  days: readonly DayInput[],
  origin: number,
  futureIntake: readonly (number | null)[],
  horizon = 14,
  params?: Partial<MetabolicParams>,
): WeightPrediction[] {
  const p = resolveParams(params);
  const hist = days.slice(0, origin + 1);
  const run = runFilter(hist, p);
  let s = run.filtered[run.filtered.length - 1];
  if (!s) return [];
  // Strictly causal: resolve history intakes first (excluding origin's future plan),
  // then resolve future plan starting from history's causal running mean.
  const histPast = hist.slice(0, origin);
  const { lastFallback } = resolveIntakes(histPast, p);
  const futureDays: DayInput[] = [];
  for (let k = 0; k < horizon; k++) futureDays.push({ intake: futureIntake[k] ?? null, weight: null });
  const { intake, variance } = resolveIntakes(futureDays, p, lastFallback);
  const out: WeightPrediction[] = [];
  for (let h = 1; h <= horizon; h++) {
    const idx = h - 1;
    s = transition(s, intake[idx] ?? 0, variance[idx] ?? 0, p);
    const sd = Math.sqrt(Math.max(0, s.P.ww) + p.sigmaV * p.sigmaV);
    out.push({ h, mean: s.w, sd, lo80: s.w - Z80 * sd, hi80: s.w + Z80 * sd });
  }
  return out;
}
