// ══ SECOND SESSION ON THE SAME DAY — dp_second_session_v1 (2026-12-22, probe follow1222) ══
// The session of the day came from the weekday alone, so a second one started the same day was
// the first one again: Smith squat and RDL at 08:00 and at 18:00. What he already did today now
// decides:
//   finish - the first one was cut short (or was another group than planned): the rest of the
//            day's plan, without the groups already worked;
//   bonus  - a cluster of his week, as on a rest day (extraDay.js), without the groups worked
//            today and those due tomorrow, at the reduced extra-day volume;
//   light  - nothing left for a real session: a few small isolations, 2 sets each. Also when
//            too little of the bonus is rested: the freshest cluster of a hard week can be
//            legs trained two days ago.
// dp_second_session_full_v1 (founder 2026-12-22) adds the sessions with all their sets:
//   full      - a cluster the week missed and no day left can hold (secondSessionWeek.js);
//   picked    - the group he picked himself, without the ones worked today;
//   pickedDue - the same, with fewer sets for the groups tomorrow trains.
// dp_second_session_rest_v1 (audit R4-163) — two chest sets in the morning took the whole chest
// out of the evening. With the day's own plan at hand (built without today's sets), a group is
// done only when its planned sets are done; what is left of the others is the evening.
// PURE (rows, calendar and recovery state injected).

import { CLUSTER_BIG6_TO_BIG11_WEIGHT } from '../../periodization/constants.js';
import { extraDaySets } from './extraDay.js';

/** Direct sets that make a group worked today. */
const WORKED_SETS = 2;
/** Fewer sets than this with a good part of the plan untouched = he stopped early. */
const SHORT_SESSION_SETS = 10;
const UNTOUCHED_SHARE = 0.4;
/** Groups small enough for a light session on any day, in the order they are offered. */
const SMALL_GROUPS = ['core', 'gambe', 'biceps', 'triceps', 'umeri'];
const LIGHT_EXERCISES = 4;
const LIGHT_PER_GROUP = 2;
const LIGHT_SETS = 2;
/** Sets logged after midnight, up to this hour, belong to the evening before. */
const DAY_STARTS_AT = 4;

const weightsOf = (/** @type {string|null} */ c) => CLUSTER_BIG6_TO_BIG11_WEIGHT[c ?? ''] ?? {};

/**
 * Sets logged on the planned day before now.
 * @param {ReadonlyArray<{ex: string, ts: number}>} rows @param {Date} date
 * @param {(name: string) => string|undefined} groupOf
 * @param {boolean} [knownOnly] total counts only the sets whose muscle group is known
 * @returns {{sets: Record<string, number>, total: number, names: Set<string>, lastTs: number, firstTs: number, lifts: Record<string, number>} | null} null = none
 */
export function loggedToday(rows, date, groupOf, knownOnly = false) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), DAY_STARTS_AT).getTime();
  const today = (rows ?? []).filter((r) => r?.ts >= start && r.ts <= date.getTime());
  if (!today.length) return null;
  /** @type {Record<string, number>} */
  const sets = {};
  /** @type {Record<string, number>} */
  const lifts = {};
  for (const r of today) {
    lifts[r.ex] = (lifts[r.ex] ?? 0) + 1;
    const g = groupOf(r.ex);
    if (g && !(knownOnly && g === 'unknown')) sets[g] = (sets[g] ?? 0) + 1;
  }
  const times = today.map((r) => r.ts);
  return {
    sets,
    total: knownOnly ? Object.values(sets).reduce((a, b) => a + b, 0) : today.length,
    names: new Set(today.map((r) => r.ex)),
    lastTs: Math.max(...times),
    firstTs: Math.min(...times),
    lifts,
  };
}

/** Sets per muscle group. @param {ReadonlyArray<{name: string, sets: number}>} exercises @param {(name: string) => string|undefined} groupOf */
function setsPerGroup(exercises, groupOf) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const e of exercises) { const g = groupOf(e.name) ?? ''; out[g] = (out[g] ?? 0) + e.sets; }
  return out;
}

/**
 * What is left of the day's plan: the sets done come off the same lift first, then off the
 * group's last lifts. A single set left on a lift goes to another lift of its group.
 * @template {{name: string, sets: number}} E
 * @param {ReadonlyArray<E>} exercises the day's plan, built without today's sets
 * @param {{sets: Record<string, number>, lifts: Record<string, number>}} done
 * @param {(name: string) => string|undefined} groupOf
 * @returns {E[]}
 */
export function restOfDay(exercises, done, groupOf) {
  const left = exercises.map((e) => ({ ...e }));
  const owed = { ...done.sets };
  const take = (/** @type {E} */ e, /** @type {number} */ most) => {
    const g = groupOf(e.name) ?? '';
    const n = Math.min(e.sets, most, owed[g] ?? 0);
    if (n > 0) { e.sets -= n; owed[g] -= n; }
  };
  for (const e of left) take(e, done.lifts[e.name] ?? 0);
  for (const e of [...left].reverse()) take(e, Infinity);
  for (const e of left) {
    if (e.sets !== 1) continue;
    const mate = left.find((x) => x !== e && x.sets > 0 && groupOf(x.name) === groupOf(e.name));
    if (mate) { mate.sets += 1; e.sets = 0; }
  }
  return left.filter((e) => e.sets > 0);
}

/**
 * @param {object} a
 * @param {NonNullable<ReturnType<typeof loggedToday>>} a.done
 * @param {string|null} a.dayCluster today's planned cluster, null on a rest day
 * @param {string|null} a.tomorrowCluster null when tomorrow is a rest day
 * @param {string|null} a.bonusCluster the extra-day pick (extraDay.js)
 * @param {string[]} [a.tired] groups still fatigued: no bonus for them
 * @param {string[]} [a.resting] groups with no lift left while something hurts (dp_pain_safer_lift_v1): not for the bonus nor the light session
 * @param {string|null} [a.picked] the cluster he picked himself
 * @param {(blocked: string[]) => {cluster: string, skipGroups: string[]} | null} [a.owedFor] the
 *   missed cluster that needs tonight, given the groups worked today or due tomorrow
 * @param {ReadonlyArray<{name: string, sets: number}>|null} [a.dayPlan] the day's plan built without today's sets
 * @param {(name: string) => string|undefined} [a.groupOf] with dayPlan
 * @returns {{mode: 'finish'|'bonus'|'light'|'full'|'picked'|'pickedDue', cluster: string, skipGroups: string[], trimGroups?: string[]}}
 */
export function planSecondSession({ done, dayCluster, tomorrowCluster, bonusCluster, tired = [], resting = [], picked = null, owedFor = () => null, dayPlan = null, groupOf = () => undefined }) {
  const worked = Object.keys(done.sets).filter((g) => done.sets[g] >= WORKED_SETS);
  const day = Object.entries(weightsOf(dayCluster));
  const left = day.filter(([g]) => !worked.includes(g)).reduce((s, [, w]) => s + w, 0);
  let share = day.length ? left / day.reduce((s, [, w]) => s + w, 0) : 0;
  let covered = worked;
  if (dayPlan?.length) {
    const planned = setsPerGroup(dayPlan, groupOf);
    const all = Object.values(planned).reduce((s, n) => s + n, 0);
    const rest = Object.entries(planned).reduce((s, [g, n]) => s + Math.max(0, n - (done.sets[g] ?? 0)), 0);
    share = all > 0 ? rest / all : 0;
    covered = Object.keys(planned).filter((g) => (done.sets[g] ?? 0) >= planned[g]);
  }
  if (!picked && dayCluster && (share > 0.99 || (share >= UNTOUCHED_SHARE && done.total < SHORT_SESSION_SETS))) {
    return { mode: 'finish', cluster: dayCluster, skipGroups: covered };
  }
  // A full-body day tomorrow works a little of everything: it rules nothing out.
  const due = tomorrowCluster === 'full' ? [] : Object.keys(weightsOf(tomorrowCluster));
  const mine = Object.keys(weightsOf(picked)).filter((g) => g !== 'core' && !worked.includes(g));
  if (picked && mine.length) {
    const trimGroups = mine.filter((g) => due.includes(g));
    return { mode: trimGroups.length ? 'pickedDue' : 'picked', cluster: picked, skipGroups: worked, trimGroups };
  }
  const owed = picked ? null : owedFor([...worked, ...due]);
  if (owed) return { mode: 'full', cluster: owed.cluster, skipGroups: [...new Set([...worked, ...due, ...owed.skipGroups, 'antebrate'])] };
  // Forearms have no weekly minimum: they only filled the slots of the skipped groups.
  const skip = [...new Set([...worked, ...due, ...tired, ...resting, 'antebrate'])];
  if (bonusCluster && Object.keys(weightsOf(bonusCluster)).filter((g) => g !== 'core' && !skip.includes(g)).length >= 2) {
    return { mode: 'bonus', cluster: bonusCluster, skipGroups: skip };
  }
  const small = SMALL_GROUPS.filter((g) => !resting.includes(g));
  const fresh = small.filter((g) => !worked.includes(g));
  const free = fresh.filter((g) => !due.includes(g));
  const keep = [free, fresh, small].find((l) => l.length) ?? [];
  return { mode: 'light', cluster: 'full', skipGroups: Object.keys(weightsOf('full')).filter((g) => !keep.includes(g)) };
}

/**
 * The built exercises, held to the second session's rules.
 * @template {{name: string, sets: number}} E
 * @param {E[]} exercises
 * @param {{mode: string, skipGroups: string[], trimGroups?: string[]}} plan
 * @param {Set<string>} doneNames exercises of the first session
 * @param {(name: string) => string|undefined} groupOf
 * @param {(name: string) => boolean} isIsolation
 * @returns {E[]}
 */
export function secondSessionExercises(exercises, plan, doneNames, groupOf, isIsolation) {
  const allowed = exercises.filter((e) => !plan.skipGroups.includes(groupOf(e.name) ?? ''));
  if (plan.mode === 'finish') return allowed;
  const fresh = allowed.filter((e) => !doneNames.has(e.name));
  const main = fresh.length >= 2 ? fresh : allowed;
  if (plan.mode === 'bonus') return extraDaySets(main);
  if (plan.mode !== 'light') return main.flatMap((e) => (plan.trimGroups?.includes(groupOf(e.name) ?? '') ? extraDaySets([e]) : [e]));
  const small = fresh.filter((e) => isIsolation(e.name));
  /** @type {Record<string, number>} */
  const per = {};
  return (small.length ? small : allowed)
    .filter((e) => { const g = groupOf(e.name) ?? ''; per[g] = (per[g] ?? 0) + 1; return per[g] <= LIGHT_PER_GROUP; })
    .slice(0, LIGHT_EXERCISES)
    .map((e) => ({ ...e, sets: LIGHT_SETS }));
}
