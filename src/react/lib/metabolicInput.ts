// ══ METABOLIC INPUT — the stores → the one series every metabolic surface reads ═══
// Weigh-ins + logged kcal of the last 365 days (one per date, latest write wins) and the
// private events. The feed and the app screen share it, so both compute on the same days.

import { useProgresStore } from '../stores/progresStore';
import { useNutritionStore } from '../stores/nutritionStore';
import { SERIES_MAX_DAYS, buildSeries } from '../../engine/metabolic/summary';
import type { MetabolicSeries } from '../../engine/metabolic/summary';
import { cleanWeighIns } from '../../engine/metabolic/clean';
import type { HeldWeighIn } from '../../engine/metabolic/clean';
import type { DatedEvent } from '../../engine/metabolic/reading';
import { isEnabled } from '../../util/featureFlags.js';
import { localKey } from './useSessionsByDate';

export interface MetabolicInput {
  /** Local date (YYYY-MM-DD). */
  today: string;
  /** [local date, kg] — 1 decimal, one per date, oldest first, slips left out. */
  weights: Array<[string, number]>;
  /** [local date, logged kcal] — integer, one per date, oldest first. */
  kcal: Array<[string, number]>;
  series: MetabolicSeries;
  /** Private: never leaves the device/account, only the regime derived from it does. */
  events: DatedEvent[];
  /** Weigh-ins left out of every estimate (the log keeps them). */
  held: HeldWeighIn[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Latest write per date (ts/editedAt), dates inside [first, today], sorted. */
function latestPerDate<T>(
  rows: readonly T[],
  date: (r: T) => unknown,
  value: (r: T) => unknown,
  first: string,
  today: string,
  round: (n: number) => number,
): Array<[string, number]> {
  const best = new Map<string, { v: number; ts: number }>();
  for (const r of rows) {
    const d = date(r);
    const v = value(r);
    if (typeof d !== 'string' || !DATE_RE.test(d) || d < first || d > today) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    const ts = stampOf(r as { ts?: unknown; editedAt?: unknown });
    const prev = best.get(d);
    if (!prev || ts >= prev.ts) best.set(d, { v: round(v), ts });
  }
  return [...best.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, { v }]) => [d, v]);
}

function stampOf(r: { ts?: unknown; editedAt?: unknown }): number {
  const e = typeof r.editedAt === 'number' ? r.editedAt : 0;
  const t = typeof r.ts === 'number' ? r.ts : 0;
  return Math.max(e, t);
}

/** Never throws; a broken log reads as empty. */
export function readMetabolicInput(now: number = Date.now()): MetabolicInput {
  const today = localKey(now);
  const d = new Date(now);
  const first = localKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (SERIES_MAX_DAYS - 1)).getTime());
  let weights: Array<[string, number]> = [];
  let kcal: Array<[string, number]> = [];
  let held: HeldWeighIn[] = [];
  let events: DatedEvent[] = [];
  try {
    weights = latestPerDate(useProgresStore.getState().weightLog ?? [], (r) => r.date, (r) => r.kg, first, today, (n) => Math.round(n * 10) / 10);
    if (isEnabled('metabolic_clean_input_v1')) {
      const clean = cleanWeighIns(weights);
      weights = clean.kept.map(([dd, kg]) => [dd, kg]);
      held = clean.held;
    }
  } catch {
    // no weights
  }
  try {
    kcal = latestPerDate(useNutritionStore.getState().dailyLog ?? [], (r) => r.dateISO, (r) => r.kcal, first, today, Math.round);
  } catch {
    // no kcal
  }
  try {
    events = (useNutritionStore.getState().metabolicEvents ?? [])
      .filter((e) => e && !e.deletedAt && typeof e.date === 'string')
      .map((e) => ({ date: e.date, kind: e.kind }));
  } catch {
    // no events
  }
  return { today, weights, kcal, series: buildSeries(weights, kcal, today), events, held };
}
