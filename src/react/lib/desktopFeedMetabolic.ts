// ══ DESKTOP FEED — metabolic block (D178 / D180) ═══════════════════════════
// Loaded lazily by desktopFeed.ts, ONLY when the user turned on "Date metabolice
// in feed" (separate opt-in, OFF by default: health data). Packs the dated weight
// log + logged kcal of the last 365 days for the metabolic.html dashboard, plus
// today's B2 maintenance (official estimate, D180) and the status. TDEE is in
// logged kcal.

import { useProgresStore } from '../stores/progresStore';
import { useNutritionStore } from '../stores/nutritionStore';
import { buildSeries, energyBand, summarize, SERIES_MAX_DAYS } from '../../engine/metabolic/summary';
import type { DatedValue, EnergyBand } from '../../engine/metabolic/summary';
import type { MetabolicStatus } from '../../engine/metabolic/status';
import { resolveActivePhase } from './phaseResolution';
import { localKey } from './useSessionsByDate';

export interface DesktopFeedMetabolic {
  v: 1;
  /** [local date, kg] — 1 decimal, one per date, oldest first. */
  weights: Array<[string, number]>;
  /** [local date, logged kcal] — integer, one per date, oldest first. */
  kcal: Array<[string, number]>;
  phase?: string;
  today?: { kcal?: number; maintenance?: number; energy?: EnergyBand; status?: MetabolicStatus };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Latest write per date (ts/editedAt), dates inside [first, today], sorted. */
function latestPerDate<T>(
  rows: readonly T[],
  date: (r: T) => unknown,
  value: (r: T) => unknown,
  stamp: (r: T) => number,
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
    const ts = stamp(r);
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

/** Never throws; a broken piece is just left out. */
export function buildMetabolicBlock(now: number = Date.now()): DesktopFeedMetabolic {
  const today = localKey(now);
  const d = new Date(now);
  const first = localKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (SERIES_MAX_DAYS - 1)).getTime());
  const block: DesktopFeedMetabolic = { v: 1, weights: [], kcal: [] };
  try {
    block.weights = latestPerDate(
      useProgresStore.getState().weightLog ?? [],
      (r) => r.date, (r) => r.kg, stampOf, first, today,
      (n) => Math.round(n * 10) / 10,
    );
  } catch {
    // no weights
  }
  try {
    block.kcal = latestPerDate(
      useNutritionStore.getState().dailyLog ?? [],
      (r) => r.dateISO, (r) => r.kcal, stampOf, first, today,
      Math.round,
    );
  } catch {
    // no kcal
  }
  try {
    const phase = resolveActivePhase();
    if (phase) block.phase = phase;
  } catch {
    // unknown phase
  }
  try {
    const todayBlock: NonNullable<DesktopFeedMetabolic['today']> = {};
    const kcalToday = block.kcal.find(([dd]) => dd === today)?.[1] ?? null;
    if (kcalToday !== null) todayBlock.kcal = kcalToday;
    const s = summarize(buildSeries(block.weights, block.kcal as DatedValue[], today));
    // Calibrare = too few days/weigh-ins for an honest number → no maintenance, no energy.
    const maintenance =
      s.status !== 'Calibrare' && s.b2 && Number.isFinite(s.b2.maintenance) ? Math.round(s.b2.maintenance) : null;
    if (maintenance !== null) todayBlock.maintenance = maintenance;
    const energy = energyBand(kcalToday, maintenance);
    if (energy) todayBlock.energy = energy;
    todayBlock.status = s.status;
    block.today = todayBlock;
  } catch {
    // no today block
  }
  return block;
}
