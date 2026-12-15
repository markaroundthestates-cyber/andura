// Return-after-gap boundary for DP._returnDeload — moved out of dp.js (size guard). Pure:
// reads the newest-first log rows only.
//
// dp_return_deload_sessions_v1 (Codex audit 12-15, weight #3/#9) — logs hold ONE row per
// SET: 12 rows were ~3 sessions, the ramp counted sets (3 sets at the first comeback =
// "session 3" → ramp over after one visit), and the LONGEST gap in the window won, so a
// fresh 4-week break behind an older 8-week one got no deload at all. With the flag the
// caller reads ~8 sessions; here distinct sessions are counted and the newest gap wins.

/**
 * @param {Array<{ts: number|string, w: number|string, session?: number}>} logs newest-first, ts DESC, ≥1 row
 * @param {number} ms now (epoch ms)
 * @param {number} gapMinMs the trigger gap
 * @param {boolean} perSession dp_return_deload_sessions_v1
 * @returns {{ gapMs: number, preGapW: number, session: number } | null} null = no qualifying gap
 */
export function findReturnGap(logs, ms, gapMinMs, perSession) {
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
    return { gapMs: gapFromNow, preGapW: Number(logs[0].w), session: 0 };
  }
  if (boundary >= 0) {
    // Already logged 1+ comeback sessions — we are mid-ramp. Pre-gap load is the
    // log just BEFORE the boundary (logs[boundary + 1]); comeback session index
    // = how many logs landed at/after the boundary (boundary is 0-based newest-
    // first, so boundary === 0 → 1 comeback log so far → session 1, etc.).
    const session = perSession
      ? new Set(logs.slice(0, boundary + 1).map((r) => r.session ?? new Date(Number(r.ts)).toDateString())).size
      : boundary + 1;
    return { gapMs, preGapW: Number(logs[boundary + 1].w), session };
  }
  return null;
}
