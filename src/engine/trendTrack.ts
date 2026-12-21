// ══ TREND TRACK — do the 8-week verdicts predict anything? (Intelligence §4) ════
// PURE. Before a plateau may touch the plan (stage C) the verdicts of progressTrend must
// beat a naive reading. Every Monday each lift's verdict is taken from the sets logged
// BEFORE that Monday and scored on the 28 days after it, against "the next 4 weeks repeat
// the last 4" and against the best constant answer.
//
// Computed from the log on demand, not stored: rows are dated and append-only, so the past
// verdicts come out the same without a new synced node. Nothing reads this in the app; it
// is the gate stage C has to pass (04-architecture/INTELLIGENCE_STATUS_2026-12-22.md).

import { DOWN_PCT, UP_PCT, liftTrends, sessionPoint } from './progressTrend';
import type { LiftStatus, SessionPoint, TrendSetRow } from './progressTrend';

const DAY_MS = 86_400_000;
export const TRACK_HORIZON_DAYS = 28;
/** Scored verdicts needed before the answer means anything. */
export const TRACK_MIN_SCORED = 40;

export interface TrackEntry {
  monday: string;
  ex: string;
  verdict: LiftStatus;
  /** What the last 4 weeks did (the naive forecast). */
  last4: LiftStatus;
  /** What the next 4 weeks did. */
  next: LiftStatus;
  nextPct: number;
}

export interface TrendTrack {
  entries: TrackEntry[];
  /** Share of right calls, 0..1. */
  hit: { verdict: number; last4: number; bestConstant: number };
  /** Null under TRACK_MIN_SCORED; else whether the verdict beats both naive readings. */
  predictive: boolean | null;
}

const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const statusOf = (pct: number): LiftStatus => (pct >= UP_PCT ? 'up' : pct <= DOWN_PCT ? 'down' : 'holding');
const level = (pts: readonly SessionPoint[]): number => Math.max(...pts.slice(-2).map((p) => p.e1rm));

export function trendTrack(rows: readonly TrendSetRow[], todayIso: string): TrendTrack {
  const byLift = new Map<string, TrendSetRow[]>();
  for (const r of rows) if (r.ex && r.date) byLift.set(r.ex, [...(byLift.get(r.ex) ?? []), r]);
  const entries: TrackEntry[] = [];
  for (const [ex, all] of byLift) {
    const sessions = new Map<string, TrendSetRow[]>();
    for (const r of all) {
      const key = String(r.session ?? r.date);
      sessions.set(key, [...(sessions.get(key) ?? []), r]);
    }
    const pts = [...sessions.values()].map(sessionPoint).filter((p): p is SessionPoint => p !== null)
      .sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
    if (pts.length === 0) continue;
    const first = Date.parse(pts[0]!.date);
    const weekday = (new Date(first).getUTCDay() + 6) % 7;
    for (let t = first + (7 - weekday) * DAY_MS; t + TRACK_HORIZON_DAYS * DAY_MS <= Date.parse(todayIso); t += 7 * DAY_MS) {
      const monday = iso(t);
      const before = pts.filter((p) => p.date < monday);
      const after = pts.filter((p) => p.date >= monday && p.date < iso(t + TRACK_HORIZON_DAYS * DAY_MS));
      const older = before.filter((p) => p.date < iso(t - TRACK_HORIZON_DAYS * DAY_MS));
      if (after.length < 2 || older.length === 0) continue;
      const verdict = liftTrends(all.filter((r) => r.date! < monday), iso(t - DAY_MS))[0];
      if (!verdict) continue;
      const now = level(before);
      const nextPct = (level(after) / now - 1) * 100;
      entries.push({
        monday, ex, verdict: verdict.status, nextPct,
        last4: statusOf((now / level(older) - 1) * 100),
        next: statusOf(nextPct),
      });
    }
  }
  const share = (right: (e: TrackEntry) => boolean): number => (entries.length ? entries.filter(right).length / entries.length : 0);
  const hit = {
    verdict: share((e) => e.verdict === e.next),
    last4: share((e) => e.last4 === e.next),
    bestConstant: Math.max(...(['up', 'holding', 'down'] as const).map((s) => share((e) => e.next === s))),
  };
  return {
    entries, hit,
    predictive: entries.length < TRACK_MIN_SCORED ? null : hit.verdict > hit.last4 && hit.verdict > hit.bestConstant,
  };
}
