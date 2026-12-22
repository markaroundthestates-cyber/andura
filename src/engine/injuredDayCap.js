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
import { resolveExerciseName } from './exerciseLibrary.js';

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

/** Same lift, whatever historical name each side was written under. @param {string} a @param {string} b */
const _sameLift = (a, b) => a === b || (resolveExerciseName(a) ?? a) === (resolveExerciseName(b) ?? b);

/**
 * Was this report cleared? A clearing closes the earlier reports of its region.
 * dp_pain_clear_full_v1: a report told on an exercise (`ex`) is closed by the clearing of
 * THAT exercise, in any region, and by no other exercise's; an injury declared at
 * onboarding is not closed by an exercise that stopped hurting.
 * @param {any} e pain report @param {any[]} cleared the log's pain-cleared entries
 */
function _isCleared(e, cleared) {
  if (cleared.some((c) => c.all === true && Number(c.ts) >= Number(e.ts))) return true;
  const full = isEnabled('dp_pain_clear_full_v1');
  if (full && e.source === 'onboarding') return false;
  return cleared.some((c) => Number(c.ts) >= Number(e.ts)
    && (full && c.ex && e.ex ? _sameLift(c.ex, e.ex) : c.region === e.region));
}

/**
 * dp_pain_clear_full_v1 — the lifts he said no longer hurt, as (lift, ts) → "cleared at or
 * after ts". The pain log is a union across phones, so a clearing always arrives: a pin or a
 * skip count older than it is dead even when another phone's old copy brings it back.
 * @returns {((ex: string, ts: unknown) => boolean)|null} null when nothing was cleared
 */
export function clearedLifts() {
  if (!isEnabled('dp_pain_clear_full_v1')) return null;
  const cleared = entries().filter((e) => e && e.type === PAIN_CLEARED_TYPE && typeof e.ex === 'string');
  if (!cleared.length) return null;
  return (ex, ts) => cleared.some((c) => Number(c.ts) >= (Number(ts) || 0) && _sameLift(c.ex, ex));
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
  return /** @type {any} */ (list.filter((e) => !e || e.type !== 'pain' || !_isCleared(e, cleared)));
}

/**
 * Record that the pain in `region` is gone (newest-first, same cap as PainButton).
 * @param {string|undefined} region @param {number} [nowMs] @param {string} [ex] the exercise it was cleared on
 */
export function recordPainCleared(region, nowMs = Date.now(), ex = undefined) {
  const lift = ex && isEnabled('dp_pain_clear_full_v1') ? { ex } : null;
  if ((typeof region !== 'string' || !region) && !lift) return;
  try {
    DB.set(PAIN_CDL_KEY, [{ type: PAIN_CLEARED_TYPE, ...(region ? { region } : {}), ts: nowMs, ...lift }, ...entries()].slice(0, PAIN_CDL_MAX));
  } catch { /* soft-fail like persistPainCdl */ }
}

/**
 * Every pain told so far is gone: the user redid the onboarding, said nothing hurts and chose
 * to delete the old pain. One marker closes them all, on his other phones too.
 * @param {number} [nowMs]
 */
export function recordAllPainCleared(nowMs = Date.now()) {
  DB.set(PAIN_CDL_KEY, [{ type: PAIN_CLEARED_TYPE, all: true, ts: nowMs }, ...entries()].slice(0, PAIN_CDL_MAX));
}

/** When all pain was last deleted (recordAllPainCleared), 0 = never. @returns {number} */
export function allPainClearedAt() {
  return entries().reduce((max, e) => (e?.type === PAIN_CLEARED_TYPE && e.all === true ? Math.max(max, Number(e.ts) || 0) : max), 0);
}

/**
 * The pain reports that still shape the plan: the open ones of the last 42 days, and a lower
 * back told at onboarding at any age (it also turned on the lasting "Spate / lombar" refusal).
 * @param {number} [now]
 * @returns {Array<{region: string, source?: string}>}
 */
export function storedPainReports(now = Date.now()) {
  return openPainEntries(entries()).filter((e) => e?.type === 'pain' && typeof e.region === 'string'
    && (now - Number(e.ts) <= LOOKBACK_DAYS * MS_DAY || (e.source === 'onboarding' && e.region === 'lombar')));
}

/**
 * Record a pain report — the same entry PainButton's persistPainCdl writes. The onboarding
 * injury step (§D189 #1) uses it so a declared injury reaches every pain-cdl reader
 * (exclusions, recovery, injury gates) from the first session; its `source` keeps it out of
 * an exercise's "Nu ma mai doare" (dp_pain_clear_full_v1).
 * @param {string|undefined} region @param {1|2|3} intensity @param {number} [nowMs] @param {'onboarding'} [source]
 */
export function recordPainReport(region, intensity, nowMs = Date.now(), source = undefined) {
  if (typeof region !== 'string' || !region) return;
  try {
    DB.set(PAIN_CDL_KEY, [{ type: 'pain', region, intensity, ts: nowMs, ...(source ? { source } : {}) }, ...entries()].slice(0, PAIN_CDL_MAX));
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
  const cleared = list.filter((e) => e && e.type === PAIN_CLEARED_TYPE);
  return list.some((e) => {
    if (!e || e.type !== 'pain' || typeof e.region !== 'string' || Number(e.intensity) < SEVERE) return false;
    const ts = Number(e.ts);
    if (!Number.isFinite(ts)) return false;
    const daysAgo = Math.floor((now - ts) / MS_DAY);
    if (daysAgo < 0 || daysAgo > LOOKBACK_DAYS) return false;
    if (_isCleared(e, cleared)) return false;
    return (PAIN_REGION_GROUP_MAP[e.region] ?? []).length > 0;
  });
}
