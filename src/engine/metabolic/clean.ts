// Metabolic Engine — weigh-ins fit to estimate from. PURE: the log itself is never
// touched (the engine handles the slip, the account keeps what was typed). Every model
// gets the same cleaned series, so none of them wins on another's bad point.
import type { DatedValue } from './summary';
import { addDaysIso } from './summary';

export const CLEAN_RULES = {
  /** Same limits as the weigh-in form. */
  minKg: 30,
  maxKg: 250,
  /** Further than this from the neighbours' median = held (same as scaleEnergyBalance). */
  outlierFraction: 0.1,
  /** A second weigh-in this close to a held one confirms it: the body really is there. */
  confirmFraction: 0.03,
  /** Neighbours count within this many days, at most this many on each side. */
  neighbourDays: 21,
  neighboursPerSide: 3,
} as const;

export interface HeldWeighIn {
  date: string;
  reason: 'out-of-range' | 'unconfirmed';
}

export interface CleanWeighIns {
  kept: DatedValue[];
  held: HeldWeighIn[];
}

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/**
 * One weigh-in per date in, oldest first. With fewer than two neighbours nothing can be
 * judged, so the weigh-in stays (first days, or back on the scale after months away).
 */
export function cleanWeighIns(weights: readonly DatedValue[]): CleanWeighIns {
  const R = CLEAN_RULES;
  const held: HeldWeighIn[] = [];
  const inRange = weights.filter(([date, kg]) => {
    if (kg >= R.minKg && kg <= R.maxKg) return true;
    held.push({ date, reason: 'out-of-range' });
    return false;
  });
  const kept = inRange.filter(([date, kg], i) => {
    const from = addDaysIso(date, -R.neighbourDays);
    const to = addDaysIso(date, R.neighbourDays);
    const near = [
      ...inRange.slice(Math.max(0, i - R.neighboursPerSide), i),
      ...inRange.slice(i + 1, i + 1 + R.neighboursPerSide),
    ].filter(([d]) => d >= from && d <= to).map(([, v]) => v);
    if (near.length < 2) return true;
    const mid = median(near);
    if (Math.abs(kg - mid) <= R.outlierFraction * mid) return true;
    if (near.some((v) => Math.abs(v - kg) <= R.confirmFraction * kg)) return true;
    held.push({ date, reason: 'unconfirmed' });
    return false;
  });
  held.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { kept, held };
}
