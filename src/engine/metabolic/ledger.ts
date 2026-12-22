// Metabolic Engine — the prospective ledger (README "Prospective ledger", D188). Pure.
// Every 14 days the candidate (V2) and the simple model write down where the weight will
// go, before it happens. The only test of the engine that cannot be repaired afterwards.
import { fitB2, predictB2 } from './baselines';
import { buildEventSchedule } from './events';
import type { MetabolicEvent } from './events';
import { DEFAULT_PARAMS } from './model';
import { readMetabolic } from './reading';
import type { DatedEvent } from './reading';
import type { MetabolicRegime } from './regime';
import type { DatedValue, MetabolicSeries } from './summary';
import { addDaysIso } from './summary';
import { predictWeightV2, runFilterV2 } from './v2';
import type { HorizonResult, TrackReport } from './validate';
import { HORIZON, MIN_HISTORY, summarizeTrack } from './validate';

export const LEDGER_PROTOCOL = 1;
/**
 * Any change in what the two models or the weigh-in cleaning compute needs a new value
 * here: the count starts again from zero. The golden test in ledger.test.ts fails first.
 */
export const LEDGER_MODEL = 'v2.1';

export const LEDGER_RULES = {
  /** Origins are the days with dayNumber % HORIZON === phase (every other Monday, 2026-12-21 first). */
  phase: 4,
  /** A forecast is written 1 or 2 days after its origin (the origin day must be closed). */
  freezeDays: 2,
  /** A window is scored this many days after its origin (3 days for late imports). */
  scoreAfterDays: HORIZON + 3,
  /** Weigh-ins a window needs to count. */
  minWeighIns: 3,
  /** Windows behind the one and only verdict. */
  windows: 12,
} as const;

export interface MetabolicForecast {
  /** `${origin}|p${protocol}` */
  id: string;
  createdAt: number;
  /** Last day whose data is used. */
  origin: string;
  protocol: number;
  model: string;
  /** No forecast possible; the window still shows in the report. */
  skipped?: 'short' | 'paused';
  regime: MetabolicRegime;
  /** The simple model: weight and maintenance at the origin, forecast for days 1..14. */
  b2?: { w0: number; maintenance: number; path: number[]; shown: boolean };
  v2?: { w0: number; tdee: number; mean: number[]; lo80: number[]; hi80: number[] };
}

export interface MetabolicScore {
  /** Id of the forecast. */
  id: string;
  createdAt: number;
  /** [day after the origin 1..14, kg] */
  weighIns: Array<[number, number]>;
  /** [day after the origin 0..13, logged kcal]: the food between the origin and the last weigh-in. */
  intake: Array<[number, number]>;
  /** A declared change was active inside the window. */
  adjusting: boolean;
}

export interface MetabolicLedger {
  forecasts: readonly MetabolicForecast[];
  scores: readonly MetabolicScore[];
}

const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const daysBetween = (a: string, b: string): number => dayNumber(b) - dayNumber(a);
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
export const forecastId = (origin: string): string => `${origin}|p${LEDGER_PROTOCOL}`;

/** The newest origin strictly before `today`. */
function lastOrigin(today: string): string {
  const back = (dayNumber(today) - 1 - LEDGER_RULES.phase) % HORIZON;
  return addDaysIso(today, -1 - back);
}

/** What the ledger has to do today: the origin to forecast from, the forecasts to score. */
export function ledgerDue(ledger: MetabolicLedger, today: string): { freeze: string | null; score: MetabolicForecast[] } {
  const origin = lastOrigin(today);
  const open = daysBetween(origin, today) <= LEDGER_RULES.freezeDays;
  const scored = new Set(ledger.scores.map((s) => s.id));
  return {
    freeze: open && !ledger.forecasts.some((f) => f.id === forecastId(origin)) ? origin : null,
    score: ledger.forecasts.filter((f) => !f.skipped && !scored.has(f.id) && daysBetween(f.origin, today) >= LEDGER_RULES.scoreAfterDays),
  };
}

function indexed(series: MetabolicSeries, events: readonly DatedEvent[]): MetabolicEvent[] {
  const at = new Map(series.dates.map((d, i) => [d, i] as const));
  return events.flatMap((e) => {
    const dayIndex = at.get(e.date);
    return dayIndex === undefined ? [] : [{ dayIndex, kind: e.kind }];
  });
}

/**
 * The forecast from `origin`. `series` must be built AS OF that day (its last day is the
 * origin): later weigh-ins, food and events are then unreachable. Future food is unknown to
 * both models.
 */
export function makeForecast(series: MetabolicSeries, events: readonly DatedEvent[], origin: string, createdAt: number): MetabolicForecast {
  const base = { id: forecastId(origin), createdAt, origin, protocol: LEDGER_PROTOCOL, model: LEDGER_MODEL };
  const n = series.days.length;
  if (n > 0 && series.dates[n - 1] !== origin) throw new Error('ledger: the series must end at the origin');
  const reading = readMetabolic(series, events, { honest: true, backtest: false });
  const { foodLog } = reading.summary;
  const fit = fitB2(series.days, n - 1);
  if (foodLog !== 'ok' || n <= MIN_HISTORY || reading.status === 'Calibrare' || !fit) {
    return { ...base, skipped: foodLog === 'paused' ? 'paused' : 'short', regime: 'INSUFFICIENT_DATA' };
  }
  const unknown = new Array<null>(HORIZON).fill(null);
  const own = indexed(series, events);
  const now = runFilterV2(series.days, own).filtered[n - 1]!;
  const v2 = predictWeightV2(series.days, n - 1, unknown, own, HORIZON);
  return {
    ...base,
    regime: reading.hold?.regime ?? 'STABLE',
    b2: {
      w0: r3(fit.atOrigin),
      maintenance: Math.round(fit.maintenance),
      path: predictB2(series.days, n - 1, unknown, HORIZON).map(r3),
      shown: reading.figures.maintenance !== null,
    },
    v2: {
      w0: r3(now.w),
      tdee: Math.round(now.t),
      mean: v2.map((p) => r3(p.mean)),
      lo80: v2.map((p) => r3(p.lo80)),
      hi80: v2.map((p) => r3(p.hi80)),
    },
  };
}

/**
 * What really happened in a closed window. Read from the dated log, never from a model
 * series: that one restarts after a long food pause and would lose the weigh-ins before it.
 */
export function scoreForecast(
  f: MetabolicForecast,
  log: { weights: readonly DatedValue[]; kcal: readonly DatedValue[] },
  events: readonly DatedEvent[],
  createdAt: number,
): MetabolicScore {
  const inWindow = (rows: readonly DatedValue[], from: number, to: number): Array<[number, number]> =>
    rows.map(([date, v]): [number, number] => [daysBetween(f.origin, date), v]).filter(([h]) => h >= from && h <= to);
  const { active } = buildEventSchedule(HORIZON + 1, events.map((e) => ({ dayIndex: daysBetween(f.origin, e.date), kind: e.kind })));
  return {
    id: f.id,
    createdAt,
    weighIns: inWindow(log.weights, 1, HORIZON),
    intake: inWindow(log.kcal, 0, HORIZON - 1),
    adjusting: active.some((on, h) => h > 0 && on),
  };
}

export type LedgerWindowState =
  | 'counted'
  /** Not over yet, or not scored yet. */
  | 'open'
  /** Nothing was written in time. */
  | 'missed'
  | 'skipped'
  /** Fewer than minWeighIns weigh-ins. */
  | 'few-weigh-ins'
  /** Written by another version of the models. */
  | 'other-model';

export interface LedgerVerdict {
  /** The D180 win rule, on the first 12 counted windows. False = not proven, never "worse". */
  proven: boolean;
  track: TrackReport;
  /** Mean error once the food really eaten is put in, from the frozen values (kg). */
  withFood: { engine: number; simple: number };
  /** Counted windows with a declared change: 0 = proven for steady periods only. */
  adjustingWindows: number;
}

export interface LedgerReport {
  /** Every window since the first forecast; none is ever dropped. */
  windows: Array<{ origin: string; state: LedgerWindowState }>;
  counted: number;
  needed: number;
  /** Null until `needed` windows count; then fixed, later windows never change it. */
  verdict: LedgerVerdict | null;
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Forecast of day h from frozen values plus the food logged since (unlogged days = the window's mean). */
function withFood(w0: number, maintenance: number, intake: MetabolicScore['intake'], h: number): number {
  const eaten = new Map(intake);
  const usual = intake.length > 0 ? mean(intake.map(([, kcal]) => kcal)) : maintenance;
  let w = w0;
  for (let d = 0; d < h; d++) w += ((eaten.get(d) ?? usual) - maintenance) / DEFAULT_PARAMS.rho;
  return w;
}

/** Says nothing about who leads before the verdict: callers may show only the count. */
export function ledgerReport(ledger: MetabolicLedger, today: string): LedgerReport {
  const byOrigin = new Map(ledger.forecasts.map((f) => [f.origin, f] as const));
  const scores = new Map(ledger.scores.map((s) => [s.id, s] as const));
  const windows: LedgerReport['windows'] = [];
  const counted: Array<{ f: MetabolicForecast; s: MetabolicScore }> = [];
  const first = [...byOrigin.keys()].sort()[0];
  for (let o = first; o !== undefined && o < today; o = addDaysIso(o, HORIZON)) {
    const f = byOrigin.get(o);
    const s = f && scores.get(f.id);
    let state: LedgerWindowState;
    if (!f) state = daysBetween(o, today) > LEDGER_RULES.freezeDays ? 'missed' : 'open';
    else if (f.model !== LEDGER_MODEL || f.protocol !== LEDGER_PROTOCOL) state = 'other-model';
    else if (f.skipped || !f.b2 || !f.v2) state = 'skipped';
    else if (!s) state = 'open';
    else if (s.weighIns.length < LEDGER_RULES.minWeighIns) state = 'few-weigh-ins';
    else {
      state = 'counted';
      counted.push({ f, s });
    }
    windows.push({ origin: o, state });
  }
  const needed = LEDGER_RULES.windows;
  return {
    windows,
    counted: Math.min(counted.length, needed),
    needed,
    verdict: counted.length >= needed ? judge(counted.slice(0, needed)) : null,
  };
}

function judge(windows: ReadonlyArray<{ f: MetabolicForecast; s: MetabolicScore }>): LedgerVerdict {
  const horizons: HorizonResult[] = [];
  const engineFood: number[] = [];
  const simpleFood: number[] = [];
  for (const { f, s } of windows) {
    const b2 = f.b2!;
    const v2 = f.v2!;
    const err = (at: (h: number) => number): number => mean(s.weighIns.map(([h, kg]) => Math.abs(at(h) - kg)));
    // With unknown food B2 IS the trend line B1 (ledger.test.ts), so one simple model stands for both.
    const simple = err((h) => b2.path[h - 1]!);
    horizons.push({
      origin: dayNumber(f.origin),
      weighIns: s.weighIns.length,
      errEngine: err((h) => v2.mean[h - 1]!),
      errB1: simple,
      errB2: simple,
      covered: s.weighIns.filter(([h, kg]) => kg >= v2.lo80[h - 1]! && kg <= v2.hi80[h - 1]!).length,
    });
    engineFood.push(err((h) => withFood(v2.w0, v2.tdee, s.intake, h)));
    simpleFood.push(err((h) => withFood(b2.w0, b2.maintenance, s.intake, h)));
  }
  const total = horizons.reduce((a, h) => a + h.weighIns, 0);
  const track = summarizeTrack(horizons, total, horizons.reduce((a, h) => a + h.covered, 0), 1216);
  return {
    proven: track.verdict === 'engine better',
    track,
    withFood: { engine: mean(engineFood), simple: mean(simpleFood) },
    adjustingWindows: windows.filter(({ s }) => s.adjusting).length,
  };
}
