// ══ METABOLIC DASHBOARD — view model (pure) ══════════════════════════════
// feed.metabolic (public feed, D178) → the numbers the page shows. B2 is the
// official maintenance and the only model on the page (D188); its replayed error
// stands apart from the range (D177). Maintenance is in logged kcal.

import type { DatedValue, EnergyBand, FoodLogState, MetabolicSummary, PlanPrediction } from '../engine/metabolic/summary';
import { B2_WINDOW, MIN_LOGGED_DAYS, addDaysIso, buildSeries, energyBand, predictPlan, summarize, todayFigures } from '../engine/metabolic/summary';
import type { MetabolicStatus } from '../engine/metabolic/status';
import { STATUS_RULES } from '../engine/metabolic/status';
import { HORIZON, MIN_HISTORY } from '../engine/metabolic/validate';

export const TIMELINE_DAYS = 120;
export const LAB_HORIZONS = [7, 14, 28, 30, 56] as const;

const TOKEN_RE = /^#?([0-9a-f]{32})$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface FeedMetabolicIn {
  weights: DatedValue[];
  kcal: DatedValue[];
  phase: string | null;
  /** Publisher's local date; all date math uses it (falls back to this browser's local date). */
  refDate?: string;
  /** The app's official reading (today.official === 1); without it the page computes its own. */
  official?: OfficialReading;
}

export interface OfficialReading {
  status: MetabolicStatus;
  maintenance: MaintenanceRange | null;
  trendKgWeek: number | null;
  /** Set while a change the user declared suspends the estimate. */
  hold: { lastStable: { value: number; asOfDate: string } | null } | null;
}

function readOfficial(raw: unknown): OfficialReading | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>;
  if (t.official !== 1 || typeof t.status !== 'string' || !Object.prototype.hasOwnProperty.call(STATUS_LABELS, t.status)) return undefined;
  const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const value = n(t.maintenance);
  const half = n(t.maintenanceRange);
  const last = t.lastStableMaintenance as { value?: unknown; asOfDate?: unknown } | undefined;
  const lastValue = n(last?.value);
  return {
    status: t.status as MetabolicStatus,
    maintenance: value === null ? null : { value, lo: half === null ? null : value - half, hi: half === null ? null : value + half },
    trendKgWeek: n(t.trendKgWeek),
    hold: typeof t.regime === 'string'
      ? { lastStable: lastValue !== null && typeof last?.asOfDate === 'string' && DATE_RE.test(last.asOfDate) ? { value: lastValue, asOfDate: last.asOfDate } : null }
      : null,
  };
}

export type FeedRead = { kind: 'no-feed' } | { kind: 'no-block' } | { kind: 'ok'; ts: number; m: FeedMetabolicIn };

/** Token from `location.hash` (`#<32 hex>`), else null. */
export function parseToken(hash: string): string | null {
  return TOKEN_RE.exec(hash.trim())?.[1] ?? null;
}

function datedList(raw: unknown): DatedValue[] {
  if (!Array.isArray(raw)) return [];
  const out: DatedValue[] = [];
  for (const row of raw) {
    if (!Array.isArray(row)) continue;
    const [d, v] = row as unknown[];
    if (typeof d === 'string' && DATE_RE.test(d) && typeof v === 'number' && Number.isFinite(v)) out.push([d, v]);
  }
  return out;
}

/** Defensive read of the public feed JSON (anything may be missing or junk). */
export function readFeed(raw: unknown): FeedRead {
  if (!raw || typeof raw !== 'object') return { kind: 'no-feed' };
  const feed = raw as { ts?: unknown; metabolic?: unknown };
  const m = feed.metabolic as { weights?: unknown; kcal?: unknown; phase?: unknown; refDate?: unknown; today?: unknown } | undefined;
  if (!m || typeof m !== 'object') return { kind: 'no-block' };
  const ts = typeof feed.ts === 'number' && Number.isFinite(feed.ts) ? feed.ts : Date.now();
  const out: FeedMetabolicIn = {
    weights: datedList(m.weights),
    kcal: datedList(m.kcal),
    phase: typeof m.phase === 'string' && m.phase.length <= 24 ? m.phase : null,
  };
  if (typeof m.refDate === 'string' && DATE_RE.test(m.refDate)) out.refDate = m.refDate;
  const official = readOfficial(m.today);
  if (official) out.official = official;
  return { kind: 'ok', ts, m: out };
}

export function localIso(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** lo/hi null when the range is unknown (never a fake zero-width range). */
export interface MaintenanceRange { value: number; lo: number | null; hi: number | null }

export interface DashboardVM {
  todayIso: string;
  ts: number;
  status: MetabolicStatus;
  /** What is still missing for the first estimate (Calibrare only): days = closed days of logged food. */
  calibration: { days: number; weighIns: number } | null;
  /** 'paused' = food logging stopped: estimates suspended. */
  foodLog: FoodLogState;
  /** Estimate on hold after a change the user declared in the app. */
  hold: OfficialReading['hold'];
  /** Official estimate B2 (null while calibrating). */
  maintenance: MaintenanceRange | null;
  todayKcal: number | null;
  lastFood: string | null;
  lastWeight: DatedValue | null;
  yesterdayKcal: number | null;
  /** Last closed day (yesterday): logged kcal + band vs maintenance (null without either). */
  yesterday: { kcal: number; energy: EnergyBand } | null;
  trendKgWeek: number | null;
  phase: string | null;
  /** trend = the B2 line over its own `B2_WINDOW` days, null before them. */
  timeline: { dates: string[]; weights: (number | null)[]; trend: (number | null)[]; kcal: (number | null)[] };
  /** B2 replayed on past two-week windows: mean weight error, kg. */
  accuracy: { windows: number; mae: number } | null;
  /** First horizon needs this many days of history. */
  backtestNeedsDays: number;
  defaultPlanKcal: number;
  summary: MetabolicSummary;
}

/** The app's reading wins over the page's own: same status, same number, same hold. */
function applyOfficial(s: MetabolicSummary, o: OfficialReading | undefined): MetabolicSummary {
  // The page's own 'Validat' would come from the replay of the old engine, which is not shown.
  if (!o) return { ...s, status: s.status === 'Validat' ? 'Provizoriu' : s.status };
  if (o.hold || !o.maintenance) return { ...s, status: o.status, b2: null };
  const b2 = s.b2 && {
    ...s.b2,
    maintenance: o.maintenance.value,
    lo80: o.maintenance.lo ?? Number.NaN,
    hi80: o.maintenance.hi ?? Number.NaN,
    slope: o.trendKgWeek === null ? s.b2.slope : o.trendKgWeek / 7,
  };
  return { ...s, status: o.status, b2 };
}

export function buildDashboard(ts: number, m: FeedMetabolicIn): DashboardVM {
  const todayIso = m.refDate ?? localIso(ts);
  const summary = { ...applyOfficial(summarize(buildSeries(m.weights, m.kcal, todayIso)), m.official), engine: null };
  const calibrating = summary.status === 'Calibrare';
  const figures = todayFigures(summary);
  const maintenance: MaintenanceRange | null = figures.maintenance;
  const kcalByDate = new Map(m.kcal);
  const weightByDate = new Map(m.weights);
  const todayKcal = kcalByDate.get(todayIso) ?? null;
  const yesterdayKcal = kcalByDate.get(addDaysIso(todayIso, -1)) ?? null;
  const yesterdayEnergy = energyBand(yesterdayKcal, maintenance?.value ?? null);

  const { dates } = summary.series;
  const start = Math.max(0, dates.length - TIMELINE_DAYS);
  const tlDates = dates.slice(start);
  const line = calibrating ? null : summary.b2;

  const v = summary.validation;

  const recentKcal = m.kcal.filter(([d]) => d < todayIso).slice(-14).map(([, k]) => k);
  const base = maintenance?.value ?? (recentKcal.length ? recentKcal.reduce((a, b) => a + b, 0) / recentKcal.length : 2000);

  return {
    todayIso,
    ts,
    status: summary.status,
    calibration: calibrating && summary.foodLog !== 'paused'
      ? {
          days: Math.max(0, STATUS_RULES.minDays - summary.dataDays, MIN_LOGGED_DAYS - summary.loggedDays),
          weighIns: Math.max(0, STATUS_RULES.minWeighIns - summary.weighIns),
        }
      : null,
    foodLog: summary.foodLog,
    hold: m.official?.hold ?? null,
    maintenance,
    todayKcal,
    yesterdayKcal,
    lastFood: [...kcalByDate.keys()].filter((d) => d <= todayIso).sort().pop() ?? null,
    lastWeight: [...weightByDate].filter(([d]) => d <= todayIso).sort(([a], [b]) => a.localeCompare(b)).pop() ?? null,
    yesterday: yesterdayKcal !== null && yesterdayEnergy ? { kcal: yesterdayKcal, energy: yesterdayEnergy } : null,
    trendKgWeek: figures.trendKgWeek,
    phase: m.phase,
    timeline: {
      dates: tlDates,
      weights: tlDates.map((d) => weightByDate.get(d) ?? null),
      trend: tlDates.map((_, i) => {
        const back = tlDates.length - 1 - i;
        return line && back < B2_WINDOW ? line.atOrigin - line.slope * back : null;
      }),
      kcal: tlDates.map((d) => kcalByDate.get(d) ?? null),
    },
    accuracy: v && v.horizons.length > 0 ? { windows: v.horizons.length, mae: v.maeB2 } : null,
    backtestNeedsDays: MIN_HISTORY + HORIZON + 1,
    defaultPlanKcal: Math.round(base / 50) * 50,
    summary,
  };
}

export function labPrediction(vm: DashboardVM, plannedKcal: number, days: number): PlanPrediction {
  // Nothing to predict from while calibrating (too few days / weigh-ins).
  if (vm.status === 'Calibrare' || !Number.isFinite(plannedKcal) || plannedKcal <= 0) return { b2: null, engine: null };
  return predictPlan(vm.summary, plannedKcal, days);
}

// ── Formatting (en-US) ───────────────────────────────────────────────────

export function fmtKcal(n: number): string {
  const r = Math.round(n);
  const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return r < 0 ? `-${s}` : s;
}

export function fmtNum(n: number, decimals: number): string {
  return n.toFixed(decimals).replace(/^-(0\.0+)$/, '$1');
}

export function fmtSigned(n: number, decimals: number): string {
  const s = fmtNum(n, decimals);
  return n > 0 && s !== fmtNum(0, decimals) ? `+${s}` : s;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDayMonth(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? '?'} ${Number(iso.slice(8, 10))}`;
}

const PHASE_LABELS: Record<string, string> = {
  CUT: 'Cut',
  BULK: 'Bulk',
  MAINTENANCE: 'Maintenance',
  STRENGTH: 'Strength',
};

export function phaseLabel(phase: string | null): string | null {
  if (!phase) return null;
  return PHASE_LABELS[phase] ?? phase;
}

/** Feed status values stay Romanian (contract); the page shows them in English. */
export const STATUS_LABELS: Record<MetabolicStatus, string> = {
  Calibrare: 'CALIBRATING',
  Provizoriu: 'PROVISIONAL',
  Validat: 'VALIDATED',
};

export const ENERGY_LABELS: Record<EnergyBand, string> = {
  deficit: 'deficit',
  mentenanta: 'maintenance',
  surplus: 'surplus',
};
