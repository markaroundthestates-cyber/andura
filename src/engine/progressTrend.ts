// ══ PROGRESS TREND — where each main lift went over the last 8 weeks ══════════
// PURE. Andura Intelligence step A (04-architecture/INTELLIGENCE_ARCH_2026-12-21.md):
// one honest status per lift, read off the set log. Direction is judged on an Epley
// e1RM so reps gained at one load count as progress (the usual way the plan moves);
// what the user sees is the real kg x reps.
//
// Robust to the log's known traps: a session's figure is its SECOND best set when it
// has two or more (one typo cannot make a peak, §D173), a lone set is not a session.

export interface TrendSetRow {
  ex?: string;
  w?: number;
  reps?: number | string;
  date?: string;
  session?: number;
  ts?: number;
  calibration?: boolean;
  baseline?: boolean;
}

export type LiftStatus = 'up' | 'holding' | 'down';

export interface LiftTrend {
  ex: string;
  status: LiftStatus;
  /** The better of the first two sessions and of the last two: what the status compares. */
  from: { kg: number; reps: number };
  to: { kg: number; reps: number };
  /** e1RM change from `from` to `to`, in %. */
  pct: number;
  sessions: number;
  /** Whole weeks since the best session, when that is not the latest one. */
  sinceBestWeeks: number;
}

import { isAssisted } from './dp/assistedLift.js';

export const TREND_WINDOW_DAYS = 56;
const MIN_SESSIONS = 4;
const MAX_LIFTS = 6;
/** Smaller moves are within a day's noise. */
export const UP_PCT = 2;
export const DOWN_PCT = -3;
const DAY_MS = 86_400_000;

const e1rm = (kg: number, reps: number): number => kg * (1 + reps / 30);

export interface SessionPoint { date: string; at: number; kg: number; reps: number; e1rm: number }

/** One session's figure for a lift; null when it has fewer than two working sets. */
export function sessionPoint(rows: TrendSetRow[]): SessionPoint | null {
  const sets = rows
    // A calibration probe (100 x 1 to find the load) is not a working set.
    .filter((r) => !r.calibration && !r.baseline && !isAssisted(r.ex))
    .map((r) => ({ kg: Number(r.w), reps: typeof r.reps === 'string' ? parseInt(r.reps, 10) : Number(r.reps) }))
    .filter((s) => s.kg > 0 && s.reps > 0 && s.reps <= 30)
    .map((s) => ({ ...s, e1rm: e1rm(s.kg, s.reps) }))
    .sort((a, b) => b.e1rm - a.e1rm);
  if (sets.length < 2) return null;
  // The session's top set (audit 12-21): the second best was the back-off on a top set +
  // back-off day, so a lift held at 52 x 7 read as down to 45 x 10.
  // A top set far above the next (25 %+ e1RM) is a typo, not a peak: the next one stands.
  const pick = sets[0]!.e1rm > sets[1]!.e1rm * 1.25 ? sets[1]! : sets[0]!;
  return { date: rows[0]!.date!, at: Math.min(...rows.map((r) => Number(r.ts ?? r.session) || 0)), kg: pick.kg, reps: pick.reps, e1rm: pick.e1rm };
}

const better = (a: SessionPoint, b: SessionPoint | undefined): SessionPoint => (b && b.e1rm > a.e1rm ? b : a);

/** The main lifts of the window, most trained first; [] without enough history. */
export function liftTrends(rows: readonly TrendSetRow[], todayIso: string): LiftTrend[] {
  const from = new Date(Date.parse(todayIso) - TREND_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const byLift = new Map<string, Map<string, TrendSetRow[]>>();
  for (const r of rows) {
    if (!r.ex || !r.date || r.date < from || r.date > todayIso) continue;
    const key = String(r.session ?? r.date);
    const lift = byLift.get(r.ex) ?? new Map<string, TrendSetRow[]>();
    lift.set(key, [...(lift.get(key) ?? []), r]);
    byLift.set(r.ex, lift);
  }
  const out: LiftTrend[] = [];
  for (const [ex, sessions] of byLift) {
    const pts = [...sessions.values()].map(sessionPoint).filter((p): p is SessionPoint => p !== null)
      .sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
    if (pts.length < MIN_SESSIONS) continue;
    const start = better(pts[0]!, pts[1]);
    const end = better(pts[pts.length - 1]!, pts[pts.length - 2]);
    const pct = Math.round(((end.e1rm - start.e1rm) / start.e1rm) * 1000) / 10;
    const best = pts.reduce((a, b) => (b.e1rm >= a.e1rm ? b : a));
    const last = pts[pts.length - 1]!;
    out.push({
      ex,
      status: pct >= UP_PCT ? 'up' : pct <= DOWN_PCT ? 'down' : 'holding',
      from: { kg: start.kg, reps: start.reps },
      to: { kg: end.kg, reps: end.reps },
      pct,
      sessions: pts.length,
      sinceBestWeeks: best === last ? 0 : Math.floor((Date.parse(last.date) - Date.parse(best.date)) / (7 * DAY_MS)),
    });
  }
  return out.sort((a, b) => b.sessions - a.sessions || a.ex.localeCompare(b.ex)).slice(0, MAX_LIFTS);
}
