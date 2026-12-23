// ══ ONE LIGHT WEEK AT A TIME (dp_deload_no_chain_v1, founder 2026-12-22) ═════════
// The reactive deload (fatigue signal) and the scheduled one (4th week) did not know about
// each other: a reactive Wednesday-Sunday ran into the scheduled week, or the fatigue signal
// (it reads three weeks of log) fired again the Monday after it: up to 7 light sessions.
// One light week = LIGHT_DAYS from its first light session. Then:
//   - the scheduled week next to a reactive deload is cancelled (only what is left of the
//     same light week still runs light);
//   - no reactive deload for COOL_DAYS after a light week, scheduled or not. Later than that
//     a fatigue signal works as before.
// dp_deload_after_week_off_v1: a whole week without one session was the rest already, so the
// scheduled week right after it is cancelled too. A session or two missed changes nothing, and
// a scheduled week he trained hard through is not moved.
// Reads the sessions the store marked `deload` (the ones really done light). Pure.

import { isEnabled } from '../../util/featureFlags.js';

const LIGHT_DAYS = 7;
const COOL_DAYS = 7;
const DAY_MS = 86400000;

/** Local calendar day number. @param {number} ts */
const dayOf = (ts) => {
  const d = new Date(ts);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
};

/**
 * @param {ReadonlyArray<{ts?: number, deload?: boolean}>} sessions any order
 * @param {number} now
 * @param {number} daysIntoScheduled days since the Monday of the scheduled light week, or -1
 *   when today is not in one
 * @returns {{ skipScheduled: boolean, holdReactive: boolean }}
 */
export function lightWeekGap(sessions, now, daysIntoScheduled) {
  const today = dayOf(now);
  const done = sessions
    .filter((s) => Number.isFinite(Number(s?.ts)) && Number(s.ts) <= now)
    .map((s) => ({ day: dayOf(Number(s.ts)), light: s.deload === true }))
    .sort((a, b) => a.day - b.day);
  const weekOff = daysIntoScheduled >= 0 && isEnabled('dp_deload_after_week_off_v1')
    && done.some((s) => s.day < today - daysIntoScheduled) && !done.some((s) => s.day >= today - daysIntoScheduled - 7 && s.day < today - daysIntoScheduled);
  let start = -Infinity;
  for (const s of done) if (s.light && s.day - start >= LIGHT_DAYS) start = s.day;
  if (!(today - start < LIGHT_DAYS + COOL_DAYS) && !(daysIntoScheduled >= 0)) return { skipScheduled: false, holdReactive: false };

  const over = today - start >= LIGHT_DAYS;
  const holdReactive = over && today - start < LIGHT_DAYS + COOL_DAYS;
  if (!(daysIntoScheduled >= 0)) return { skipScheduled: false, holdReactive };
  // The light week that began before this scheduled one, close enough to touch it.
  const monday = today - daysIntoScheduled;
  const near = start < monday && monday - start < LIGHT_DAYS + COOL_DAYS;
  // It had already ended (a normal session followed it), or its seven days are up.
  const ended = done.some((s) => !s.light && s.day > start && s.day < monday);
  return { skipScheduled: weekOff || (near && (over || ended)), holdReactive };
}
