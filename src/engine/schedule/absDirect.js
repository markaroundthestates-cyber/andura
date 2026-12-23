// ══ ABS DIRECT — direct ab work, by swap, when the deficit allows it ════════
// Founder 2026-12-14: "Abdomen direct de 2-3 ori pe saptamana, cu 2-3 seturi pe
// sedinta, prin inlocuire, nu prin adaugare... daca esti pe lose fat ca mine nu cred
// ca are rost sa mai bagam volum". Abs carry MEV 0 (the compounds cover the trunk), so
// the engine never programmed them. For an aesthetic goal they matter — but not on a
// real cut, where the deficit already trims volume and ab work does not burn the fold.
//
//   - Gate (auto mode): open while the deficit is under 5% of maintenance, closed above
//     10%; in between it keeps its last state, so a noisy scale near the edge does not
//     make the abs appear one week and vanish the next.
//   - Days: 2/week (3-4 training days) or 3/week (5+), counted on what was actually
//     trained this week (the week is a budget, not a timetable), never within ~2 days
//     of the last ab session. Sets: 3 on a 2-day week, 2 on a 3-day week (~6/week).
//   - Today's composition reads only sessions BEFORE today, so it does not change
//     after the ab exercise is logged.
// PURE.

import { isEnabled } from '../../util/featureFlags.js';

export const ABS_GATE_OPEN_BELOW = 0.05;
export const ABS_GATE_CLOSE_ABOVE = 0.1;
export const ABS_MIN_GAP_HOURS = 44;

const CORE = 'core';

/**
 * @param {{ phase?: string, severity?: number } | null | undefined} magnitude
 * @param {boolean} wasOpen
 * @returns {boolean}
 */
export function absGateOpen(magnitude, wasOpen) {
  if (!magnitude || magnitude.phase !== 'CUT') return true;
  const s = Number(magnitude.severity) || 0;
  if (s < ABS_GATE_OPEN_BELOW) return true;
  if (s > ABS_GATE_CLOSE_ABOVE) return false;
  return wasOpen === true;
}

/**
 * Ab sessions trained this week before today + the last ab session ever (before today).
 * @param {ReadonlyArray<{ ts?: number, exercises?: ReadonlyArray<{ exerciseName?: string, sets?: unknown[] }> }>} sessions
 * @param {number} weekStartMs
 * @param {number} dayStartMs
 * @param {(name: string) => { muscle_target_primary?: string } | null | undefined} metaOf
 * @returns {{ count: number, lastTs: number | null }}
 */
export function absSessionsBefore(sessions, weekStartMs, dayStartMs, metaOf) {
  const engineKey = isEnabled('dp_session_engine_key_v1');
  let count = 0;
  let lastTs = null;
  for (const s of Array.isArray(sessions) ? sessions : []) {
    const ts = s?.ts;
    if (typeof ts !== 'number' || ts >= dayStartMs) continue;
    const hasAbs = (Array.isArray(s.exercises) ? s.exercises : []).some(
      (e) => Array.isArray(e?.sets) && e.sets.length > 0
        && metaOf((engineKey ? e.engineName ?? e.exerciseName : e.exerciseName) ?? '')?.muscle_target_primary === CORE,
    );
    if (!hasAbs) continue;
    if (ts >= weekStartMs) count += 1;
    if (lastTs === null || ts > lastTs) lastTs = ts;
  }
  return { count, lastTs };
}

/**
 * @param {{ daysPerWeek: number, count: number, lastTs: number | null, nowMs: number }} p
 * @returns {{ sets: number, days: number } | null} days = ab sessions planned this week
 */
export function absDirectToday({ daysPerWeek, count, lastTs, nowMs }) {
  const n = Math.max(1, Math.round(Number(daysPerWeek) || 1));
  const target = n <= 2 ? n : n >= 5 ? 3 : 2;
  if (count >= target) return null;
  if (typeof lastTs === 'number' && nowMs - lastTs < ABS_MIN_GAP_HOURS * 3600000) return null;
  return { sets: target >= 3 ? 2 : 3, days: target };
}

/**
 * The days ahead that will really train abs. Each day of the week is composed without the ones
 * before it, so every one of them still finds the abs due; the weekly count and the gap above
 * keep 2-3 of them.
 * @param {{ days: number[], daysPerWeek: number, count: number, lastTs: number | null, today: number, nowMs: number }} p
 *   days / today = weekdays (Monday = 0); count / lastTs = ab sessions so far (absSessionsBefore)
 * @returns {number[]}
 */
export function absDaysAhead({ days, daysPerWeek, count, lastTs, today, nowMs }) {
  const kept = [];
  for (const d of [...days].sort((a, b) => a - b)) {
    const at = nowMs + (d - today) * 86400000;
    if (!absDirectToday({ daysPerWeek, count: count + kept.length, lastTs, nowMs: at })) continue;
    kept.push(d);
    lastTs = at;
  }
  return kept;
}
