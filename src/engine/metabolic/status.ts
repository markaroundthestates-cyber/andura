// Metabolic Engine F1 — status of the estimate (aligned with D180 win rule).
import type { Verdict } from './validate';
import { WIN_REL } from './validate';

export type MetabolicStatus = 'Calibrare' | 'Provizoriu' | 'Validat';

export interface VerificationSummary {
  /** Non-overlapping 14-day windows with at least one weigh-in. */
  windows: number;
  /** Share of weigh-ins inside the engine's 80% interval (0..1). */
  coverage80: number;
  maeEngine: number;
  maeB2: number;
  maeB1?: number;
  ci90?: [number, number] | null;
  verdict?: Verdict;
}

export const STATUS_RULES = {
  minDays: 14,
  minWeighIns: 6,
  minWindows: 4,
  coverageLo: 0.65,
  coverageHi: 0.95,
} as const;

export function metabolicStatus(input: {
  days: number;
  weighIns: number;
  verification?: VerificationSummary | null;
}): MetabolicStatus {
  if (input.days < STATUS_RULES.minDays || input.weighIns < STATUS_RULES.minWeighIns) return 'Calibrare';
  const v = input.verification;
  if (!v || v.windows < STATUS_RULES.minWindows) return 'Provizoriu';
  if (!(v.coverage80 >= STATUS_RULES.coverageLo && v.coverage80 <= STATUS_RULES.coverageHi)) return 'Provizoriu';
  if (v.verdict !== undefined) {
    return v.verdict === 'engine better' ? 'Validat' : 'Provizoriu';
  }
  const maeBest = v.maeB1 !== undefined && Number.isFinite(v.maeB1) ? Math.min(v.maeB1, v.maeB2) : v.maeB2;
  const ciOk = v.ci90 !== undefined ? v.ci90 !== null && v.ci90[1] < 0 : true;
  if (v.maeEngine <= WIN_REL * maeBest && ciOk) return 'Validat';
  return 'Provizoriu';
}
