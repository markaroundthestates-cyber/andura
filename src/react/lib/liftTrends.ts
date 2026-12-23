// ══ LIFT TRENDS — the Progres card's reading of progressTrend ══════════════════
// progres_lift_trend_v1. Reads the set log and the energy phase; never writes.

import { DB } from '../../db.js';
import { liftTrends } from '../../engine/progressTrend';
import type { LiftTrend, TrendSetRow } from '../../engine/progressTrend';
import { isEnabled } from '../../util/featureFlags.js';
import { listOf } from './storeMerge';
import { resolveActivePhase } from './phaseResolution';
import { withoutFinishers } from '../../engine/dp/finishers.js';
import { resolveExerciseName } from '../../engine/exerciseLibrary.js';
import { toExerciseDisplay } from './exerciseDisplay';

export interface LiftTrendsView {
  lifts: Array<LiftTrend & { name: string }>;
  /** On a cut, holding is the win and a small drop is expected. */
  cut: boolean;
}

function localIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Null when the card is off or no lift has enough sessions yet. */
export function readLiftTrends(now: number = Date.now()): LiftTrendsView | null {
  if (!isEnabled('progres_lift_trend_v1')) return null;
  // One lift whatever name its rows were logged under (RO, EN, a renamed exercise).
  const rows = withoutFinishers(listOf(DB.get('logs') as TrendSetRow[] | undefined).map((r) => (r.ex ? { ...r, ex: resolveExerciseName(r.ex) ?? r.ex } : r)));
  const lifts = liftTrends(rows, localIso(now));
  if (!lifts.length) return null;
  return {
    lifts: lifts.map((l) => ({ ...l, name: toExerciseDisplay(l.ex).name })),
    cut: resolveActivePhase() === 'CUT',
  };
}
