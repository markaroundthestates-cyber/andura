// ══ THE WEEK AROUND A SECOND SESSION — dp_second_session_full_v1 (founder 2026-12-22) ══
// Every second session of a day got 60% of the sets, also when the week had missed that work
// and no day was left for it. Two questions answered here, from what he logged this week
// against the week's plan:
//   owedTonight - which missed cluster needs a FULL second session tonight (none = a bonus);
//   relayWeek   - after a day with two sessions, how the days left are ordered so the muscles
//                 of the second one are not planned again too soon.
// PURE (sessions, plan and recovery state injected).

import { CLUSTER_BIG6_TO_BIG11_WEIGHT } from '../../periodization/constants.js';
import { flattenSessionsToRecoveryLogs } from './recoveryLogs.js';

/** @typedef {{day: number, ts: number, groups: string[], total: number, cluster: string|null}} WeekSession day: Monday = 0, last week is negative */
/** @typedef {{day: number, cluster: string}} PlannedDay */

/** Below this share of a cluster a group is a side dish (the core on a leg day). */
const MAIN_WEIGHT = 0.1;
const WORKED_SETS = 2;
/** The day's second session counts as a whole one from this share of the first one's sets
 *  (a bonus is 60%, extraDay.js). */
export const WHOLE_SESSION = 0.75;
/** Sets logged after midnight, up to this hour, belong to the evening before (secondSession.js). */
const DAY_STARTS_AT = 4;
const DAY_MS = 86_400_000;

/** @param {string|null} cluster @returns {string[]} */
export const mainGroups = (cluster) => Object.entries(CLUSTER_BIG6_TO_BIG11_WEIGHT[cluster ?? ''] ?? {})
  .filter(([, w]) => w >= MAIN_WEIGHT).map(([g]) => g);
/** 'legs' and 'lower' are the same work. @param {string|null} a @param {string|null} b */
export const sameWork = (a, b) => mainGroups(a).join() === mainGroups(b).join();

/**
 * The sessions of the last 14 days up to `date`, oldest first, each with the planned cluster it did.
 * @param {ReadonlyArray<any>} recentSessions @param {Date} date @param {number} dayIdx @param {PlannedDay[]} plan
 * @param {(name: string) => string|undefined} groupOf
 * @returns {WeekSession[]}
 */
export function weekSessions(recentSessions, date, dayIdx, plan, groupOf) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - dayIdx).getTime();
  const clusters = [...new Set(plan.map((p) => p.cluster))];
  /** @type {WeekSession[]} */
  const out = [];
  for (const s of Array.isArray(recentSessions) ? recentSessions : []) {
    if (typeof s?.ts === 'number' && s.ts < monday - 15 * DAY_MS) continue;
    const rows = flattenSessionsToRecoveryLogs([s]).filter((r) => r.ts > 0 && r.ts <= date.getTime());
    if (!rows.length) continue;
    const ts = Math.max(...rows.map((r) => r.ts));
    const start = new Date(Math.min(...rows.map((r) => r.ts)));
    start.setHours(start.getHours() - DAY_STARTS_AT);
    const day = Math.round((new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime() - monday) / DAY_MS);
    if (day < dayIdx - 14) continue;
    /** @type {Record<string, number>} */
    const sets = {};
    for (const r of rows) { const g = groupOf(r.ex); if (g) sets[g] = (sets[g] ?? 0) + 1; }
    const groups = Object.keys(sets).filter((g) => sets[g] >= WORKED_SETS);
    let cluster = null;
    let best = 0;
    for (const c of clusters) {
      const want = mainGroups(c);
      const hit = want.filter((g) => groups.includes(g)).length;
      if (hit >= 2 && 2 * hit - want.length > best) { best = 2 * hit - want.length; cluster = c; }
    }
    out.push({ day, ts, groups, total: rows.length, cluster });
  }
  out.sort((a, b) => a.ts - b.ts);
  // A short bonus after a whole session is no planned day.
  return out.map((s, i) => {
    const first = out.findIndex((o) => o.day === s.day);
    return i > first && s.total < WHOLE_SESSION * out[first].total ? { ...s, cluster: null } : s;
  });
}

/** The planned days nobody did yet; a session takes its own day, then a missed one, then one ahead.
 *  @param {PlannedDay[]} plan @param {WeekSession[]} sessions */
export function notDone(plan, sessions) {
  const left = [...plan];
  for (const s of sessions) {
    if (!s.cluster || s.day < 0) continue;
    const same = left.filter((p) => sameWork(p.cluster, s.cluster));
    const hit = same.find((p) => p.day === s.day) ?? same[0];
    if (hit) left.splice(left.indexOf(hit), 1);
  }
  return left;
}

/** Missed days up to `today` with the groups each still owes: trained on fewer days than planned.
 *  A day before his first logged session was not missed.
 *  @param {PlannedDay[]} plan @param {WeekSession[]} sessions @param {number} today */
function missedDays(plan, sessions, today) {
  if (!sessions.length) return [];
  const since = sessions[0].day;
  /** @param {string} g */
  const owes = (g) => new Set(sessions.filter((s) => s.day >= 0 && s.groups.includes(g)).map((s) => s.day)).size
    < plan.filter((p) => p.day <= today && mainGroups(p.cluster).includes(g)).length;
  return notDone(plan, sessions).filter((p) => p.day <= today && p.day >= since)
    .map((p) => ({ ...p, owed: mainGroups(p.cluster).filter(owes) }));
}

/**
 * The missed cluster only a full session tonight can still save, or null.
 * @param {object} a
 * @param {PlannedDay[]} a.plan the week's planned days, Monday first
 * @param {WeekSession[]} a.sessions
 * @param {number} a.today
 * @param {string[]} a.blocked groups worked today or due tomorrow
 * @param {Record<string, string>} a.recoveryState
 * @returns {{cluster: string, skipGroups: string[]} | null} skipGroups: its groups that stay out
 */
export function owedTonight({ plan, sessions, today, blocked, recoveryState }) {
  const left = notDone(plan, sessions);
  // A day ahead whose work is already done can take a missed cluster, unless a day next to it
  // trains the same muscles.
  const freeDays = plan.filter((p) => p.day > today && !left.includes(p)).map((p) => p.day);
  /** @param {string[]} groups */
  const fitsLater = (groups) => freeDays.some((d) => !plan.some((p) =>
    p.day > today && p.day !== d && Math.abs(p.day - d) === 1 && mainGroups(p.cluster).some((g) => groups.includes(g))));
  const options = missedDays(plan, sessions, today)
    .map((m) => ({ ...m, free: m.owed.filter((g) => !blocked.includes(g) && recoveryState[g] !== 'fatigued') }))
    .filter((m) => m.free.length >= 2 && !fitsLater(m.free))
    .sort((a, b) => b.free.length / mainGroups(b.cluster).length - a.free.length / mainGroups(a.cluster).length || a.day - b.day);
  const pick = options[0];
  return pick ? { cluster: pick.cluster, skipGroups: mainGroups(pick.cluster).filter((g) => !pick.free.includes(g)) } : null;
}

/** Cost of planning a group `gap` days after it was trained. @param {number} gap */
export const tooSoon = (gap) => (gap <= 1 ? 10 : gap === 2 ? 3 : 0);

/** @template T @param {T[]} xs @returns {Generator<T[]>} the given order first */
function* orders(xs) {
  if (xs.length < 2) { yield xs; return; }
  for (let i = 0; i < xs.length; i++) for (const rest of orders([...xs.slice(0, i), ...xs.slice(i + 1)])) yield [xs[i], ...rest];
}

/**
 * The days after the week's last day with two whole sessions, laid out again; null = the plan stands.
 * @param {object} a
 * @param {PlannedDay[]} a.plan
 * @param {WeekSession[]} a.sessions
 * @param {number} a.before only a double day before this weekday counts
 * @returns {Record<number, {cluster: string, fromDay: number}> | null}
 */
export function relayWeek({ plan, sessions, before }) {
  const past = sessions.filter((s) => s.day < before);
  let double = -1;
  /** @type {string[]} */
  let extra = [];
  for (let d = 0; d < before; d++) {
    const own = past.filter((s) => s.day === d && s.cluster);
    if (own.length >= 2 && !sameWork(own[0].cluster, own[own.length - 1].cluster)) {
      double = d;
      extra = own.slice(1).flatMap((s) => s.groups);
    }
  }
  if (double < 0) return null;
  const until = past.filter((s) => s.day <= double);
  const ahead = plan.filter((p) => p.day > double);
  const left = notDone(plan, until);
  const doneAhead = ahead.filter((p) => !left.includes(p));
  if (!doneAhead.length && !ahead.some((p) => p.day - double <= 2 && mainGroups(p.cluster).some((g) => extra.includes(g)))) return null;

  // A day whose work is done takes a missed cluster, else keeps its own.
  const missed = missedDays(plan, until, double).filter((m) => m.owed.length >= 2);
  const pool = ahead.map((p) => (left.includes(p) ? p : missed.shift() ?? p));
  /** @type {Record<string, number>} */
  const last = {};
  for (const s of until) for (const g of s.groups) last[g] = s.day;
  let best = pool;
  let bestCost = Infinity;
  for (const order of orders(pool)) {
    const seen = { ...last };
    let cost = 0;
    order.forEach((p, i) => {
      const groups = mainGroups(p.cluster);
      for (const g of groups) {
        // Per day, not per group: a cluster with more groups is not planned any sooner.
        if (seen[g] !== undefined) cost += tooSoon(ahead[i].day - seen[g]) / groups.length;
        seen[g] = ahead[i].day;
      }
    });
    if (cost < bestCost - 1e-9) { best = order; bestCost = cost; }
  }
  // He went another way on a day since: the plan and its own corrections take over.
  const strayed = past.some((s) => {
    const i = ahead.findIndex((p) => p.day === s.day);
    return s.day > double && s.cluster && (i < 0 || !sameWork(s.cluster, best[i].cluster));
  });
  return strayed ? null : Object.fromEntries(ahead.map((p, i) => [p.day, { cluster: best[i].cluster, fromDay: best[i].day }]));
}
