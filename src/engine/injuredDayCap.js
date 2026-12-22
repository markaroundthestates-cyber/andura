// dp_injured_cap_severe_only_v1 (2026-12-21, probe midweek1221) — which pain reports cut
// the week to 3 days.
//
// The injured day cap (dp_lowcap_effective_freq_v1) was added for a judge persona with a
// real KNEE injury asking for 6 days. Its signal was ANY pain-cdl report in 42 days: one
// "usor" shoulder report took a 4-day lifter to 3 Full-body days for six weeks (Friday
// gone, glutes 0, calves 0, hams 3) and "Nu ma mai doare" did not lift it. A local or
// mild pain is already handled per exercise (exclusion tokens, pain demote, pain pin);
// only a SEVERE report (intensity 3, the level muscleRecovery treats as "skip") says he
// cannot train his normal week. A report he cleared afterwards stops counting.
//
// Clearing: "Nu ma mai doare" appends { type: 'pain-cleared', region, ts } to the same
// append-only pain-cdl log. The other pain-cdl readers go through openPainEntries.

import { DB } from '../db.js';
import { PAIN_REGION_GROUP_MAP } from './muscleRecoveryConstants.js';
import { isEnabled } from '../util/featureFlags.js';

const PAIN_CDL_KEY = 'pain-cdl';
const PAIN_CDL_MAX = 90; // PainButton's rolling cap
const MS_DAY = 86400000;
const LOOKBACK_DAYS = 42; // movementExclusion INJURY_LOOKBACK_DAYS
const SEVERE = 3;
export const PAIN_CLEARED_TYPE = 'pain-cleared';

/** @returns {any[]} */
function entries() {
  const raw = /** @type {any} */ (DB.get(PAIN_CDL_KEY));
  return Array.isArray(raw) ? raw : [];
}

/**
 * dp_pain_cleared_lifts_v1 — the pain log without the reports he cleared since ("Nu ma mai
 * doare" on the same region). A report made after the clearing counts again. Flag off →
 * the list as it is.
 * @template T
 * @param {T} list raw pain-cdl value
 * @returns {T}
 */
export function openPainEntries(list) {
  if (!Array.isArray(list) || !isEnabled('dp_pain_cleared_lifts_v1')) return list;
  const cleared = list.filter((e) => e && e.type === PAIN_CLEARED_TYPE);
  if (!cleared.length) return list;
  return /** @type {any} */ (list.filter((e) => !e || e.type !== 'pain'
    || !cleared.some((c) => c.region === e.region && Number(c.ts) >= Number(e.ts))));
}

/**
 * Record that the pain in `region` is gone (newest-first, same cap as PainButton).
 * @param {string|undefined} region @param {number} [nowMs]
 */
export function recordPainCleared(region, nowMs = Date.now()) {
  if (typeof region !== 'string' || !region) return;
  try {
    DB.set(PAIN_CDL_KEY, [{ type: PAIN_CLEARED_TYPE, region, ts: nowMs }, ...entries()].slice(0, PAIN_CDL_MAX));
  } catch { /* soft-fail like persistPainCdl */ }
}

/**
 * Record a pain report — the same entry PainButton's persistPainCdl writes. The onboarding
 * injury step (§D189 #1) uses it so a declared injury reaches every pain-cdl reader
 * (exclusions, recovery, injury gates) from the first session.
 * @param {string|undefined} region @param {1|2|3} intensity @param {number} [nowMs]
 */
export function recordPainReport(region, intensity, nowMs = Date.now()) {
  if (typeof region !== 'string' || !region) return;
  try {
    DB.set(PAIN_CDL_KEY, [{ type: 'pain', region, intensity, ts: nowMs }, ...entries()].slice(0, PAIN_CDL_MAX));
  } catch { /* soft-fail like persistPainCdl */ }
}

/**
 * Does a current pain report justify the injured day cap? A severe report (intensity 3)
 * within the lookback, on a region that maps to a muscle group, not cleared since.
 * @param {number} now epoch ms (the planner's injected clock)
 * @returns {boolean}
 */
export function injuredCapApplies(now) {
  const list = entries();
  /** @type {Map<string, number>} */
  const clearedAt = new Map();
  for (const e of list) {
    if (e && e.type === PAIN_CLEARED_TYPE && typeof e.region === 'string') {
      clearedAt.set(e.region, Math.max(clearedAt.get(e.region) ?? 0, Number(e.ts) || 0));
    }
  }
  return list.some((e) => {
    if (!e || e.type !== 'pain' || typeof e.region !== 'string' || Number(e.intensity) < SEVERE) return false;
    const ts = Number(e.ts);
    if (!Number.isFinite(ts)) return false;
    const daysAgo = Math.floor((now - ts) / MS_DAY);
    if (daysAgo < 0 || daysAgo > LOOKBACK_DAYS) return false;
    if ((clearedAt.get(e.region) ?? -1) >= ts) return false;
    return (PAIN_REGION_GROUP_MAP[e.region] ?? []).length > 0;
  });
}
