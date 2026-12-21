// ══ PROBE SETS — which history sets were calibration / baseline probes ══════════
// A finished session's history sets do not carry the calibration flag; the durable
// log row written for the same set does, under the same timestamp (summaryToLogEntries
// stamps row.ts = set.timestamp). Readers of sessionsHistory join on it so a
// load-finding probe (180 x 12 to find the load) is never read as a working set,
// like progressTrend and the record refresh already skip it (audit 12-21).

import { DB } from '../../db.js';
import { listOf } from './storeMerge';

/** Timestamps of the calibration and baseline rows of the set log. */
export function readProbeSetTimestamps(): Set<number> {
  const rows = listOf(DB.get('logs') as Array<{ ts?: number; calibration?: boolean; baseline?: boolean }> | undefined);
  const out = new Set<number>();
  for (const r of rows) if ((r.calibration || r.baseline) && Number.isFinite(r.ts)) out.add(r.ts as number);
  return out;
}
