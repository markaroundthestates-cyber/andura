// ══ WEEK SUMMARY — the Progres card's reading of engine/weekSummary ═════════════
// progres_week_summary_v1. Reads the set log and the energy phase only.

import { DB } from '../../db.js';
import { listed, weekSummary } from '../../engine/weekSummary';
import type { WeekLift } from '../../engine/weekSummary';
import type { TrendSetRow } from '../../engine/progressTrend';
import { withoutFinishers } from '../../engine/dp/finishers.js';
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
  bestCount: number;
  held: number;
  /** On a cut, holding is the win. */
  cut: boolean;
}

/** Null when the card is off, or the finished week has nothing to compare or to tell. */
export function readWeekSummary(now: number = Date.now()): WeekSummaryView | null {
  if (!isEnabled('progres_week_summary_v1')) return null;
  // One lift whatever name its rows were logged under (RO, EN, a renamed exercise).
  const rows = withoutFinishers(listOf(DB.get('logs') as TrendSetRow[] | undefined).map((r) => (r.ex ? { ...r, ex: resolveExerciseName(r.ex) ?? r.ex } : r)));
  const week = weekSummary(rows, localKey(now));
  if (!week || week.best.length + week.held === 0) return null;
  const named = (lifts: readonly WeekLift[]): Named[] => listed(lifts).map((l) => ({ ...l, name: toExerciseDisplay(l.ex).name }));
  return {
    sessions: week.sessions,
    best: named(week.best),
    bestCount: week.best.length,
    held: week.held,
    cut: resolveActivePhase() === 'CUT',
  };
}
