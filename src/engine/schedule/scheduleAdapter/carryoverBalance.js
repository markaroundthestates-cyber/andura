// ══ CROSS-WEEK CARRYOVER BALANCE (2026-06-15, dp_carryover_balance_v1) ════════
// The weekly split is a STATIC deterministic template (frequencyToSplit /
// clusterForDay). A focus that de-emphasizes a region collapses it to ONE day,
// and FOCUS_LOWER_DEEMPH_SPLITS[4] = ['push','pull','upper','lower'] places that
// single lower day LAST. If the user skips the end of the week they skip that
// region entirely — and NOTHING reacts: the template is identical next week (no
// cross-week carryover), and intraWeekMakeup.js only makes up VOLUME within the
// SAME week (it cannot recover a region whose only/last day WAS the skipped one).
//
// THE FIX (PLACEMENT ONLY — NOT volume cramming): if a muscle REGION/cluster was
// SCHEDULED last microcycle but received ZERO real working sets, THIS week move
// that cluster to the EARLIEST spacing-safe slot (never the last) so the user
// trains it while fresh. We do NOT pile last week's missed sets onto this week —
// that is junk / injury risk (RP principle); the existing intra-week +30% volume
// makeup stays untouched and within-week.
//
// Pure + deterministic: every input (recoveryLogs, activeWeek, focusPreset,
// nowMs, weekStartMs) is threaded in. NO Date.now() / new Date() / Math.random().
// Cold-start (empty logs / no in-window rows / malformed) → owed [] → the split
// is returned unchanged → byte-identical to today. Flag-gated at the call site
// (dp_carryover_balance_v1); the OFF arm never builds owed → empty → byte-identical.

import { clusterForDay } from './frequencySplit.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';
import { CLUSTER_BIG6_TO_BIG11_WEIGHT } from '../../periodization/constants.js';
import { isEnabled } from '../../../util/featureFlags.js';

/**
 * Derive the current 7-day microcycle START (ms) deterministically from `nowMs`
 * when no finite weekStartMs is supplied. Floors `nowMs` to the start of its
 * 7-day block measured from the Unix epoch — a pure, clock-free derivation (the
 * SAME determinism contract weekStartISO honors: a function of the planned clock
 * only, never Date.now()). Returns null when nowMs is not finite.
 *
 * The derived start is the LOCAL MONDAY 00:00 of nowMs's week — the SAME
 * Monday-anchored microcycle boundary getWeekStartIso + mapDateToIndex use (both
 * read local weekday from the planned date), so a CURRENT-week session (e.g. a
 * Monday log queried on the same week's Friday) is NOT mistaken for prior-week
 * work. Built from `new Date(nowMs)` (the planned clock as an ARGUMENT — NOT the
 * argless new Date() / Date.now()) so it is deterministic given nowMs and agrees
 * with the rest of the engine's local-weekday math.
 *
 * @param {number|undefined} weekStartMs - explicit microcycle start (ms), if known
 * @param {number|undefined} nowMs - the injected planning clock (ms)
 * @returns {number|null} the microcycle start in ms (local Monday 00:00), or null
 */
function resolveWeekStartMs(weekStartMs, nowMs) {
  if (typeof weekStartMs === 'number' && Number.isFinite(weekStartMs)) return weekStartMs;
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return null;
  const d = new Date(nowMs); // ARGUMENT form — deterministic, NOT Date.now()
  const jsDow = d.getDay(); // Sunday=0 ... Saturday=6 (local)
  const dowMon = jsDow === 0 ? 6 : jsDow - 1; // Monday=0 (matches mapDateToIndex)
  const monday = new Date(d);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - dowMon);
  return monday.getTime();
}

/**
 * The RO Big-11 groups a cluster actually TRAINS — the keys of its weight map with
 * weight > 0 (CLUSTER_BIG6_TO_BIG11_WEIGHT). A logged exercise whose primary RO
 * group is in this set counts as a real set FOR that cluster.
 *
 * @param {string} cluster - cluster id
 * @returns {Set<string>} RO group keys the cluster trains (weight > 0)
 */
function clusterTrainedGroups(cluster) {
  const weights = CLUSTER_BIG6_TO_BIG11_WEIGHT[cluster];
  const out = new Set();
  if (!weights) return out;
  for (const roGroup of Object.keys(weights)) {
    const w = weights[roGroup];
    if (typeof w === 'number' && w > 0) out.add(roGroup);
  }
  return out;
}

/**
 * Detect the clusters that were SCHEDULED last microcycle but received ZERO real
 * working sets — the regions the user skipped. PLACEMENT signal only (the caller
 * front-loads them this week; it never crams last week's missed volume forward).
 *
 * Prior window = the 7 days immediately BEFORE the current microcycle start:
 * [weekStartMs - 7d, weekStartMs). weekStartMs is derived from nowMs when not
 * supplied (resolveWeekStartMs — deterministic from the injected clock).
 *
 * Last week's SCHEDULED clusters = the distinct clusters clusterForDay derives
 * over the active days (assume the SAME activeWeek last week — the template is
 * static). A cluster "received" a real set when an in-window logged exercise's
 * primary RO group is one the cluster trains (clusterTrainedGroups). Owed =
 * scheduled clusters with ZERO real sets in the window.
 *
 * COLD-START (empty logs / no in-window rows / malformed) → [] (→ byte-identical).
 *
 * @param {Object} input
 * @param {Array<{ex?: string, ts?: number}>} input.recoveryLogs - flattened recovery rows
 * @param {ReadonlyArray<boolean>} input.activeWeek - length-7 active flags (Monday=0)
 * @param {string} [input.focusPreset='balanced'] - focus preset id (split reshape)
 * @param {boolean} [input.splitRebalance=false] - W-Split flag (dp_split_rebalance_v1)
 * @param {number} [input.nowMs] - the injected planning clock (ms) — NEVER Date.now()
 * @param {number} [input.weekStartMs] - explicit current microcycle start (ms), if known
 * @returns {string[]} owed cluster ids (distinct, in scheduled-day order; possibly empty)
 */
export function detectOwedClusters({
  recoveryLogs,
  activeWeek,
  focusPreset = 'balanced',
  splitRebalance = false,
  nowMs,
  weekStartMs,
} = {}) {
  if (!Array.isArray(activeWeek) || !Array.isArray(recoveryLogs)) return [];
  const start = resolveWeekStartMs(weekStartMs, nowMs);
  if (start === null) return []; // no derivable window → cold-start no-op
  // DST-safe prior-microcycle start: stepping back a FIXED 7*86400000ms drifts by
  // an hour across a DST transition, mis-attributing a skipped cluster (exact
  // sibling of the cycle-3 MRV fix). Step back by calendar days instead (same
  // setDate idiom resolveWeekStartMs uses) so the window edge lands on the true
  // local day boundary regardless of a spring-forward/fall-back in between.
  const ws = new Date(start);
  ws.setDate(ws.getDate() - 7);
  ws.setHours(0, 0, 0, 0);
  const windowStart = ws.getTime();
  const windowEnd = start; // [windowStart, windowEnd)

  // Last week's SCHEDULED clusters (distinct, in day order) — the static template.
  const scheduledClusters = [];
  const seenCluster = new Set();
  for (let day = 0; day < 7; day++) {
    if (!activeWeek[day]) continue;
    const cluster = clusterForDay(activeWeek, day, focusPreset, splitRebalance);
    if (!seenCluster.has(cluster)) {
      seenCluster.add(cluster);
      scheduledClusters.push(cluster);
    }
  }
  if (scheduledClusters.length === 0) return [];

  // RO groups that actually received >=1 real set in the prior window.
  const trainedGroups = new Set();
  for (const row of recoveryLogs) {
    if (!row) continue;
    const ts = typeof row.ts === 'number' ? row.ts : NaN;
    if (!Number.isFinite(ts) || ts < windowStart || ts >= windowEnd) continue;
    const ex = typeof row.ex === 'string' ? row.ex : '';
    if (!ex) continue;
    const roGroup = getExerciseMetadata(ex).muscle_target_primary;
    if (typeof roGroup === 'string' && roGroup && roGroup !== 'unknown') {
      trainedGroups.add(roGroup);
    }
  }
  if (trainedGroups.size === 0) return []; // no in-window real sets → cold-start no-op

  // Owed = a scheduled cluster none of whose trained groups received a real set.
  const owed = [];
  for (const cluster of scheduledClusters) {
    const groups = clusterTrainedGroups(cluster);
    let received = false;
    for (const g of groups) {
      if (trainedGroups.has(g)) { received = true; break; }
    }
    if (!received) owed.push(cluster);
  }
  return owed;
}

// dp_week_tail_spacing_v1 (founder 2026-11-21) — the clusters last week's final days REALLY
// trained, for the week layout (frequencySplit.spacedForLayout). Each day of the 7 before
// this Monday reads as the cluster whose groups it covers best, net of the groups that
// cluster expects but the day skipped: a pull day with the rear-delt isolation (spate +
// biceps + umeri) is pull (2 - 0) over upper (3 - 2). PURE (the planning clock is injected).
const TAIL_CLUSTERS = Object.freeze(['push', 'pull', 'lower', 'upper', 'full']);
// A week already under way when the tail shipped keeps the order it was planned with: its
// own days were laid out without it (his 11-16 week, re-laid mid-week, turned Sunday's
// pull into a second push 48 h after Friday's). The tail counts from the week of 11-23.
const TAIL_FROM_MS = new Date(2026, 10, 23).getTime();

/**
 * @param {Object} input
 * @param {Array<{ex?: string, ts?: number}>} input.recoveryLogs
 * @param {number} input.nowMs - the injected planning clock
 * @returns {Array<{cluster: string, daysBefore: number}>} newest first (Sunday = 1)
 */
export function detectWeekTail({ recoveryLogs, nowMs } = {}) {
  if (!Array.isArray(recoveryLogs)) return [];
  const start = resolveWeekStartMs(undefined, nowMs);
  if (start === null || start < TAIL_FROM_MS) return [];
  const ws = new Date(start);
  ws.setDate(ws.getDate() - 7);
  ws.setHours(0, 0, 0, 0);
  /** @type {Map<number, Set<string>>} days before Monday → RO groups trained */
  const byDay = new Map();
  for (const row of recoveryLogs) {
    const ts = row && typeof row.ts === 'number' ? row.ts : NaN;
    if (!Number.isFinite(ts) || ts < ws.getTime() || ts >= start) continue;
    const g = typeof row.ex === 'string' ? getExerciseMetadata(row.ex).muscle_target_primary : null;
    if (typeof g !== 'string' || !g || g === 'unknown') continue;
    const day = new Date(ts);
    day.setHours(0, 0, 0, 0);
    const before = Math.round((start - day.getTime()) / 86_400_000);
    if (!byDay.has(before)) byDay.set(before, new Set());
    /** @type {Set<string>} */ (byDay.get(before)).add(g);
  }
  const tail = [];
  for (const [daysBefore, groups] of byDay) {
    let best = null;
    let bestScore = -Infinity;
    for (const c of TAIL_CLUSTERS) {
      const want = clusterTrainedGroups(c);
      const hit = [...want].filter((g) => groups.has(g)).length;
      const score = hit - (want.size - hit);
      if (hit > 0 && score > bestScore) { best = c; bestScore = score; }
    }
    if (best) tail.push({ cluster: best, daysBefore });
  }
  return tail.sort((a, b) => a.daysBefore - b.daysBefore);
}

/**
 * WITHIN-WEEK done-early swap (dp_week_done_early_swap_v1, founder 2026-10-09): he
 * trained legs on Friday (scheduled UPPER) off-app, and the fixed weekday template
 * still planned LOWER for Saturday ("nu vreau sa ma trezesc ca imi recomanda maine
 * iar picioare"). When a PAST scheduled day of THIS microcycle actually trained
 * today's cluster (its logged primary groups overlap today's cluster most) while that
 * day's own cluster was trained nowhere this week, the two days trade places: today
 * becomes the skipped cluster, planned AS that day (the caller uses `fromDay` for the
 * week make-up, so the swapped session is not also counted as owed). A rest-day
 * session or a cluster whose own work happened elsewhere → null (template stands).
 * PURE (the planning clock is injected).
 *
 * @param {Object} input
 * @param {Array<{ex?: string, ts?: number}>} input.recoveryLogs
 * @param {ReadonlyArray<boolean>} input.activeWeek - length-7 (Monday=0)
 * @param {number} input.todayIdx - today's weekday index (Monday=0)
 * @param {string} [input.focusPreset='balanced']
 * @param {boolean} [input.splitRebalance=false]
 * @param {string[]} [input.owedClusters=[]]
 * @param {ReadonlyArray<{cluster: string, daysBefore: number}>|null} [input.weekTail=null]
 * @param {number} input.nowMs - the injected planning clock
 * @returns {{cluster: string, fromDay: number}|null}
 */
export function detectDoneEarlySwap({
  recoveryLogs, activeWeek, todayIdx, focusPreset = 'balanced', splitRebalance = false,
  owedClusters = [], weekTail = null, nowMs,
} = {}) {
  if (!Array.isArray(activeWeek) || !Array.isArray(recoveryLogs) || !activeWeek[todayIdx]) return null;
  const start = resolveWeekStartMs(undefined, nowMs);
  if (start === null) return null;
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  /** @param {number} day */
  const clusterOf = (day) => clusterForDay(activeWeek, day, focusPreset, splitRebalance, owedClusters, weekTail);
  const today = clusterOf(todayIdx);
  const weekClusters = [];
  for (let d = 0; d < 7; d++) if (activeWeek[d] && !weekClusters.includes(clusterOf(d))) weekClusters.push(clusterOf(d));

  /** @type {Map<number, Set<string>>} weekday → RO groups trained that day */
  const byDay = new Map();
  for (const row of recoveryLogs) {
    const ts = row && typeof row.ts === 'number' ? row.ts : NaN;
    if (!Number.isFinite(ts) || ts < start || ts >= todayStart.getTime()) continue;
    const g = typeof row.ex === 'string' ? getExerciseMetadata(row.ex).muscle_target_primary : null;
    if (typeof g !== 'string' || !g || g === 'unknown') continue;
    const dow = (new Date(ts).getDay() + 6) % 7;
    if (!byDay.has(dow)) byDay.set(dow, new Set());
    /** @type {Set<string>} */ (byDay.get(dow)).add(g);
  }
  /** @type {Map<number, string>} weekday → the cluster that day actually trained */
  const actual = new Map();
  /** @type {Set<number>} days that did their own cluster, whatever else they did */
  const didOwn = new Set();
  for (const [day, groups] of byDay) {
    const own = activeWeek[day] ? clusterOf(day) : null;
    // dp_rear_delt_pull_day_v1 — a day that trained EVERY group of its own cluster did
    // its own cluster, even with an extra group on top: a pull day carrying the rear-delt
    // isolation (spate + biceps + umeri) read as 'upper' (3 of 5 > 2 of 2) and swapped
    // Thursday's upper day for a second pull day.
    if (own && isEnabled('dp_rear_delt_pull_day_v1')
      && [...clusterTrainedGroups(own)].every((g) => groups.has(g))) {
      actual.set(day, own);
      continue;
    }
    // dp_second_session_v1 — a day that did its own cluster (all its main groups, or all but
    // one) and an upper session in the evening read as 'upper': Thursday's upper day became
    // legs, the day before Friday's legs.
    const main = own ? clusterMainGroups(own) : [];
    const ownHits = main.filter((g) => groups.has(g)).length;
    if (own && ownHits >= 2 && ownHits >= main.length - 1 && isEnabled('dp_second_session_v1')) didOwn.add(day);
    let best = own;
    let bestN = own ? [...clusterTrainedGroups(own)].filter((g) => groups.has(g)).length : -1;
    for (const c of weekClusters) {
      const n = [...clusterTrainedGroups(c)].filter((g) => groups.has(g)).length;
      if (n > bestN) { best = c; bestN = n; }
    }
    if (best && bestN > 0) actual.set(day, best);
  }
  const done = new Set(actual.values());
  for (const [day, did] of actual) {
    if (did !== today || !activeWeek[day] || didOwn.has(day)) continue;
    const skipped = clusterOf(day);
    if (skipped === today || done.has(skipped)) continue;
    return { cluster: skipped, fromDay: day };
  }
  return isEnabled('dp_week_redundant_day_swap_v1')
    ? redundantDaySwap({ recoveryLogs, activeWeek, todayIdx, clusterOf, byDay, nowMs, todayMs: todayStart.getTime() })
    : null;
}

// A cluster's MAIN groups (weight >= 0.1): the 0.05 core share of a leg day is not what
// makes it a leg day, so an ab set on a push day does not count as "legs trained".
/** @param {string} cluster */
function clusterMainGroups(cluster) {
  const weights = CLUSTER_BIG6_TO_BIG11_WEIGHT[cluster] || {};
  return Object.keys(weights).filter((g) => typeof weights[g] === 'number' && weights[g] >= 0.1);
}

const REDUNDANT_SWAP_RECOVERY_MS = 72 * 3_600_000;

/**
 * dp_week_redundant_day_swap_v1 (founder 2026-12-19: "saptamana asta nu apare deloc sa fac
 * picioare") — the one-to-one swap above needs a past day that did EXACTLY today's cluster.
 * His week was pull/push/pull/push (v-taper days) and the balanced template (upper/lower/
 * push/pull/legs) put push on Saturday, the day after Friday's push, with legs untrained
 * for 8 days: his push and pull days read as 'upper', so no day "did push". Read by group
 * instead: when every main group of today's cluster already got as many days this week as
 * the template gives it through today, and a cluster scheduled on an EARLIER day of the
 * week got no main-group work at all and is recovered (>= 72 h), today takes that cluster,
 * planned as its earliest scheduled day. Otherwise null (template stands).
 *
 * @param {{recoveryLogs: Array<{ex?: string, ts?: number}>, activeWeek: ReadonlyArray<boolean>,
 *   todayIdx: number, clusterOf: (day: number) => string, byDay: Map<number, Set<string>>,
 *   nowMs: number, todayMs: number}} input
 * @returns {{cluster: string, fromDay: number}|null}
 */
function redundantDaySwap({ recoveryLogs, activeWeek, todayIdx, clusterOf, byDay, nowMs, todayMs }) {
  /** @type {Record<string, number>} group → days this week it was trained (before today) */
  const hits = {};
  for (const groups of byDay.values()) for (const g of groups) hits[g] = (hits[g] || 0) + 1;
  /** @type {Record<string, number>} group → template days through today that train it */
  const planned = {};
  for (let d = 0; d <= todayIdx; d++) {
    if (!activeWeek[d]) continue;
    for (const g of clusterMainGroups(clusterOf(d))) planned[g] = (planned[g] || 0) + 1;
  }
  const todayGroups = clusterMainGroups(clusterOf(todayIdx));
  if (todayGroups.length === 0 || todayGroups.some((g) => (hits[g] || 0) < (planned[g] || 0))) return null;
  /** @type {Record<string, number>} group → last time it was trained (before today) */
  const lastTs = {};
  for (const row of recoveryLogs) {
    const ts = row && typeof row.ts === 'number' ? row.ts : NaN;
    if (!Number.isFinite(ts) || ts >= todayMs) continue;
    const g = typeof row.ex === 'string' ? getExerciseMetadata(row.ex).muscle_target_primary : null;
    if (typeof g === 'string' && g && (lastTs[g] === undefined || ts > lastTs[g])) lastTs[g] = ts;
  }
  for (let d = 0; d < todayIdx; d++) {
    if (!activeWeek[d]) continue;
    const c = clusterOf(d);
    const groups = clusterMainGroups(c);
    if (c === clusterOf(todayIdx) || groups.length === 0) continue;
    if (groups.some((g) => (hits[g] || 0) > 0)) continue;
    if (groups.some((g) => lastTs[g] !== undefined && nowMs - lastTs[g] < REDUNDANT_SWAP_RECOVERY_MS)) continue;
    return { cluster: c, fromDay: d };
  }
  return null;
}
