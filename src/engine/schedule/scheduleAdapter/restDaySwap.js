// ══ THE WEEK AFTER A REST-DAY SESSION — dp_rest_day_session_swap_v1 (founder 2026-12-23) ══
// Mon pull, Tue push, then his own pull on Wednesday, a calendar rest day: Thursday still
// planned the whole pull again, because the done-early swap only reads training days (it trades
// two days, and a rest day has no work of its own to give back). A whole session he chose on a
// rest day does the planned day it covers instead; the days left are laid out again by rest:
// Thu legs (4 days), Fri push (3 days), Sat pull (3 days).
// The template stands after a small bonus, after an extra day the engine picked (extraDay.js
// already keeps clear of the coming days), and when no other order is better.
// PURE (sessions, plan and the engine's own pick injected).

import { mainGroups, notDone, sameWork, tooSoon, WHOLE_SESSION } from './secondSessionWeek.js';

/** @typedef {import('./secondSessionWeek.js').WeekSession} WeekSession */
/** @typedef {import('./secondSessionWeek.js').PlannedDay} PlannedDay */

/** A planned day this close behind the rest-day session is the same work too soon (48 h). */
const TOO_CLOSE_DAYS = 2;
/** Whole session when he has nothing logged to compare it with. */
const WHOLE_SETS_UNKNOWN = 12;
/** Costs on the scale of tooSoon (a day after 10, two days after 3): a group left without any
 *  day this week, and a planned day dropped. */
const UNTRAINED_GROUP = 20;
const DROPPED_DAY = 8;
/** A small gain is not worth another order. */
const MOVED_DAY = 1;

/** As many sets as he usually does: a bonus is 60% (extraDay.js).
 *  @param {WeekSession} s @param {WeekSession[]} sessions */
function isWhole(s, sessions) {
  const others = sessions.filter((o) => o.ts < s.ts && o.cluster);
  const same = others.filter((o) => sameWork(o.cluster, s.cluster));
  const totals = (same.length ? same : others).map((o) => o.total).sort((a, b) => a - b);
  return s.total >= (totals.length ? WHOLE_SESSION * totals[totals.length >> 1] : WHOLE_SETS_UNKNOWN);
}

/** The planned cluster a session did, its extra groups counted against: a beginner's upper day has no
 *  arm lifts, and back + chest + shoulders is upper, not push.
 *  @param {WeekSession} s @param {string[]} clusters @returns {WeekSession} */
function named(s, clusters) {
  if (!s.cluster) return s;
  let cluster = s.cluster;
  let best = -Infinity;
  for (const c of clusters) {
    const want = mainGroups(c);
    const hit = want.filter((g) => s.groups.includes(g)).length;
    const score = 2 * hit - want.length - (s.groups.length - hit) + (hit === want.length ? 0.5 : 0);
    if (hit >= 2 && score > best) { best = score; cluster = c; }
  }
  // The rear delts of a whole pull day do not make it a shoulder day.
  const want = mainGroups(cluster);
  return { ...s, cluster, groups: want.every((g) => s.groups.includes(g)) ? want : s.groups };
}

/** All the main groups of the cluster worked, or all but one. @param {WeekSession} s @param {string} cluster */
function covers(s, cluster) {
  const want = mainGroups(cluster);
  const hit = want.filter((g) => s.groups.includes(g)).length;
  return hit >= 2 && hit >= want.length - 1;
}

/**
 * The planned days from `from` on, laid out again around a rest-day session; null = the plan stands.
 * @param {object} a
 * @param {PlannedDay[]} a.plan the week's planned days, Monday first
 * @param {WeekSession[]} a.sessions
 * @param {number} a.from first weekday still to be trained; earlier planned days without a session were skipped
 * @param {(day: number) => string|null} a.enginePick the cluster the engine offers on that rest day
 * @returns {Record<number, {cluster: string, fromDay: number}> | null} fromDay: the day it is planned as (week make-up)
 */
export function relayAfterRestDay({ plan, sessions, from, enginePick }) {
  const clusters = plan.map((p) => p.cluster).filter((c, i, all) => all.findIndex((o) => sameWork(o, c)) === i);
  const past = sessions.filter((s) => s.day < from).map((s) => named(s, clusters));
  const onRest = past.filter((s) => s.day >= 0 && s.cluster && !plan.some((p) => p.day === s.day));
  if (!onRest.length) return null;
  const his = onRest.filter((s) => isWhole(s, past) && !sameWork(enginePick(s.day), s.cluster));
  if (!his.some((s) => plan.some((p) => p.day > s.day && p.day - s.day <= TOO_CLOSE_DAYS && covers(s, p.cluster)))) return null;

  const ahead = plan.filter((p) => p.day >= from);
  // A bonus is no planned day, but its muscles still count as worked.
  const left = notDone(plan, past.map((s) => (onRest.includes(s) && !his.includes(s) ? { ...s, cluster: null } : s)));
  const trained = new Set(past.filter((s) => s.day >= 0).flatMap((s) => s.groups));
  const untrained = [...new Set(plan.flatMap((p) => mainGroups(p.cluster)))].filter((g) => !trained.has(g));
  /** @type {Record<string, number>} */
  const last = {};
  for (const s of past) for (const g of s.groups) last[g] = s.day;

  /** @type {string[]|null} */
  let best = null;
  let bestCost = Infinity;
  /** @param {string[]} picks @param {Record<string, number>} seen @param {number} cost @param {boolean} moved the day before is not its own */
  const lay = (picks, seen, cost, moved) => {
    if (picks.length === ahead.length) {
      const over = [...left];
      for (const c of picks) {
        const i = over.findIndex((p) => sameWork(p.cluster, c));
        if (i >= 0) over.splice(i, 1);
      }
      const total = cost + DROPPED_DAY * over.length
        + UNTRAINED_GROUP * untrained.filter((g) => !picks.some((c) => mainGroups(c).includes(g))).length;
      if (total < bestCost - 1e-9) { best = picks; bestCost = total; }
      return;
    }
    const { day, cluster: own } = ahead[picks.length];
    for (const c of clusters) {
      const groups = mainGroups(c);
      const gaps = groups.map((g) => (seen[g] === undefined ? Infinity : day - seen[g]));
      const swapped = !sameWork(c, own);
      // A swap never puts a group on two days in a row.
      if ((swapped || moved) && gaps.some((gap) => gap <= 1)) continue;
      // Equal rest: the group waiting longest.
      const move = swapped ? MOVED_DAY - 0.001 * Math.min(14, ...gaps) : 0;
      lay([...picks, swapped ? c : own], { ...seen, ...Object.fromEntries(groups.map((g) => [g, day])) },
        cost + move + gaps.reduce((sum, gap) => sum + tooSoon(gap), 0) / groups.length, swapped);
    }
  };
  lay([], last, 0, false);
  if (!best) return null;

  /** @type {Record<number, {cluster: string, fromDay: number}>} */
  const out = {};
  /** @type {string[]} */ (best).forEach((cluster, i) => {
    const { day, cluster: own } = ahead[i];
    const at = left.findIndex((p) => sameWork(p.cluster, cluster));
    const owed = at >= 0 ? left.splice(at, 1)[0] : null;
    // A repeat stands as the first day of that work, so nothing is owed on top of it.
    const source = owed ?? plan.find((p) => sameWork(p.cluster, cluster));
    out[day] = { cluster, fromDay: sameWork(cluster, own) || !source ? day : Math.min(source.day, day) };
  });
  return out;
}
