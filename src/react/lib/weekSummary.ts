// ══ WEEK SUMMARY — the Progres card's reading of engine/weekSummary ═════════════
// progres_week_summary_v1 (default OFF). Reads the set log and the energy phase only.

import { DB } from '../../db.js';
import { listed, weekSummary } from '../../engine/weekSummary';
import type { WeekLift } from '../../engine/weekSummary';
import type { TrendSetRow } from '../../engine/progressTrend';
import { resolveExerciseName } from '../../engine/exerciseLibrary.js';
import { isEnabled } from '../../util/featureFlags.js';
import { toExerciseDisplay } from './exerciseDisplay';
import { resolveActivePhase } from './phaseResolution';
import { listOf } from './storeMerge';
import { localKey } from './useSessionsByDate';

type Named = WeekLift & { name: string };

export interface WeekSummaryView {
  sessions: number;
  best: Named[];
  under: Named[];
  bestCount: number;
  underCount: number;
  held: number;
  /** On a cut, holding is the win and a drop is expected. */
  cut: boolean;
}

/** Null when the card is off or the finished week had no training. */
export function readWeekSummary(now: number = Date.now()): WeekSummaryView | null {
  if (!isEnabled('progres_week_summary_v1')) return null;
  // One lift whatever name its rows were logged under (RO, EN, a renamed exercise).
  const rows = listOf(DB.get('logs') as TrendSetRow[] | undefined).map((r) => (r.ex ? { ...r, ex: resolveExerciseName(r.ex) ?? r.ex } : r));
  const week = weekSummary(rows, localKey(now));
  if (!week) return null;
  const named = (lifts: readonly WeekLift[]): Named[] => listed(lifts).map((l) => ({ ...l, name: toExerciseDisplay(l.ex).name }));
  return {
    sessions: week.sessions,
    best: named(week.best),
    under: named(week.under),
    bestCount: week.best.length,
    underCount: week.under.length,
    held: week.held,
    cut: resolveActivePhase() === 'CUT',
  };
}
