// Return-after-gap boundary for DP._returnDeload — moved out of dp.js (size guard). Pure:
// reads the newest-first log rows only.
//
// dp_return_deload_sessions_v1 (Codex audit 12-15, weight #3/#9) — logs hold ONE row per
// SET: 12 rows were ~3 sessions, the ramp counted sets (3 sets at the first comeback =
// "session 3" → ramp over after one visit), and the LONGEST gap in the window won, so a
// fresh 4-week break behind an older 8-week one got no deload at all. With the flag the
// caller reads ~8 sessions; here distinct sessions are counted and the newest gap wins.

import { isEnabled } from '../../util/featureFlags.js';
import { withoutFinishers } from './finishers.js';
import { loneLastAnchor, sessionTopSet } from './baseLookback.js';

// dp_pregap_skip_lone_v1 (Codex fix-review 12-16 ww #1) — a lone typo on the last set
// before the break (70 among 40s) anchored the comeback, and the per-session ramp carries
// that anchor for 3 visits (55, 65 instead of ~40). The newest pre-gap row that is not
// the lone top set (loneTopSet) of the pre-gap window is the anchor.
//
// dp_pregap_top_set_v1 (2026-12-23) — that newest row is the back-off when he ends on one:
// squats 60 x 8, 80 x 7, 80 x 5, 60 x 8 came back from 60, told 50 and did 80. The anchor is the
// heaviest set of that last session done for the reps asked: a triple at 120 before 90 x 9 does
// not count, nor the lone typo. A session with no such set keeps the row above.
/**
 * @param {Array<any>} logs @param {number} start
 * @param {number} asked fewest reps of a full set
 */
const preGapRow = (logs, start, asked) => (isEnabled('dp_pregap_top_set_v1') && sessionTopSet(withoutFinishers(logs.slice(start, start + 24)).slice(0, 12), asked, true))
  || (isEnabled('dp_pregap_skip_lone_v1') ? loneLastAnchor(logs.slice(start, start + 12), logs.slice(start)) : logs[start]);

// dp_return_anchor_chain_v1 (audit 12-20 engine-2) — a lift trained every 3-4 weeks is
// always on a comeback: each visit anchored on the load the LAST comeback had already cut,
// so it stepped down for ever with every set rated easy (60 → 40 → 30 → 20 → 10). When the
// pre-gap visit was itself on the ramp, done as asked and not hard, the load before THAT
// break is the anchor, and the longest break of the chain sets the depth.
/**
 * @param {Array<{ts: number|string, w: number|string, rk?: number|string, rpe?: number, session?: number}>} logs newest-first
 * @param {number} start first pre-gap row @param {number} gapMs @param {number} gapMinMs
 * @param {(gapMs: number, session: number) => boolean} ramping is a visit this far into a comeback still deloaded
 * @param {number} asked
 */
function chainAnchor(logs, start, gapMs, gapMinMs, ramping, asked) {
  let w = Number(preGapRow(logs, start, asked)?.w);
  let longest = gapMs;
  let from = start;
  for (;;) {
    let end = from;
    while (end + 1 < logs.length && Number(logs[end].ts) - Number(logs[end + 1].ts) < gapMinMs) end++;
    if (end + 1 >= logs.length) break;
    const span = Number(logs[end].ts) - Number(logs[end + 1].ts);
    const rows = logs.slice(from, end + 1);
    if (!(span >= gapMinMs) || !ramping(span, visitsIn(rows) - 1)) break;
    if (rows.some((r) => Number(r.rpe) >= 8.5 || Number(r.w) < Number(r.rk))) break;
    const before = Number(preGapRow(logs, end + 1, asked)?.w);
    if (before > w) w = before;
    longest = Math.max(longest, span);
    from = end + 1;
  }
  return { preGapW: w, gapMs: longest, from: Number(logs[from].ts) };
}

/** @param {Array<{ts: number|string, session?: number}>} rows */
const visitsIn = (rows) => new Set(rows.map((r) => r.session ?? new Date(Number(r.ts)).toDateString())).size;

/**
 * @param {Array<{ts: number|string, w: number|string, session?: number}>} logs newest-first, ts DESC, ≥1 row
 * @param {number} ms now (epoch ms)
 * @param {number} gapMinMs the trigger gap
 * @param {boolean} perSession dp_return_deload_sessions_v1
 * @param {((gapMs: number, session: number) => boolean) | null} [ramping] dp_return_anchor_chain_v1
 * @param {number} [asked] fewest reps of a full set (dp_pregap_top_set_v1)
 * @returns {{ gapMs: number, preGapW: number, session: number, from: number, to: number } | null} null = no
 *   qualifying gap; from / to = the last session before it (of the whole chain) and the first one back
 */
export function findReturnGap(logs, ms, gapMinMs, perSession, ramping = null, asked = 8) {
  // Find the gap boundary: the largest span between consecutive (newest-first)
  // logs that exceeds the trigger. logs[i] is newer than logs[i+1]; the span
  // logs[i].ts - logs[i+1].ts is the gap the user took BEFORE logging logs[i].
  let boundary = -1; // index of the FIRST post-gap (comeback) log, newest-first
  let gapMs = 0;
  for (let i = 0; i < logs.length - 1; i++) {
    const a = Number(logs[i].ts);
    const b = Number(logs[i + 1].ts);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const span = a - b;
    if (span >= gapMinMs && span > gapMs) {
      gapMs = span;
      boundary = i;
      if (perSession) break; // newest qualifying gap = the comeback in progress
    }
  }

  // Also consider the gap from the LAST log to NOW (the user is back today but
  // has not logged yet this session) — the most common comeback case.
  const lastTs = Number(logs[0].ts);
  const gapFromNow = Number.isFinite(lastTs) ? ms - lastTs : 0;
  if (gapFromNow >= gapMinMs && (perSession || gapFromNow >= gapMs)) {
    // First session back, nothing logged post-gap yet. Pre-gap load = last log.
    if (ramping) return { ...chainAnchor(logs, 0, gapFromNow, gapMinMs, ramping, asked), session: 0, to: ms };
    return { gapMs: gapFromNow, preGapW: Number(preGapRow(logs, 0, asked)?.w), session: 0, from: lastTs, to: ms };
  }
  if (boundary >= 0) {
    // Already logged 1+ comeback sessions — we are mid-ramp. Pre-gap load is the
    // log just BEFORE the boundary (logs[boundary + 1]); comeback session index
    // = how many logs landed at/after the boundary (boundary is 0-based newest-
    // first, so boundary === 0 → 1 comeback log so far → session 1, etc.).
    const session = perSession
      ? visitsIn(logs.slice(0, boundary + 1))
      : boundary + 1;
    const to = Number(logs[boundary].ts);
    if (ramping) return { ...chainAnchor(logs, boundary + 1, gapMs, gapMinMs, ramping, asked), session, to };
    return { gapMs, preGapW: Number(preGapRow(logs, boundary + 1, asked)?.w), session, from: Number(logs[boundary + 1].ts), to };
  }
  return null;
}
