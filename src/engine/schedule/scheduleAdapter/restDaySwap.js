// ══ THE WEEK AFTER A REST-DAY SESSION — dp_rest_day_session_swap_v1 (founder 2026-12-23) ══
// Mon pull, Tue push, then his own pull on Wednesday, a calendar rest day: Thursday still
// planned the whole pull again, because the done-early swap only reads training days (it trades
// two days, and a rest day has no work of its own to give back). A whole session he chose on a
// rest day does the planned day it covers instead; the days left are laid out again by rest:
// Thu legs (4 days), Fri push (3 days), Sat pull (3 days).
// The template stands after a small bonus, after an extra day the engine picked (extraDay.js
// already keeps clear of the coming days), and when no other order is better.
// dp_other_group_relay_v1 (2026-12-23) - the same on a training day: he picked pull on push day and
// Friday was the pull again, the push lost.
// dp_rest_day_next_day_relay_v1 (2026-12-24) - on an upper / lower week every group is due tomorrow or was
// trained yesterday, so the engine's own Wednesday pick is Thursday's work: the two days left change places.
// PURE (sessions, plan and the engine's own pick injected).

import { CLUSTER_BIG6_TO_BIG11_WEIGHT } from '../../periodization/constants.js';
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
/** Another group on a training day adds no session to the week: a day dropped after it leaves its muscles
 *  under their minimum, so an owed day two days in a row (10) stands. */
const DROPPED_NO_EXTRA = 12;
/** A small gain is not worth another order. */
const MOVED_DAY = 1;

/** On a training day the session is the day's own, shorter when its muscles worked two days before. */
const TRAINING_DAY_SHARE = 0.5;

/** As many sets as he usually does: a bonus is 60% (extraDay.js).
 *  @param {WeekSession} s @param {WeekSession[]} sessions @param {number} [share] */
function isWhole(s, sessions, share = WHOLE_SESSION) {
  const others = sessions.filter((o) => o.ts < s.ts && o.cluster);
  const same = others.filter((o) => sameWork(o.cluster, s.cluster));
  const totals = (same.length ? same : others).map((o) => o.total).sort((a, b) => a - b);
  return s.total >= (totals.length ? share * totals[totals.length >> 1] : WHOLE_SETS_UNKNOWN);
}

/** The planned cluster a session did, its extra groups counted against: a beginner's upper day has no
 *  arm lifts, and back + chest + shoulders is upper, not push.
 *  @param {WeekSession} s @param {string[]} clusters @returns {WeekSession} */
export function named(s, clusters) {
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

/** The part (0-1) of a cluster's work a session did. @param {WeekSession} s @param {string|null} cluster */
const partOf = (s, cluster) => Object.entries(CLUSTER_BIG6_TO_BIG11_WEIGHT[cluster ?? ''] ?? {})
  .reduce((sum, [g, w]) => sum + (s.groups.includes(g) ? w : 0), 0);

/** A push is no upper day done: its back and biceps are still owed. A beginner's upper without arms is.
 *  @param {WeekSession} s */
const doesMost = (s) => partOf(s, s.cluster) >= 0.6;

/** Another planned cluster than the day's own: a group missed or one worked on top does not count, nor
 *  a full-body session that did both.
 *  @param {WeekSession} s @param {string} own @param {string[]} groups all he worked */
function otherThan(s, own, groups) {
  const want = mainGroups(own);
  const both = ['upper', 'lower'].every((c) => mainGroups(c).filter((g) => groups.includes(g)).length >= 2);
  return !sameWork(s.cluster, own) && !both && !(covers(s, own) && s.groups.filter((g) => !want.includes(g)).length < 2);
}

/** The muscles a planned day is moved for: arms and side raises alone leave chest and back rested. */
const BIG_GROUPS = ['piept', 'spate', 'picioare-quads', 'picioare-hamstrings', 'fese'];

/** What the next planned day trains was worked the evening before: two of its muscles or more, a big one among
 *  them or most of its work (shoulders and triceps before a push).
 *  @param {WeekSession} s @param {PlannedDay[]} plan */
const repeatsNext = (s, plan) => {
  const next = plan.find((p) => p.day === s.day + 1)?.cluster ?? null;
  const hit = mainGroups(next).filter((g) => s.groups.includes(g));
  return hit.length >= 2 && (hit.some((g) => BIG_GROUPS.includes(g)) || partOf(s, next) >= 0.6);
};

/**
 * The planned days from `from` on, laid out again around a rest-day session; null = the plan stands.
 * @param {object} a
 * @param {PlannedDay[]} a.plan the week's planned days, Monday first
 * @param {WeekSession[]} a.sessions
 * @param {number} a.from first weekday still to be trained; earlier planned days without a session were skipped
 * @param {(day: number) => string|null} a.enginePick the cluster the engine offers on that rest day
 * @param {boolean} [a.otherGroup] a training day that did another planned day's work counts too
 * @param {number} [a.otherBefore] only such days before this weekday
 * @param {boolean} [a.nextDay] any rest-day session of half a workout or more counts when the next day trains the same
 * @returns {Record<number, {cluster: string, fromDay: number}> | null} fromDay: the day it is planned as (week make-up)
 */
export function relayAfterRestDay({ plan, sessions, from, enginePick, otherGroup = false, otherBefore = 7, nextDay = false }) {
  const clusters = plan.map((p) => p.cluster).filter((c, i, all) => all.findIndex((o) => sameWork(o, c)) === i);
  const past = sessions.filter((s) => s.day < from).map((s) => named(s, clusters));
  /** @param {WeekSession} s */
  const own = (s) => plan.find((p) => p.day === s.day);
  const onRest = past.filter((s) => s.day >= 0 && s.cluster && !own(s));
  // A day that did its own work too has two sessions: relayWeek (secondSessionWeek.js).
  const didOther = (/** @type {WeekSession} */ s) => otherThan(s, own(s)?.cluster ?? '', sessions.find((o) => o.ts === s.ts)?.groups ?? s.groups);
  const other = otherGroup ? past.filter((s) => s.day >= 0 && s.day < otherBefore && s.cluster && own(s)
    && past.every((o) => o.day !== s.day || !o.cluster || didOther(o))) : [];
  const near = nextDay ? past.filter((s) => s.day >= 0 && !own(s) && isWhole(s, past, TRAINING_DAY_SHARE) && repeatsNext(s, plan)) : [];
  if (!onRest.length && !other.length && !near.length) return null;
  const chosen = onRest.filter((s) => isWhole(s, past) && !sameWork(enginePick(s.day), s.cluster));
  const tooClose = (/** @type {WeekSession} */ s) => plan.some((p) => p.day > s.day
    && p.day - s.day <= TOO_CLOSE_DAYS && covers(s, p.cluster));
  const relaid = [...chosen, ...other.filter((s) => isWhole(s, past, TRAINING_DAY_SHARE))].some(tooClose);
  if (!relaid && !near.length) return null;
  // A short one, or a push for an upper day, leaves that day still owed.
  const his = near.length ? [...chosen.filter((s) => !near.includes(s)), ...near.filter((s) => isWhole(s, past) && doesMost(s))] : chosen;
  const dropped = his.length ? DROPPED_DAY : DROPPED_NO_EXTRA;

  const ahead = plan.filter((p) => p.day >= from);
  // A bonus is no planned day, but its muscles still count as worked.
  const left = notDone(plan, past.map((s) => ((onRest.includes(s) && !his.includes(s)) || (other.includes(s) && !doesMost(s)) ? { ...s, cluster: null } : s)));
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
      const total = cost + dropped * over.length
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
      // The same work the day after a rest-day session costs a whole day, however many groups it has besides.
      const again = near.some((s) => s.day === day - 1) && gaps.filter((gap) => gap <= 1).length >= 2;
      const soon = again ? tooSoon(1) : gaps.reduce((sum, gap) => sum + tooSoon(gap), 0) / groups.length;
      lay([...picks, swapped ? c : own], { ...seen, ...Object.fromEntries(groups.map((g) => [g, day])) }, cost + move + soon, swapped);
    }
  };
  lay([], last, 0, false);
  if (!best || (!relaid && ahead.every((p, i) => sameWork(p.cluster, /** @type {string[]} */ (best)[i])))) return null;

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
