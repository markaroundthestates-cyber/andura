// Metabolic Engine F1 — status of the estimate (see README.md "Status").

export type MetabolicStatus = 'Calibrare' | 'Provizoriu' | 'Validat';

export interface VerificationSummary {
  /** Non-overlapping 14-day windows with at least one weigh-in. */
  windows: number;
  /** Share of weigh-ins inside the engine's 80% interval (0..1). */
  coverage80: number;
  maeEngine: number;
  maeB2: number;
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
  if (
    v &&
    v.windows >= STATUS_RULES.minWindows &&
    v.coverage80 >= STATUS_RULES.coverageLo &&
    v.coverage80 <= STATUS_RULES.coverageHi &&
    v.maeEngine < v.maeB2
  ) {
    return 'Validat';
  }
  return 'Provizoriu';
}
