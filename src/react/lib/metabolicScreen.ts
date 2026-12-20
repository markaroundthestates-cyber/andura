// ══ METABOLIC SCREEN — one message out of the official reading ═════════════
// PURE apart from the stores read by readMetabolicInput. No weight-loss rate and no
// advice here on purpose: the screen answers one question, how much keeps the weight.

import { MIN_LOGGED_DAYS, addDaysIso } from '../../engine/metabolic/summary';
import { STATUS_RULES } from '../../engine/metabolic/status';
import { readMetabolic } from '../../engine/metabolic/reading';
import { isEnabled } from '../../util/featureFlags.js';
import { readMetabolicInput } from './metabolicInput';
import type { MetabolicInput } from './metabolicInput';

/** On only together with the rules it relies on, so it can never show an unguarded number. */
export function isMetabolicScreenOn(): boolean {
  return isEnabled('metabolic_screen_v1') && isEnabled('metabolic_clean_input_v1') && isEnabled('metabolic_honest_status_v1');
}

export type MetabolicView = (
  | { kind: 'need'; foodDays: number; weighIns: number }
  /** Enough history, but the last four weeks are too thin. */
  | { kind: 'thin' }
  | { kind: 'paused' }
  | { kind: 'adjusting'; last: { kcal: number; date: string } | null }
  | { kind: 'estimate'; kcal: number; range: { lo: number; hi: number } | null; weighIns: number; foodDays: number }
) & {
  /** Newest weigh-in of the last four weeks left out until another confirms it. */
  heldDate: string | null;
};

/** Finer than this would pretend to a precision the estimate does not have. */
const to10 = (n: number): number => Math.round(n / 10) * 10;

export function metabolicView(input: MetabolicInput): MetabolicView {
  const r = readMetabolic(input.series, input.events, { honest: true, backtest: false });
  const { summary: s, figures, hold } = r;
  const from = addDaysIso(input.today, -27);
  const heldDate = input.held.filter((h) => h.date >= from).pop()?.date ?? null;
  if (s.foodLog === 'paused') return { kind: 'paused', heldDate };
  if (r.status === 'Calibrare') {
    return {
      kind: 'need',
      foodDays: Math.max(0, MIN_LOGGED_DAYS - s.loggedDays),
      weighIns: Math.max(0, STATUS_RULES.minWeighIns - s.weighIns),
      heldDate,
    };
  }
  if (hold) {
    const last = hold.lastStableMaintenance;
    return { kind: 'adjusting', last: last ? { kcal: to10(last.value), date: last.asOfDate } : null, heldDate };
  }
  const m = figures.maintenance;
  if (!m) return { kind: 'thin', heldDate };
  return {
    kind: 'estimate',
    kcal: to10(m.value),
    range: m.lo !== null && m.hi !== null ? { lo: to10(m.lo), hi: to10(m.hi) } : null,
    weighIns: figures.weighIns,
    foodDays: figures.foodDays,
    heldDate,
  };
}

export function readMetabolicView(now?: number): MetabolicView {
  return metabolicView(readMetabolicInput(now));
}
