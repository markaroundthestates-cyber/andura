// ══ PR RECORDS WRITEBACK — CRIT #3 + MED #8 shape-check audit chat 5 ════════
// Post-D028 vanilla retire React-side PostRpe.handleSubmit never persists
// pr-records. MMI Engine #9 silent cap LANDED 53b97dff but
// buildSilentMmiContext returns null when prRecords.length === 0 ->
// returning user 6+mo never receives baseline weight protection.
//
// Shim additive: handleSubmit runs detectPR vs DB.get('logs') prior session
// history, enriches per-set isPR flag in exercises breakdown, then post-
// finishSession refreshes pr-records hash via extractAndSavePRs-equivalent
// pure scan. MMI Engine #9 now activatable in production real.
//
// Cross-refs:
//   - src/pages/coach/pr.js#extractAndSavePRs (legacy semantic reference)
//   - src/engine/prEngine.js#detectPR (PR detection contract)
//   - src/react/lib/prHistoryAggregate.ts#getPRHistoryAll (downstream consumer)
//   - src/react/lib/engineWrappers.ts#buildSilentMmiContext (MMI input)

import { detectPR, recordContradictedBy } from '../../engine/prEngine.js';
import { getMetricType } from '../../engine/metricType.js';
import { loneTopSet } from '../../engine/dp/baseLookback.js';
import { isEnabled } from '../../util/featureFlags.js';
import { DB } from '../../db.js';
import { isAssisted } from '../../engine/dp/assistedLift.js';
import type {
  LogEntry,
  SessionExerciseBreakdown,
} from '../stores/workoutStore';

export interface PRRecordEntry {
  ex: string;
  kg: number;
  reps: number;
  date: string;
  ts: number;
  score: number;
}

// Engine prEngine.js#detectPR coerces ex.reps via Number(); both string
// (from src/pages/coach/logging.js:195 logEntry.reps = String(input)) +
// numeric (workoutStore ExerciseHistoryEntry.reps) accepted upstream.
// Local PriorHistoryEntry mirrors prEngine.d.ts#PRHistoryEntry exactly
// (reps: number) — string log reps are coerced via Number() at intake.
interface PriorHistoryEntry {
  ex?: string;
  w?: number;
  reps?: number;
  baseline?: boolean;
  // cycle16-calib-enrich-strip: detectPR excludes BOTH baseline AND calibration
  // from prevBest (prEngine.js). The enrich path must carry calibration too, or a
  // prior calibration anchor is read as a real prevBest (HIDING a genuine PR).
  calibration?: boolean;
}

interface RawLogEntry {
  ex?: string;
  w?: number;
  reps?: number | string;
  baseline?: boolean;
  calibration?: boolean;
  ts?: number;
  session?: number;
}

/** Which log rows are this same workout, saved once already: the app died between its rows and
 *  the history, reopened the workout and is saving it again. Also the row of a set he deleted
 *  in between. Rows of one save share `session`. */
export function savedBefore(
  rows: ReadonlyArray<{ ts?: number; session?: number }>,
  setTimestamps: ReadonlyArray<number>,
): (row: { ts?: number; session?: number }) => boolean {
  const own = new Set(setTimestamps.filter(Number.isFinite));
  const saves = new Set<number>();
  for (const r of rows) if (r && own.has(r.ts as number) && Number.isFinite(r.session)) saves.add(r.session as number);
  return (r) => own.has(r?.ts as number) || saves.has(r?.session as number);
}

function coercePriorHistory(logs: RawLogEntry[]): PriorHistoryEntry[] {
  return logs.map((l) => {
    const reps = typeof l.reps === 'string' ? Number(l.reps) : l.reps;
    const entry: PriorHistoryEntry = {};
    if (l.ex !== undefined) entry.ex = l.ex;
    if (l.w !== undefined) entry.w = l.w;
    if (reps !== undefined) entry.reps = reps;
    if (l.baseline !== undefined) entry.baseline = l.baseline;
    if (l.calibration !== undefined) entry.calibration = l.calibration;
    return entry;
  });
}

/**
 * Enrich exercises breakdown cu isPR flag per set. Iterates each set
 * chronologically (by set timestamp across slots; untimed sets in slot order) and
 * runs detectPR against accumulating prior history. PR detection follows
 * src/engine/prEngine.js semantics — weight / reps / volume PR types.
 *
 * Pure function — no DB writes. Returns new array (immutable input
 * preserved per ADR 026 §9). Used by PostRpe.handleSubmit before
 * finishSession so workoutStore persists isPR flags through summary path.
 *
 * @param exercises Existing breakdown without isPR populated.
 * @param priorLogs Prior session log entries (DB.get('logs') ?? []).
 * @returns New exercises array cu set.isPR populated.
 */
export function enrichExercisesWithPR(
  exercises: SessionExerciseBreakdown[],
  priorLogs: RawLogEntry[],
): SessionExerciseBreakdown[] {
  // ── BUILD F6b V2 #14 — carry the PR TYPE forward (spec §1b.1) ─────────────
  // detectPR already emits 'weight'|'reps'|'volume'; today this writeback
  // collapses all three to a flat `isPR: true` so a rep/volume PR is invisible.
  // When dp_rep_volume_pr_v1 is ON we additionally stamp `set.prType` so the
  // badge can render a per-type label. The field is additive + optional — OFF
  // (or any pre-existing isPR reader) ignores it → byte-identical. Flag read
  // once per call (cheap, deterministic per finishSession).
  const typedPR = isEnabled('dp_rep_volume_pr_v1');
  // Accumulator — starts with coerced prior logs, grows as sets are "logged".
  // Judged against its own rows, a workout saved a second time (app killed in the first save)
  // lost every badge.
  const again = savedBefore(priorLogs, exercises.flatMap((ex) => ex.sets.map((s) => s.timestamp)));
  const acc: PriorHistoryEntry[] = coercePriorHistory(priorLogs.filter((l) => !again(l)));
  const out = exercises.map((ex) => ({ ...ex, sets: ex.sets.slice() }));
  // Codex fix-review 12-16 ww #4 — sets are judged in the order they were DONE, across
  // slots: 60 x 8 kept from a swapped-away slot (archive 1000+) then 55 x 8 back on the
  // lift sorted AFTER slot 0 by key, so 55 was stamped a PR. Untimed sets keep slot order.
  const order = out
    .flatMap((ex, i) => ex.sets.map((s, j) => ({ i, j, ts: Number.isFinite(s.timestamp) ? s.timestamp : Infinity })))
    .sort((a, b) => (a.ts - b.ts) || 0);
  for (const { i, j } of order) {
    const ex = out[i]!;
    // PR detection compares against the persisted logs (DB('logs')), which are
    // keyed on the ENGLISH canonical engineName. Comparing under the RO display
    // name found no prior history → a false PR every session (Daniel P0
    // 2026-06-05). Use engineName; fall back to exerciseName for legacy breakdowns.
    const prKey = ex.engineName ?? ex.exerciseName;
    const s = ex.sets[j]!;
    // detectPR contract: { w, reps }. Returns null when no PR.
    const detection = detectPR(prKey, { w: s.kg, reps: s.reps }, acc);
    // Add this set to accumulator AFTER detection (so within-session
    // progressive overload can produce multiple PRs on same exercise). Carry the
    // calibration flag so a within-session calibration set is excluded from later
    // sets' prevBest (matches detectPR's calibration exclusion).
    acc.unshift({ ex: prKey, w: s.kg, reps: s.reps, ...(s.calibration ? { calibration: true } : {}) });
    // A calibration set is a level-set anchor, NOT a contested attempt — never
    // stamp it as a PR (a false PR badge would persist on the user's own anchor).
    if (!detection || s.calibration) continue;
    ex.sets[j] = typedPR
      ? { ...s, isPR: true, prType: detection.type }
      : { ...s, isPR: true };
  }
  return out;
}

/**
 * Refresh pr-records hash from current DB.logs. Scan all non-baseline logs,
 * keep the per-exercise set with the highest DEMONSTRATED e1RM (Epley
 * kg*(1+reps/30)) — the user's best, the same definition IstoricDetail's
 * peakOneRM uses. Persist sorted desc by ts.
 *
 * Was: max SCORE (kg × reps). That curated the max-VOLUME set, so a high-rep
 * back-off (62.5×12, score 750) beat a heavier low-rep set (100×5, score 500)
 * with a HIGHER e1RM — the Istoric landing PR row then rendered Epley of the
 * volume set (~87.5kg) while IstoricDetail showed the session's peak e1RM
 * (~116.7kg) for the very same exercise (two surfaces, one truth, disagreeing).
 * Curating by e1RM makes the recorded set the best-e1RM set, so the landing
 * "~X kg 1RM" == IstoricDetail "1RM est: X kg" == the demonstrated peak, and
 * the displayed kg×reps belong to that same set (no within-row contradiction).
 * Also corrects the MMI peak-weight lookup (engineWrappers.mmi.ts reads
 * pr-records[].kg as peak-pre-pause): the heaviest demonstrated set, not a
 * lighter volume set. `score` stays = kg*reps of the recorded set (truthful).
 *
 * Soft-fail: any DB throw is swallowed. Preserves zero-throw render
 * contract Zustand action boundary downstream.
 *
 * @returns Array of PR records that were persisted (or [] on failure).
 */
function epleyE1RM(kg: number, reps: number): number {
  return kg * (1 + reps / 30);
}

/**
 * @param merge When true (DEFAULT — the finish path), MERGE into the existing
 *   pr-records: per exercise keep the higher-e1RM of {existing record, best in the
 *   current logs window}. logs is capped at LOGS_MAX=5000 (oldest dropped), so a
 *   destructive rebuild REGRESSED an all-time PR the moment its source log row aged
 *   out (120kg → 100kg). pr-records is a tiny one-row-per-exercise store, so
 *   retaining a record whose source log was pruned is correct + cheap.
 *
 *   When false (the deleteSession recompute path, purgeDeletedSessionLogs), FORCE a
 *   full rebuild from the surviving logs only — a genuinely-deleted PR must be
 *   removable (a merge would make deletions impossible). This preserves the legacy
 *   destructive behavior for that path exactly.
 * @param keep With merge:false, the standing records a rebuild must not lose: their
 *   source log was already pruned out of the window, so the logs cannot restore them.
 * @param older Rows of the sessions still in the history. Read only when a standing record
 *   went away (its set was corrected or deleted): it had REPLACED the previous best of that
 *   lift, and when that set left the logs window only the history still has it.
 */
export function refreshPRRecordsFromLogs(
  { merge = true, keep, older }: { merge?: boolean; keep?: (r: PRRecordEntry) => boolean; older?: () => LogEntry[] } = {},
): PRRecordEntry[] {
  try {
    let logs = DB.get<LogEntry[]>('logs') ?? [];
    // A set corrected from Istoric does not keep the record its typo set.
    const contradicted = recordContradictedBy(logs);
    if (older) {
      const inWindow = new Set(logs.map((l) => `${l.ts}|${l.ex}`));
      const lost = new Set((DB.get<PRRecordEntry[]>('pr-records') ?? [])
        .filter((r) => r && (contradicted(r) || (!merge && !keep?.(r) && !inWindow.has(`${r.ts}|${r.ex}`))))
        .map((r) => r.ex));
      if (lost.size > 0) {
        const windowStart = logs.reduce((m, l) => Math.min(m, l.ts), Infinity);
        logs = [...logs, ...older().filter((l) => l.ts < windowStart && lost.has(l.ex))];
      }
    }
    const calibrationAt = new Set(logs.filter((l) => (l as { calibration?: boolean } | null)?.calibration).map((l) => `${l.ex}|${l.ts}`));
    const prMap: Record<string, PRRecordEntry> = {};
    const e1rmMap: Record<string, number> = {};
    // dp_lone_set_unconfirmed_v1 (founder 2026-12-15) — one set far above everything else
    // on a lift (Dan's 27 x 13 under DB Hammer Curl) is not a record until he repeats it:
    // it is skipped here and, if it already stands as the record, dropped from the seed.
    const lone = new Map<string, LogEntry>();
    if (isEnabled('dp_lone_set_unconfirmed_v1')) {
      const byEx: Record<string, LogEntry[]> = {};
      for (const l of logs) {
        if (!l || !l.w || !l.reps || (l as { baseline?: boolean }).baseline || (l as { calibration?: boolean }).calibration) continue;
        if (getMetricType(l.ex) !== 'reps' || l.durationSec != null) continue;
        (byEx[l.ex] ??= []).push(l);
      }
      for (const [ex, rows] of Object.entries(byEx)) {
        const top = loneTopSet(rows);
        if (top) lone.set(ex, top);
      }
    }
    // MERGE: seed the map with the existing all-time records so a PR whose source
    // log has been pruned out of the 5000-window survives. The deleteSession path
    // (merge=false) skips this seed → a full rebuild that can drop a deleted PR.
    if (merge || keep) {
      const prior = DB.get<PRRecordEntry[]>('pr-records') ?? [];
      for (const r of prior) {
        // On an assisted lift the kg is help: no kg record, and the one already there leaves.
        if (!r || typeof r.ex !== 'string' || !r.kg || contradicted(r) || isAssisted(r.ex)) continue;
        // A record seeded from a calibration probe (100 x 1 to find the load) leaves too (audit 12-21).
        if (calibrationAt.has(`${r.ex}|${r.ts}`)) continue;
        if (!merge && !keep?.(r)) continue;
        if (lone.get(r.ex)?.ts === r.ts) continue;
        prMap[r.ex] = r;
        e1rmMap[r.ex] = epleyE1RM(r.kg, r.reps || 1);
      }
    }
    for (const l of logs) {
      if (!l || !l.w || !l.reps || (l as { baseline?: boolean }).baseline || (l as { calibration?: boolean }).calibration) continue;
      // C19-CARRY-PRWALL-FABRICATED — a metric set (time/carry: Plank, Farmer's Walk,
      // Suitcase Carry) persists w=load>0 + reps:"0" (a TRUTHY string the !l.reps guard
      // misses) + durationSec. parseInt("0",10)||1 then coerces reps→1 and records a
      // bogus "{load} kg x 1 reps" PR — inflating the Records count and polluting the
      // coach prWallRecent slice. A kg PR is a weight×reps concept; a metric set has no
      // reps axis. Skip any non-reps metric row (engine-canonical getMetricType on the
      // ENGLISH log key — the same signal the prescription + IstoricDetail honor), with
      // durationSec as a robust fallback for any row whose name doesn't resolve.
      if (getMetricType(l.ex) !== 'reps' || l.durationSec != null) continue;
      if (lone.get(l.ex) === l || isAssisted(l.ex)) continue;
      const reps = parseInt(l.reps, 10) || 1;
      const e1rm = epleyE1RM(l.w, reps);
      const existing = prMap[l.ex];
      if (!existing || e1rm > (e1rmMap[l.ex] ?? 0)) {
        e1rmMap[l.ex] = e1rm;
        prMap[l.ex] = {
          ex: l.ex,
          kg: l.w,
          reps,
          date: l.date,
          ts: l.ts,
          score: l.w * reps,
        };
      }
    }
    const prs = Object.values(prMap).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    if (JSON.stringify(prs) !== JSON.stringify(DB.get('pr-records'))) DB.set('pr-records', prs);
    return prs;
  } catch {
    return [];
  }
}
