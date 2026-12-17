// Metabolic Engine V2 (Shadow) — Covariance-modulated Kalman filter + advisory CUSUM.
// Strictly diagonal PSD process noise Q_t >= 0, Joseph stabilized covariance updates,
// zero manual P.wt clamping, zero hardcoded physiological offsets.
import type { EventScheduleCaps, MetabolicEvent } from './events';
import { buildEventSchedule } from './events';
import type { DayEstimate, DayInput, FilterRun, GaussState, MetabolicParams, WeightPrediction } from './model';
import { DEFAULT_PARAMS, Z80, josephUpdate, resolveIntakes, smooth } from './model';

export interface CusumConfig {
  /** Allowance parameter k (in standardized innovation units). */
  k: number;
  /** Alarm threshold h (in standardized innovation units). */
  h: number;
}

export const DEFAULT_CUSUM: CusumConfig = {
  k: 0.5,
  h: 3.5,
};

export interface FilterRunV2 extends FilterRun {
  /** Advisory-only two-sided CUSUM alarm on day t (never mutates Q_t or P). */
  cusumAlarm: boolean[];
  /** Standardized innovation z_t = (y_t - w_{t|t-1}) / sqrt(S_t); null if no weigh-in. */
  zScore: (number | null)[];
  /** Normalized Innovation Squared z_t^2; null if no weigh-in. */
  nis: (number | null)[];
  /** Whether an explicit event kernel was active on day t. */
  eventActive: boolean[];
}

function transitionV2(
  s: GaussState,
  intake: number,
  intakeVar: number,
  extraQW: number,
  extraQT: number,
  p: MetabolicParams,
): GaussState {
  const a = -1 / p.rho;
  const w = s.w + (intake - s.t) / p.rho;
  const t = s.t;
  const ww = s.P.ww + 2 * a * s.P.wt + a * a * s.P.tt;
  const wt = s.P.wt + a * s.P.tt;
  const tt = s.P.tt;
  const qW = p.sigmaW * p.sigmaW + intakeVar / (p.rho * p.rho) + Math.max(0, extraQW);
  const qT = p.sigmaT * p.sigmaT + Math.max(0, extraQT);
  return { w, t, P: { ww: ww + qW, wt, tt: tt + qT } };
}

/**
 * Forward Kalman V2 filter (strictly causal).
 * Events with `dayIndex >= days.length` are ignored; caller controls causal visibility.
 */
export function runFilterV2(
  days: readonly DayInput[],
  events: readonly MetabolicEvent[] = [],
  params?: Partial<MetabolicParams>,
  caps?: Partial<EventScheduleCaps>,
  cusumCfg: CusumConfig = DEFAULT_CUSUM,
): FilterRunV2 {
  const p: MetabolicParams = { ...DEFAULT_PARAMS, ...(params ?? {}) };
  const { intake, variance } = resolveIntakes(days, p);
  const sched = buildEventSchedule(days.length, events, caps);

  const filtered: GaussState[] = [];
  const predicted: GaussState[] = [];
  const cusumAlarm: boolean[] = [];
  const zScore: (number | null)[] = [];
  const nis: (number | null)[] = [];

  const w0 = days[0]?.weight;
  let hasWeight = typeof w0 === 'number' && Number.isFinite(w0);
  const i0 = days[0]?.intake;
  const t0 = typeof i0 === 'number' && Number.isFinite(i0) ? i0 : p.priorTMean;
  let s: GaussState = {
    w: hasWeight ? (w0 as number) : 0,
    t: t0,
    P: { ww: p.priorWSd * p.priorWSd, wt: 0, tt: p.priorTSd * p.priorTSd },
  };

  let cPos = 0;
  let cNeg = 0;

  for (let t = 0; t < days.length; t++) {
    if (t > 0) {
      s = transitionV2(
        s,
        intake[t - 1] ?? 0,
        variance[t - 1] ?? 0,
        sched.qW[t - 1] ?? 0,
        sched.qT[t - 1] ?? 0,
        p,
      );
    }
    const y = days[t]?.weight ?? null;
    if (!hasWeight && y !== null && Number.isFinite(y)) {
      s = { w: y, t: s.t, P: { ww: p.priorWSd * p.priorWSd, wt: 0, tt: s.P.tt } };
      hasWeight = true;
    }
    predicted.push(s);

    if (y !== null && Number.isFinite(y)) {
      const S = s.P.ww + p.sigmaV * p.sigmaV;
      const z = (y - s.w) / Math.sqrt(S);
      zScore.push(z);
      nis.push(z * z);
      // Advisory two-sided CUSUM (reset gently when explicit event kernel absorbs shift).
      if (sched.active[t]) {
        cPos = 0;
        cNeg = 0;
        cusumAlarm.push(false);
      } else {
        cPos = Math.max(0, cPos + z - cusumCfg.k);
        cNeg = Math.max(0, cNeg - z - cusumCfg.k);
        cusumAlarm.push(cPos > cusumCfg.h || cNeg > cusumCfg.h);
      }
      s = josephUpdate(s, y, p.sigmaV);
    } else {
      zScore.push(null);
      nis.push(null);
      // Decay CUSUM slightly on missing weigh-in days without false reset.
      cusumAlarm.push(cPos > cusumCfg.h || cNeg > cusumCfg.h);
    }
    filtered.push(s);
  }

  return {
    filtered,
    predicted,
    intakeUsed: intake,
    intakeVar: variance,
    cusumAlarm,
    zScore,
    nis,
    eventActive: sched.active,
  };
}

function toEstimate(s: GaussState): DayEstimate {
  return { wMean: s.w, wSd: Math.sqrt(Math.max(0, s.P.ww)), tMean: s.t, tSd: Math.sqrt(Math.max(0, s.P.tt)) };
}

/** V2 filter + exact RTS smoother (for historical diagnostics ONLY — never prospective eval). */
export function estimateV2(
  days: readonly DayInput[],
  events: readonly MetabolicEvent[] = [],
  params?: Partial<MetabolicParams>,
  caps?: Partial<EventScheduleCaps>,
): { smoothed: DayEstimate[]; filtered: DayEstimate[]; run: FilterRunV2 } {
  const run = runFilterV2(days, events, params, caps);
  return {
    smoothed: smooth(run, params).map(toEstimate),
    filtered: run.filtered.map(toEstimate),
    run,
  };
}

/**
 * Strictly causal V2 weight forecast for days origin+1 .. origin+horizon.
 * Uses ONLY `days[0..origin]` and events with `dayIndex <= origin` (zero RTS smoother).
 */
export function predictWeightV2(
  days: readonly DayInput[],
  origin: number,
  futureIntake: readonly (number | null)[],
  events: readonly MetabolicEvent[] = [],
  horizon = 14,
  params?: Partial<MetabolicParams>,
  caps?: Partial<EventScheduleCaps>,
): WeightPrediction[] {
  const p: MetabolicParams = { ...DEFAULT_PARAMS, ...(params ?? {}) };
  const hist = days.slice(0, origin + 1);
  const causalEvents = events.filter((e) => e.dayIndex <= origin);
  const run = runFilterV2(hist, causalEvents, p, caps);
  let s = run.filtered[run.filtered.length - 1];
  if (!s) return [];

  const histPast = hist.slice(0, origin);
  const { lastFallback } = resolveIntakes(histPast, p);
  const futureDays: DayInput[] = [];
  for (let k = 0; k < horizon; k++) futureDays.push({ intake: futureIntake[k] ?? null, weight: null });
  const { intake, variance } = resolveIntakes(futureDays, p, lastFallback);
  const fullSched = buildEventSchedule(origin + horizon + 1, causalEvents, caps);

  const out: WeightPrediction[] = [];
  for (let h = 1; h <= horizon; h++) {
    const stepDay = origin + h - 1;
    s = transitionV2(
      s,
      intake[h - 1] ?? 0,
      variance[h - 1] ?? 0,
      fullSched.qW[stepDay] ?? 0,
      fullSched.qT[stepDay] ?? 0,
      p,
    );
    const sd = Math.sqrt(Math.max(0, s.P.ww) + p.sigmaV * p.sigmaV);
    out.push({ h, mean: s.w, sd, lo80: s.w - Z80 * sd, hi80: s.w + Z80 * sd });
  }
  return out;
}
