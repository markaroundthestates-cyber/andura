// Metabolic Engine — the one official reading of today: what may be shown and what is
// on hold. The feed and the app screen both go through it, so they cannot disagree.
import type { B2Fit } from './baselines';
import { buildEventSchedule } from './events';
import type { MetabolicEvent } from './events';
import type { RegimeState } from './regime';
import { evaluateRegime } from './regime';
import type { MetabolicStatus } from './status';
import type { MetabolicSeries, MetabolicSummary, TodayFigures } from './summary';
import { B2_WINDOW, summarize, todayFigures } from './summary';
import { runFilterV2 } from './v2';

export interface DatedEvent {
  date: string;
  kind: MetabolicEvent['kind'];
}

export interface MetabolicReading {
  summary: MetabolicSummary;
  status: MetabolicStatus;
  /** Set while the official number is suspended by a declared change. */
  hold: RegimeState | null;
  figures: TodayFigures;
}

/**
 * `honest` = metabolic_honest_status_v1:
 * - 'Validat' is never earned from a replay of history (the backtest knows the calories
 *   eaten after the prediction date);
 * - a hold suspends the trend and the shadow engine too, not only B2;
 * - after a hold, B2 and its trend come from the clean days alone;
 * - only DECLARED changes hold the number. The CUSUM alarm stays advisory: on synthetic
 *   stable people weighing daily it hid the number 12% of the time with 0.7 kg scale
 *   noise and 63% with 1 kg (README "Why the alarm does not hold the number").
 */
export function readMetabolic(
  series: MetabolicSeries,
  events: readonly DatedEvent[],
  opts: { honest: boolean; backtest?: boolean },
): MetabolicReading {
  const summary = summarize(series, { backtest: opts.backtest ?? true });
  const index = new Map(series.dates.map((d, i) => [d, i] as const));
  const causal: MetabolicEvent[] = [];
  for (const e of events) {
    const dayIndex = index.get(e.date);
    if (dayIndex !== undefined) causal.push({ dayIndex, kind: e.kind });
  }
  let state: RegimeState | null = null;
  if (causal.length > 0 && summary.foodLog === 'ok') {
    const run = opts.honest ? null : runFilterV2(series.days, causal);
    state = evaluateRegime({
      days: series.days,
      dates: series.dates,
      foodLog: summary.foodLog,
      weighIns: summary.weighIns,
      eventActive: run ? run.eventActive : buildEventSchedule(series.days.length, causal).active,
      cusumAlarm: run ? run.cusumAlarm : [],
    });
  }
  let hold = state !== null && (state.regime === 'TRANSITION' || !state.b2Ready) ? state : null;
  // Too little data, or a full clean window that still gives no number: missing logs are
  // the reason, not the change, and the screen must say so.
  if (opts.honest && hold && (hold.regime === 'INSUFFICIENT_DATA'
    || (hold.regime === 'STABLE' && series.days.length - hold.cleanWindowStart > B2_WINDOW))) hold = null;
  if (!opts.honest) {
    const figures = todayFigures(summary);
    return { summary, status: summary.status, hold, figures: hold ? { ...figures, maintenance: null } : figures };
  }
  const status: MetabolicStatus = summary.status === 'Validat' ? 'Provizoriu' : summary.status;
  const b2: B2Fit | null = hold ? null : state ? state.officialB2 : summary.b2;
  const figures = todayFigures({ ...summary, status, b2 });
  return { summary, status, hold, figures: hold ? { ...figures, engine: null } : figures };
}
