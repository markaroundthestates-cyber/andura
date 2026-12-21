// ══ WEEK SUMMARY — what the finished week did (Intelligence stage B) ════════════
// PURE. Past tense only: a lift that beat every session of the 4 weeks before it, a lift
// clearly under its usual, and how many held. It forecasts nothing, because the 8-week
// verdicts do not predict the next 4 weeks (engine/trendTrack.ts).

import { DOWN_PCT, sessionPoint } from './progressTrend';
import type { SessionPoint, TrendSetRow } from './progressTrend';

export interface WeekLift {
  ex: string;
  kg: number;
  reps: number;
}

export interface WeekSummary {
  /** Monday and Sunday of the week. */
  from: string;
  to: string;
  sessions: number;
  /** Best session of the last 4 weeks, biggest gain first. */
  best: WeekLift[];
  /** At least 3% under the usual of the last 4 weeks, biggest drop first. */
  under: WeekLift[];
  /** Compared lifts that did neither. */
  held: number;
}

const DAY_MS = 86_400_000;
const LOOKBACK_DAYS = 28;
/** Earlier sessions a lift needs to be compared. */
const MIN_BEFORE = 2;
const MAX_LISTED = 3;

const addDays = (iso: string, d: number): string => new Date(Date.parse(iso) + d * DAY_MS).toISOString().slice(0, 10);

/** The newest finished week: this one on a Sunday, else the one before. */
export function finishedWeek(todayIso: string): { from: string; to: string } {
  const day = new Date(Date.parse(todayIso)).getUTCDay();
  const to = addDays(todayIso, -day);
  return { from: addDays(to, -6), to };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Null for a week without training: nothing to tell, and no reproach either. */
export function weekSummary(rows: readonly TrendSetRow[], todayIso: string): WeekSummary | null {
  const { from, to } = finishedWeek(todayIso);
  const since = addDays(from, -LOOKBACK_DAYS);
  const trained = new Set<string>();
  const byLift = new Map<string, Map<string, TrendSetRow[]>>();
  for (const r of rows) {
    if (!r.ex || !r.date || r.date < since || r.date > to) continue;
    const key = String(r.session ?? r.date);
    if (r.date >= from) trained.add(key);
    const lift = byLift.get(r.ex) ?? new Map<string, TrendSetRow[]>();
    lift.set(key, [...(lift.get(key) ?? []), r]);
    byLift.set(r.ex, lift);
  }
  if (trained.size === 0) return null;

  const best: Array<WeekLift & { by: number }> = [];
  const under: Array<WeekLift & { by: number }> = [];
  let held = 0;
  for (const [ex, sessions] of byLift) {
    const pts = [...sessions.values()].map(sessionPoint).filter((p): p is SessionPoint => p !== null);
    const before = pts.filter((p) => p.date < from).map((p) => p.e1rm);
    const week = pts.filter((p) => p.date >= from);
    if (before.length < MIN_BEFORE || week.length === 0) continue;
    const top = week.reduce((a, b) => (b.e1rm > a.e1rm ? b : a));
    const vsBest = (top.e1rm / Math.max(...before) - 1) * 100;
    const vsUsual = (top.e1rm / median(before) - 1) * 100;
    const lift = { ex, kg: top.kg, reps: top.reps };
    if (vsBest > 0.05) best.push({ ...lift, by: vsBest });
    else if (vsUsual <= DOWN_PCT) under.push({ ...lift, by: -vsUsual });
    else held++;
  }
  const list = (xs: Array<WeekLift & { by: number }>): WeekLift[] =>
    xs.sort((a, b) => b.by - a.by || a.ex.localeCompare(b.ex)).map(({ by: _by, ...l }) => l);
  return { from, to, sessions: trained.size, best: list(best), under: list(under), held };
}

/** The lifts worth naming on a short card. */
export const listed = (lifts: readonly WeekLift[]): readonly WeekLift[] => lifts.slice(0, MAX_LISTED);
