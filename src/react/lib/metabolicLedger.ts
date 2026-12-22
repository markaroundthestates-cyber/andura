// ══ METABOLIC LEDGER — writes the due forecast and scores the closed windows ═══
// Called after a cloud pull and the Health Connect import (app open or the background job).

import { ledgerDue, ledgerReport, makeForecast, scoreForecast } from '../../engine/metabolic';
import { isEnabled } from '../../util/featureFlags.js';
import { useMetabolicStore } from '../stores/metabolicStore';
import { listOf } from './storeMerge';
import { readMetabolicInput } from './metabolicInput';
import { cloudCopyRead } from './storeSync';
import { localKey } from './useSessionsByDate';

/** The models read cleaned weigh-ins and honest holds: without those rules nothing is written. */
function on(): boolean {
  return isEnabled('metabolic_forecast_ledger_v1') && isEnabled('metabolic_clean_input_v1') && isEnabled('metabolic_honest_status_v1');
}

function ledger() {
  const s = useMetabolicStore.getState();
  // RTDB drops empty lists: a window without weigh-ins comes back without the field.
  return {
    forecasts: listOf(s.forecasts),
    scores: listOf(s.scores).map((x) => ({ ...x, weighIns: listOf(x.weighIns), intake: listOf(x.intake) })),
  };
}

/** Noon of a local date: the moment whose "today" is that date. */
function noonOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 12).getTime();
}

export function isLedgerDue(now: number = Date.now()): boolean {
  if (!on()) return false;
  const due = ledgerDue(ledger(), localKey(now));
  return due.freeze !== null || due.score.length > 0;
}

/**
 * Returns true when something was written. Waits (false) until the weigh-ins, the food and
 * the ledger itself were read from the cloud: a forecast is never rewritten, so one made on
 * half the data, or twice, would stay.
 */
export function runMetabolicLedger(now: number = Date.now()): boolean {
  if (!isLedgerDue(now) || !cloudCopyRead(['progres', 'nutrition', 'metabolic'])) return false;
  const l = ledger();
  const due = ledgerDue(l, localKey(now));
  const forecasts = [...l.forecasts];
  const scores = [...l.scores];
  if (due.freeze) {
    const asOf = readMetabolicInput(noonOf(due.freeze));
    forecasts.push(makeForecast(asOf.series, asOf.events, due.freeze, now));
  }
  if (due.score.length > 0) {
    const log = readMetabolicInput(now);
    for (const f of due.score) scores.push(scoreForecast(f, log, log.events, now));
  }
  useMetabolicStore.setState({ forecasts, scores });
  return true;
}

/** The last day whose food a written forecast was made from; null before the first one. */
export function sealedThrough(): string | null {
  return ledger().forecasts.reduce<string | null>((last, f) => (!f.skipped && (last === null || f.origin > last) ? f.origin : last), null);
}

/** Only how far the test is, never who leads (README). Null before the first forecast. */
export function ledgerProgress(now: number = Date.now()): { done: number; needed: number } | null {
  if (!on()) return null;
  const r = ledgerReport(ledger(), localKey(now));
  return r.windows.length > 0 ? { done: r.counted, needed: r.needed } : null;
}

