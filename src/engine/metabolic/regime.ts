// Metabolic Engine V2 — Orthogonal METABOLIC REGIME & Official B2 Transition Policy.
// Keeps MODEL STATUS (CALIBRATING | PROVISIONAL | VALIDATED) completely independent
// from METABOLIC REGIME (INSUFFICIENT_DATA | STABLE | TRANSITION) and B2_READY.
import type { B2Fit } from './baselines';
import { fitB2 } from './baselines';
import type { DayInput } from './model';
import { STATUS_RULES } from './status';
import type { FoodLogState } from './summary';
import { B2_RULES } from './summary';

export type MetabolicRegime = 'INSUFFICIENT_DATA' | 'STABLE' | 'TRANSITION';

export interface LastStableAnchor {
  value: number;
  lo: number | null;
  hi: number | null;
  asOfDate: string;
}

export interface RegimeState {
  regime: MetabolicRegime;
  /** True only when regime is STABLE AND B2 has a clean post-transition window. */
  b2Ready: boolean;
  /** Index of the first clean day after the most recent transition ended (0 if none). */
  cleanWindowStart: number;
  /** Dated pre-transition stable B2 reference (shown as secondary context while suspended). */
  lastStableMaintenance: LastStableAnchor | null;
  /** Official live B2 (null during TRANSITION or before B2_READY). */
  officialB2: B2Fit | null;
}

export const REGIME_RULES = {
  /** Clean days after last event kernel / CUSUM alarm before exiting TRANSITION. */
  settleDays: 10,
  /** Minimum weigh-ins inside the settle period to confirm stability. */
  settleMinWeighIns: 3,
} as const;

/**
 * Guarded B2 restricted to days `[max(minIndex, origin - 28), origin]`.
 * Enforces mandatory post-transition clipping so contaminated transition weigh-ins
 * never pollute live official B2.
 */
export function guardedB2Clipped(
  days: readonly DayInput[],
  origin: number,
  minIndex: number,
): B2Fit | null {
  if (origin < minIndex) return null;
  // Slice so fitB2 cannot see any weigh-ins or intakes prior to minIndex.
  const slice = days.slice(minIndex, origin + 1);
  const localOrigin = slice.length - 1;
  const fit = fitB2(slice, localOrigin);
  if (!fit) return null;
  let first = -1;
  let last = -1;
  let n = 0;
  for (let t = Math.max(0, localOrigin - 27); t <= localOrigin; t++) {
    if (slice[t]?.weight == null) continue;
    n++;
    if (first < 0) first = t;
    last = t;
  }
  if (n < B2_RULES.minWeighIns || last - first < B2_RULES.minSpanDays) return null;
  const windowDays = localOrigin - Math.max(0, localOrigin - 28);
  if (windowDays <= 0 || fit.loggedDays / windowDays < B2_RULES.minFoodCoverage) return null;
  if (!(fit.maintenance >= B2_RULES.minKcal && fit.maintenance <= B2_RULES.maxKcal)) return null;
  return fit;
}

/**
 * Evaluate METABOLIC REGIME + B2_READY + dated historical anchor.
 * Strictly causal up to `origin = days.length - 1`.
 */
export function evaluateRegime(input: {
  days: readonly DayInput[];
  dates: readonly string[];
  foodLog: FoodLogState;
  weighIns: number;
  eventActive: readonly boolean[];
  cusumAlarm: readonly boolean[];
}): RegimeState {
  const { days, dates, foodLog, weighIns, eventActive, cusumAlarm } = input;
  const n = days.length;
  const origin = n - 1;

  if (foodLog !== 'ok' || n < STATUS_RULES.minDays || weighIns < STATUS_RULES.minWeighIns) {
    return {
      regime: 'INSUFFICIENT_DATA',
      b2Ready: false,
      cleanWindowStart: 0,
      lastStableMaintenance: null,
      officialB2: null,
    };
  }

  // Find the most recent day with an active event kernel or CUSUM alarm.
  let lastPerturbed = -1;
  for (let t = 0; t <= origin; t++) {
    if (eventActive[t] || cusumAlarm[t]) lastPerturbed = t;
  }

  // No perturbation ever observed -> STABLE, unclipped B2.
  if (lastPerturbed < 0) {
    const officialB2 = guardedB2Clipped(days, origin, 0);
    return {
      regime: 'STABLE',
      b2Ready: officialB2 !== null,
      cleanWindowStart: 0,
      lastStableMaintenance: null,
      officialB2,
    };
  }

  // Find the start of the most recent contiguous perturbation block (for historical anchor).
  let blockStart = lastPerturbed;
  while (blockStart > 0 && (eventActive[blockStart - 1] || cusumAlarm[blockStart - 1])) {
    blockStart--;
  }
  let lastStableMaintenance: LastStableAnchor | null = null;
  if (blockStart > 0) {
    const preFit = guardedB2Clipped(days, blockStart - 1, 0);
    const asOfDate = dates[blockStart - 1];
    if (preFit && asOfDate) {
      lastStableMaintenance = {
        value: preFit.maintenance,
        lo: Number.isFinite(preFit.lo80) ? preFit.lo80 : null,
        hi: Number.isFinite(preFit.hi80) ? preFit.hi80 : null,
        asOfDate,
      };
    }
  }

  const cleanWindowStart = lastPerturbed + 1;
  const cleanDays = origin - lastPerturbed;
  let cleanWeighIns = 0;
  for (let t = cleanWindowStart; t <= origin; t++) {
    if (days[t]?.weight !== null && days[t]?.weight !== undefined) cleanWeighIns++;
  }

  const inTransition =
    cleanDays < REGIME_RULES.settleDays || cleanWeighIns < REGIME_RULES.settleMinWeighIns;

  if (inTransition) {
    return {
      regime: 'TRANSITION',
      b2Ready: false,
      cleanWindowStart,
      lastStableMaintenance,
      officialB2: null,
    };
  }

  // STABLE, but B2_READY requires clean post-transition window meeting all B2 guards.
  const officialB2 = guardedB2Clipped(days, origin, cleanWindowStart);
  return {
    regime: 'STABLE',
    b2Ready: officialB2 !== null,
    cleanWindowStart,
    lastStableMaintenance: officialB2 ? null : lastStableMaintenance,
    officialB2,
  };
}
