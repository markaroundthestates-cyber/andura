// ══ #43 DP LOOKBACK — multi-session demonstrated base (not last-session-only) ══
// Backlog #43. The case: Lat Pulldown recommended ~45 kg despite a clearly
// stronger recent history (59-64 kg sessions, one weak session). dp.js anchors the
// progression on `lastW = lastLog.w` — the SINGLE newest log row (dp.js getState).
// The PR-floor (_demoWorkingW) catches that back up ONLY through the non-hard /
// hit-reps catch-up gate; when the latest session was rated hard or fell short, the
// gate is suppressed and the engine eases from the one weak session — forgetting
// what the user demonstrated a session or two ago. That is the last-session-only
// failure.
//
// FIX: a demonstrated BASE aggregated over the last 3 DISTINCT sessions of the
// exercise, in RIR-corrected e1RM space (the engine's currency — same as the
// PR-floor / Kalman, via dp.js's e1RMForSet closure; inline Epley fallback for
// pure-fn callers).
//
// AGGREGATION CHOICE — MAX-OF-MEDIANS over the last 3 distinct sessions, then an
// ANTI-REGRESSION clamp toward the latest session. Why each piece:
//   • PER-SESSION MEDIAN (not the session's top single set): one fluke-heavy
//     warm-up-mislogged or ego set in an old session must not define the base. The
//     median is the session's robust working level.
//   • MAX across the 3 sessions: "do not forget what the user can do" — the base is
//     the best robust session of the recent three, so one weak session cannot pull
//     it down. (Constrained below — it is NOT a free ratchet to ancient strength.)
//   • RECENCY GUARD (anti-regression after a layoff): the base is NOT allowed to sit
//     more than MAX_LIFT_ABOVE_LATEST above the LATEST session's own level. So if the
//     user genuinely came back weaker (latest session well below the recent best),
//     the base eases down WITH them rather than forcing the old number back instantly
//     — it remembers, but it does not deny the day. A small allowance above the
//     latest absorbs ordinary day-to-day noise (a slightly off session) without
//     erasing the demonstrated base.
//
// NET: the base never URCĂ (rises) just because one OLD session beat the latest
// (the recency guard caps it to the latest + a small band); and the base never
// CRATERS to one weak session's value when the recent history is clearly stronger
// (the max-of-medians floor). It targets "don't forget what the user can do" while
// still honoring the signal of the day.
//
// PURE + DETERMINISTIC: rows in (DP.getLogs-style, newest-first {w,reps,rpe,ts}),
// kg out. No DB, no clock. Returns 0 on thin/cold history → the caller keeps its
// existing single-session base (byte-identical / inert for a new user).

import { e1rmSeries } from './progressionSignal.js';
import { isEnabled } from '../../util/featureFlags.js';

// ── Tunables (DESIGN PROPOSALS — conservative; sim sweep + Daniel before flip) ──
// How many DISTINCT sessions (calendar days) back the base aggregates over. 3 per
// the spec — enough to bridge one off day, short enough to stay current.
export const LOOKBACK_SESSIONS = 3;
// Minimum DISTINCT sessions required before the lookback produces a base. < this →
// 0 (inert; the caller's single-session path stands). One session is not a lookback.
export const MIN_SESSIONS = 2;
// A layoff long enough to detrain (mirrors DP.RETURN_GAP_MIN_WEEKS = 3).
export const GAP_CUT_DAYS = 21;
// Recency guard: the multi-session base may sit at most this FRACTION above the
// LATEST session's own e1RM level. 5% absorbs ordinary one-session noise (a slightly
// flat day) without forcing an old number back; beyond it (a real layoff — the
// latest session is materially weaker) the base eases down with the user. So a true
// comeback is NOT shoved back to pre-break strength on session one.
export const MAX_LIFT_ABOVE_LATEST = 0.05;

/**
 * Median of a numeric array (sorted copy; no mutation). Empty → 0.
 * @param {number[]} arr
 * @returns {number}
 */
function median(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Group log rows (newest-first) into the most-recent `maxSessions` DISTINCT calendar
 * days, each as the chronological per-set e1RM series for that day. Rows with no
 * usable e1RM are dropped; a row with no `ts` is treated as its own (oldest) day so
 * legacy logs never collapse into a real day. Returns sessions newest-first, each a
 * non-empty number[] of e1RMs. PURE.
 *
 * @param {Array<{w?:number, reps?:number|string, rpe?:number, ts?:number}>} rows newest-first
 * @param {((w:number, reps:number, rpe:number)=>(number|null))|null} e1RMForSet
 * @param {number} maxSessions
 * @returns {number[][]} per-session e1RM series, newest session first
 */
function sessionsFromRows(rows, e1RMForSet, maxSessions) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  // Bucket by calendar day (ts → day index). Keep day order newest-first.
  const byDay = new Map(); // dayKey → rows[] (preserve newest-first within a day)
  const order = []; // dayKeys in first-seen (newest-first) order
  let legacyCounter = 0;
  for (const l of rows) {
    const ts = Number(l && l.ts);
    const dayKey = Number.isFinite(ts) && ts > 0
      ? `d${Math.floor(ts / 86400000)}`
      : `legacy${legacyCounter++}`; // each ts-less row = its own day (never merge)
    if (!byDay.has(dayKey)) { byDay.set(dayKey, []); order.push(dayKey); }
    byDay.get(dayKey).push(l);
  }
  const out = [];
  for (const dayKey of order) {
    if (out.length >= maxSessions) break;
    // Per-day e1RM series — reuse e1rmSeries with a window covering the whole day.
    const dayRows = byDay.get(dayKey);
    const series = e1rmSeries(dayRows, e1RMForSet, dayRows.length);
    if (series.length > 0) out.push(series);
  }
  return out;
}

/**
 * Demonstrated working e1RM (kg-scale e1RM, NOT a back-solved working kg) aggregated
 * over the last LOOKBACK_SESSIONS distinct sessions: MAX of the per-session medians,
 * clamped by the recency guard (never more than MAX_LIFT_ABOVE_LATEST above the
 * latest session's own median). Returns 0 when fewer than MIN_SESSIONS usable
 * sessions exist (cold/thin → caller keeps its single-session base).
 *
 * NOTE: this returns an e1RM, mirroring dp._bestE1RM's units, so the caller
 * back-solves it to a working kg with the SAME _kgFromE1RM the engine already uses
 * (dimension-correct, no duplicated inverse). See the wiring spec in the report.
 *
 * @param {Array<{w?:number, reps?:number|string, rpe?:number, ts?:number}>} rows newest-first
 * @param {((w:number, reps:number, rpe:number)=>(number|null))|null} [e1RMForSet] dp.js closure; null → inline Epley
 * @returns {number} demonstrated base e1RM, or 0 when unusable
 */
export function lookbackBaseE1RM(rows, e1RMForSet) {
  const sessions = sessionsFromRows(rows, e1RMForSet, LOOKBACK_SESSIONS);
  if (sessions.length < MIN_SESSIONS) return 0; // one session is not a lookback
  const medians = sessions.map(median).filter((m) => m > 0);
  if (medians.length < MIN_SESSIONS) return 0;
  const maxMedian = Math.max(...medians);
  // Recency guard: the LATEST session is sessions[0] (newest-first).
  const latestMedian = medians[0];
  if (!(latestMedian > 0)) return maxMedian; // defensive: no latest → unclamped max
  const ceiling = latestMedian * (1 + MAX_LIFT_ABOVE_LATEST);
  // Remember the recent best, but never force it more than the small band above the
  // latest session (anti-regression after a layoff). The base also never drops BELOW
  // the latest session itself (max with latestMedian) — the day's level is the floor.
  return Math.max(latestMedian, Math.min(maxMedian, ceiling));
}

/**
 * dp_recent_capacity_floor_v1 (founder live 2026-10-01) — the rows of the most
 * recent LOOKBACK_SESSIONS distinct calendar days, so "demonstrated" capacity
 * means demonstrated RECENTLY. The demo floor took the best set of the last 12
 * logs: Cable Row 73x10 (one set, rated greu, 08-29) floored the rec at 73 for a
 * month while he logged 66x7-9 every session — four sessions of "catch up to your
 * real level" on a 1000 kcal cut. Same day bucketing as sessionsFromRows. Fewer
 * than MIN_SESSIONS distinct days → rows unchanged (a single session is not a
 * window; cold/thin history keeps its existing behavior). PURE.
 * @template T
 * @param {T[]} rows newest-first
 * @returns {T[]}
 */
export function recentSessionRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const days = [];
  let legacyCounter = 0;
  const keyOf = (l) => {
    const ts = Number(l && /** @type {any} */ (l).ts);
    return Number.isFinite(ts) && ts > 0 ? `d${Math.floor(ts / 86400000)}` : `legacy${legacyCounter++}`;
  };
  const keys = rows.map(keyOf);
  for (const k of keys) {
    if (!days.includes(k)) days.push(k);
  }
  if (days.length < MIN_SESSIONS) return rows;
  let window = days.slice(0, LOOKBACK_SESSIONS);
  // dp_recent_window_gap_cut_v1 (founder replay 2026-10-09): Leg Press done twice in
  // four months — the 3-session window reached back across a 14-week gap to June's
  // 230 kg at his OLD gym, so 90 kg today read as "easy, catch up to your real level
  // 230". Capacity from before a layoff (>= GAP_CUT_DAYS between sessions) is not
  // current capacity: the window stops at the gap (the post-gap sessions speak).
  if (isEnabled('dp_recent_window_gap_cut_v1')) {
    for (let i = 1; i < window.length; i++) {
      const newer = Number(window[i - 1].slice(1));
      const older = Number(window[i].slice(1));
      if (window[i].startsWith('d') && window[i - 1].startsWith('d') && newer - older >= GAP_CUT_DAYS) {
        window = window.slice(0, i);
        break;
      }
    }
  }
  const keep = new Set(window);
  const kept = rows.filter((_, i) => keep.has(keys[i]));
  return isEnabled('dp_disproved_set_v1') ? withoutDisproved(kept, rows) : kept;
}

// dp_disproved_set_v1 (founder 2026-12-11) — Dan logged one 27 kg x 13 under DB Hammer
// Curl (12-02, a cable pin); it floored every later rec at 28 kg while he did 20x4 and
// 20x5. One lone set this far above everything else he has done, on a lift he has
// trained again since, is not capacity.
export const DISPROVED_RATIO = 1.3;
export const DISPROVED_MIN_OTHERS = 4;

/**
 * `kept` without the lone set of `rows` (loneTopSet). PURE.
 * @template T @param {T[]} kept @param {T[]} rows newest-first @returns {T[]}
 */
export function withoutDisproved(kept, rows) {
  const top = loneTopSet(rows);
  return top ? kept.filter((l) => l !== top) : kept;
}

// dp_lone_set_unconfirmed_v1 (founder 2026-12-15: "andura trebuia sa isi dea seama din
// istoricul lui dan ca ceva nu e in regula si sa trateze asta ca un typo... pana nu are
// dovezi clare") — the lone set is held back from the moment it is logged, not only once a
// later session exists (Dan got 28 kg the very next session). A second set near it is the
// evidence that makes it count (it is then no longer lone). Reps count up to 12, as in the
// engine's e1RM — uncapped, a high-rep set reads as a jump (his June 200 x 30 calf raise vs
// 180 x 12 would have been flagged; capped, only Dan's 27 x 13 is, on both accounts' data).
/**
 * The one set whose estimated max is at least DISPROVED_RATIO x every other one in `rows`
 * (with DISPROVED_MIN_OTHERS others), or null. Flag OFF: only once a later session exists,
 * reps uncapped.
 * PURE apart from the flag read.
 * @template T @param {T[]} rows @returns {T|null}
 */
export function loneTopSet(rows) {
  if (!Array.isArray(rows)) return null;
  const unconfirmed = isEnabled('dp_lone_set_unconfirmed_v1');
  const repCap = unconfirmed ? 12 : Infinity;
  const est = (/** @type {any} */ l) => Number(l?.w) * (1 + Math.min(repCap, parseInt(String(l?.reps), 10) || 0) / 30);
  const valid = rows.filter((l) => est(l) > 0);
  if (valid.length < DISPROVED_MIN_OTHERS + 1) return null;
  const top = valid.reduce((a, b) => (est(b) > est(a) ? b : a));
  const second = Math.max(...valid.filter((l) => l !== top).map(est));
  if (est(top) < DISPROVED_RATIO * second) return null;
  if (unconfirmed) return top;
  const day = (/** @type {any} */ l) => Math.floor(Number(l?.ts) / 86400000);
  return valid.some((l) => day(l) > day(top)) ? top : null;
}

// dp_lone_last_anchor_v1 (Codex audit 12-15, weight #4) — a typo on the LAST set (70 x 11
// among his 40 x 10s) anchored DP.getState on 70; the capacity floors already skip it.
// The newest set that is not that lone jump is the anchor.
/**
 * @template {{ ts?: number|string }} T
 * @param {Array<{ ts?: number|string }>} window newest-first rows loneTopSet judges (~12)
 * @param {T[]} logs newest-first rows getState reads
 * @returns {T|undefined}
 */
export function loneLastAnchor(window, logs) {
  if (!logs[1]) return logs[0];
  const lone = loneTopSet(window);
  return lone && lone.ts === logs[0]?.ts ? logs[1] : logs[0];
}

// dp_session_top_anchor_v1 (founder replay 2026-12-21) — the anchor was the LAST logged set:
// RDL 90x7 after 120x3 (greu), Machine Shoulder Press 50x8 after 60x8 / 60x7, so the next rec
// started from a back-off. The anchor is now the newest session's top working set: heaviest
// load (most reps on a tie), skipping a failed set (greu AND under rMin, the floors' rule)
// and the lone typo set (the same failed-set rule the PR-floors use; a hard short set is the
// ego jump egoCap.isEgoJump caps in-session). undefined when that session has none (caller
// keeps its legacy anchor).
/**
 * @template {{ w?: number, reps?: number|string, rpe?: number, ts?: number|string, session?: number, date?: string }} T
 * @param {T[]} rows newest-first
 * @param {number} rMin
 * @param {boolean} [onlyFull] skip every set under rMin, however it was rated
 * @returns {T|undefined}
 */
export function sessionTopSet(rows, rMin, onlyFull = false) {
  if (!Array.isArray(rows) || !rows[0]) return undefined;
  const key = (/** @type {any} */ l) => l?.session ?? l?.date ?? Math.floor(Number(l?.ts) / 86400000);
  const reps = (/** @type {any} */ l) => parseInt(String(l?.reps), 10);
  const lone = isEnabled('dp_lone_last_anchor_v1') ? loneTopSet(rows) : null;
  const end = rows.findIndex((l) => key(l) !== key(rows[0]));
  const session = (end < 0 ? rows : rows.slice(0, end))
    .filter((l) => l !== lone && Number(l.w) > 0 && !((onlyFull || (Number(l.rpe) || 7) >= 8.5) && !(reps(l) >= rMin)));
  let top;
  for (const l of session) {
    if (!top || Number(l.w) > Number(top.w) || (Number(l.w) === Number(top.w) && reps(l) > reps(top))) top = l;
  }
  return top;
}
