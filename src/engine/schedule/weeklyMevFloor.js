// ══ WEEKLY MINIMUM FLOOR (dp_weekly_mev_floor_v1, 2026-12-22, probe sim12w) ══
// Founder rule: no group ends the week under its MEV. The budget was already floored at MEV,
// the DELIVERY was not: slots, per-session rounding, the recovery / energy / time cuts each
// took their share (65-year-old beginner, 3 days: glutes and calves 0 sets all week; 6 days
// advanced: glutes 4-5 of 6). Three pure steps:
//   weekDayNeeds      - the sets each group needs TODAY so the week adds up to its minimum;
//   fullbodySlotPlan  - on an all-full-body week with too few slots, which groups train today;
//   seatNeeds         - a group that needs sets today and has no slot gets one, by swap.
// The set counts are raised in react/lib/mevTopUp.ts, where the minutes are known.

import { BIG11_RO_TO_EN_MAP, CLUSTER_BIG6_TO_BIG11_WEIGHT, ISRAETEL_BASELINES } from '../periodization/constants.js';

/** Weekly direct sets that MAINTAIN a group (same value as sessionBuilder LOWCAP_MAINT_FLOOR). */
export const MAINTENANCE_WEEKLY_SETS = 4;
/** Fewer sets than this on a day are not worth a slot: the group's other days carry them. */
const MIN_DAY_SETS = 2;
/** Sets one exercise carries in the plan. */
const SETS_PER_SLOT = 3;
/** Most sets a full-body day asks of one group. */
const MAX_DAY_SETS = 5;
/** §D189 #2 — a beginner on 3+ full-body days may work these only indirectly. */
const BEGINNER_INDIRECT_GROUPS = ['gambe', 'biceps', 'triceps'];

/** @param {string} g RO group @returns {number} */
const mevOf = (g) => ISRAETEL_BASELINES[BIG11_RO_TO_EN_MAP[g] ?? g]?.MEV ?? 0;

/**
 * Weekly minimum per RO group. A beginner or a 60+ trainee whose goal is maintenance gets the
 * maintenance dose (the MEV table is written for intermediate-advanced lifters who grow).
 * @param {{maintenanceDose?: boolean}} [opts]
 * @returns {Record<string, number>}
 */
export function weeklyMinimums({ maintenanceDose = false } = {}) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const g of Object.values(CLUSTER_BIG6_TO_BIG11_WEIGHT).flatMap((w) => Object.keys(w))) {
    const mev = mevOf(g);
    if (mev > 0) out[g] = maintenanceDose ? Math.min(mev, MAINTENANCE_WEEKLY_SETS) : mev;
  }
  return out;
}

/**
 * Direct sets logged per calendar day of this week, before today.
 * @param {ReadonlyArray<{ex: string, ts: number}>} rows - one row per set
 * @param {Date} date - the planned day
 * @param {number} dayIdx - its index, Monday = 0
 * @param {(name: string) => string|undefined} groupOf
 * @param {(name: string) => number} [gluteShareOf] - glute sets one set of the lift is worth
 * @param {number} [maxCredit] - most glute sets the week may get that way
 * @returns {Record<number, Record<string, number>>}
 */
export function setsByWeekday(rows, date, dayIdx, groupOf, gluteShareOf, maxCredit = Infinity) {
  const at = (/** @type {number} */ d) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - dayIdx + d).getTime();
  const starts = Array.from({ length: dayIdx + 1 }, (_, d) => at(d));
  /** @type {Record<number, Record<string, number>>} */
  const out = {};
  let credit = 0;
  for (const r of rows ?? []) {
    if (!(r?.ts >= starts[0]) || r.ts >= starts[dayIdx]) continue;
    let d = 0;
    while (r.ts >= starts[d + 1]) d += 1;
    const g = groupOf(r.ex);
    out[d] = out[d] ?? {};
    if (g) out[d][g] = (out[d][g] ?? 0) + 1;
    const share = Math.min(gluteShareOf?.(r.ex) ?? 0, maxCredit - credit);
    credit += share;
    if (share > 0) out[d].fese = (out[d].fese ?? 0) + share;
  }
  return out;
}

/**
 * Lifts logged this week, before today.
 * @param {ReadonlyArray<{ex: string, ts: number}>} rows - one row per set
 * @param {Date} date - the planned day
 * @param {number} dayIdx - its index, Monday = 0
 * @returns {string[]}
 */
export function liftsThisWeek(rows, date, dayIdx) {
  const at = (/** @type {number} */ d) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - dayIdx + d).getTime();
  return [...new Set((rows ?? []).filter((r) => r.ts >= at(0) && r.ts < at(dayIdx)).map((r) => r.ex))];
}

/** Split `total` over days by weight, whole sets, days under MIN_DAY_SETS dropped. */
function shares(total, days) {
  let list = days;
  const sum = () => list.reduce((s, d) => s + d.w, 0);
  while (list.length > 1) {
    const all = sum();
    const thin = list.reduce((a, b) => (b.w < a.w ? b : a));
    if ((total * thin.w) / all >= MIN_DAY_SETS) break;
    list = list.filter((d) => d !== thin);
  }
  const all = sum();
  /** @type {Record<number, number>} */
  const out = {};
  let cum = 0;
  let given = 0;
  for (const d of list) {
    cum += d.w;
    const upTo = Math.ceil((total * cum) / all - 1e-9);
    out[d.day] = upTo - given;
    given = upTo;
  }
  return out;
}

/**
 * Sets each group needs today. Past days count what was logged; a past day with nothing logged
 * (skipped, or a preview of a later day) counts as planned, so a missed day is never crammed.
 * @param {object} a
 * @param {Array<{day: number, cluster: string}>} a.week - training days in order, today included
 * @param {number} a.today
 * @param {Record<string, number>} a.minimums
 * @param {Record<number, Record<string, number>>} a.logged
 * @returns {Record<string, number>}
 */
export function weekDayNeeds({ week, today, minimums, logged }) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [g, min] of Object.entries(minimums)) {
    const days = week
      .map(({ day, cluster }) => ({ day, w: CLUSTER_BIG6_TO_BIG11_WEIGHT[cluster]?.[g] ?? 0 }))
      .filter((d) => d.w > 0);
    if (!days.some((d) => d.day === today)) continue;
    const planned = shares(min, days);
    let done = 0;
    for (let d = 0; d < today; d++) done += logged[d] ? (logged[d][g] ?? 0) : (planned[d] ?? 0);
    const left = min - done;
    if (left <= 0) continue;
    const need = shares(left, days.filter((d) => d.day >= today))[today];
    if (need > 0) out[g] = need;
  }
  return out;
}

/**
 * Slots of an all-full-body week whose days cannot seat every group at its minimum. Priority:
 * one day for every group, then more days for the group furthest from its minimum. A
 * beginner's arms and calves on 3+ days wait until the others have their minimum (§D189 #2).
 * @param {object} a
 * @param {Array<{g: string, min: number}>} a.groups - trainable groups, priority order
 * @param {number} a.slots - exercises per day
 * @param {number} a.n - days
 * @param {number} a.maxDaySets - most sets of a whole session (0 = no such limit)
 * @param {boolean} a.beginner
 * @param {boolean} a.maintenanceDose
 * @param {Set<string>} a.emphasized
 * @param {boolean} [a.minimumsFirst] - the focus takes its 2nd exercise from what the minimums leave
 * @returns {{days: Record<string, number[]>, perDay: Record<string, number>, weekly: Record<string, number>, waits: string[]}}
 *   per group: the days it trains, its sets on each, its weekly target; the groups that wait for the others
 */
export function fullbodySlotPlan({ groups: input, slots, n, maxDaySets, beginner, maintenanceDose, emphasized, minimumsFirst = false }) {
  // A beginner's focus: the region's lead group gets one more day, and a single-group focus
  // keeps its 2nd exercise a day, so one slot is spoken for. With 8 slots the other groups do
  // their minimum on fewer days (4 sets each) and the focus takes what is left. A beginner's
  // 3+ days count 4 sets a slot too when his session has the sets for it (60+ has not),
  // which leaves a slot for calves and an arm.
  const lead = beginner ? [...emphasized].find((g) => input.some((x) => x.g === g)) : undefined;
  const perSlot = (/** @type {string} */ g) =>
    ((beginner ? n >= 3 && !maintenanceDose && maxDaySets > SETS_PER_SLOT * slots : emphasized.size > 0 && !emphasized.has(g))
      ? SETS_PER_SLOT + 1 : SETS_PER_SLOT);
  const groups = input.map((x) => (x.g === lead ? { ...x, min: x.min + SETS_PER_SLOT } : x));
  // At three sets a lift the day is full: one more lift only spreads the same sets.
  const freed = minimumsFirst && !(maxDaySets > 0 && maxDaySets <= SETS_PER_SLOT * slots);
  const perDay = Math.max(1, slots - (emphasized.size === 1 && lead && !freed ? 1 : 0));
  let left = perDay * n;
  /** @type {Record<string, number>} */
  const appear = {};
  const give = (/** @type {string} */ g) => { appear[g] = (appear[g] ?? 0) + 1; left -= 1; };
  const late = new Set(beginner && n >= 3 ? BEGINNER_INDIRECT_GROUPS.filter((g) => !emphasized.has(g)) : []);
  const first = groups.filter(({ g }) => !late.has(g));
  // Calves first: the arms also work in every press and pull, calves in nothing else.
  const second = groups.filter(({ g }) => late.has(g))
    .sort((a, b) => BEGINNER_INDIRECT_GROUPS.indexOf(a.g) - BEGINNER_INDIRECT_GROUPS.indexOf(b.g));
  const seat = (/** @type {typeof groups} */ list) => {
    for (const { g } of list) if (!appear[g] && left > 0) give(g);
  };
  const fill = (/** @type {typeof groups} */ list) => {
    while (left > 0) {
      let best = null;
      let gap = 0;
      for (const { g, min } of list) {
        const short = min - perSlot(g) * (appear[g] ?? 0);
        if ((appear[g] ?? 0) < n && short > gap) { best = g; gap = short; }
      }
      if (!best) return;
      give(best);
    }
  };
  seat(first); fill(first); seat(second); fill(groups);
  for (const { g } of groups) while (emphasized.has(g) && appear[g] < n && left > 0) give(g);

  // Days: the group with most days first, each on the least loaded days.
  const load = Array(n).fill(0);
  /** @type {Record<string, number[]>} */
  const days = {};
  const order = groups.map((x, i) => ({ g: x.g, i })).filter((x) => appear[x.g])
    .sort((x, y) => appear[y.g] - appear[x.g] || x.i - y.i);
  for (const { g } of order) {
    days[g] = load.map((l, d) => ({ l, d })).sort((x, y) => x.l - y.l || x.d - y.d).slice(0, appear[g]).map((x) => x.d);
    for (const d of days[g]) load[d] += 1;
  }
  /** @type {Record<string, number>} */
  const sets = {};
  /** @type {Record<string, number>} */
  const weekly = {};
  for (const { g, min } of groups) {
    if (!appear[g]) continue;
    // Maintenance: the two sets a day the group had on every day, on fewer days.
    const want = maintenanceDose ? Math.max(min, MIN_DAY_SETS * n) : min;
    sets[g] = Math.min(late.has(g) ? SETS_PER_SLOT : MAX_DAY_SETS, Math.ceil(want / appear[g]));
    weekly[g] = Math.min(want, sets[g] * appear[g]);
  }
  return { days, perDay: sets, weekly, waits: [...late] };
}

/**
 * Today's sets per group on a planned full-body week, from what the earlier days delivered.
 * A day with nothing logged counts as planned (same rule as weekDayNeeds).
 * @param {object} a
 * @param {Record<string, number[]>} a.days - days (0-based positions) each group trains
 * @param {Record<string, number>} a.perDay
 * @param {Record<string, number>} a.weekly
 * @param {number} a.k - today's position
 * @param {Array<Record<string, number>|null>} a.logged - logged sets per position, null = none
 * @returns {Record<string, number>}
 */
export function fullbodyDayNeeds({ days, perDay, weekly, k, logged }) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [g, on] of Object.entries(days)) {
    if (!on.includes(k)) continue;
    let left = weekly[g];
    for (let d = 0; d < k; d++) left -= logged[d] ? (logged[d][g] ?? 0) : (on.includes(d) ? perDay[g] : 0);
    if (left > 0) out[g] = Math.min(MAX_DAY_SETS, Math.ceil(left / on.filter((d) => d >= k).length));
  }
  return out;
}

/**
 * dp_focus_keeps_minimum_v1 - what a planned full-body day still owes when it is cut to his minutes: the groups
 * that wait (a beginner's arms and calves) owe nothing, a 0: the next short day leaves them out as well. The glutes
 * wait too while the week still has a glute day and squats to come: the squats are half of their minimum.
 * @param {Record<string, number>} needs - today's, from fullbodyDayNeeds
 * @param {{days: Record<string, number[]>, waits: string[]}} plan
 * @param {number} k - today's position
 * @param {boolean} gluteFocus
 * @returns {Record<string, number>}
 */
export function shortDayNeeds(needs, { days, waits }, k, gluteFocus) {
  const out = Object.fromEntries(Object.entries(needs).map(([g, need]) => [g, waits.includes(g) ? 0 : need]));
  const later = (/** @type {string} */ g) => days[g]?.some((d) => d > k);
  if (!gluteFocus && later('fese') && later('picioare-quads')) delete out.fese;
  return out;
}

/**
 * Seat every group that needs sets today and has no exercise: in place of a group with no
 * need, or of a 2nd exercise its group can spare; else as one more exercise under `cap`.
 * @param {object} a
 * @param {Array<{name: string, sets: number}>} a.exercises
 * @param {Record<string, number>} a.needs
 * @param {number} a.cap
 * @param {(name: string) => string|undefined} a.groupOf
 * @param {(name: string) => boolean} a.isIsolation
 * @param {(name: string) => boolean} a.isHeld - never given away
 * @param {(g: string, taken: Set<string>) => string|null} a.pickFor
 * @param {((name: string) => boolean)|null} [a.isFocus] - dp_focus_keeps_minimum_v1: a group whose lifts cannot hold
 *   its need gets another one, and the focus gives a lift it has twice when nothing else can
 * @returns {{exercises: Array<{name: string, sets: number}>, added: string[]}}
 */
export function seatNeeds({ exercises, needs, cap, groupOf, isIsolation, isHeld, pickFor, isFocus = null }) {
  const out = [...exercises];
  /** @type {string[]} */
  const added = [];
  const placed = new Set();
  const room = (/** @type {Array<{name: string}>} */ xs) =>
    xs.reduce((n, e) => n + (isIsolation(e.name) ? SETS_PER_SLOT + 1 : MAX_DAY_SETS), 0);
  for (const [g, need] of Object.entries(needs)) {
    const own = out.filter((e) => groupOf(e.name) === g);
    const over = need - room(own);
    if (own.length > 0 && !(isFocus && over >= MIN_DAY_SETS)) continue;
    const name = pickFor(g, new Set(out.map((e) => e.name)));
    if (!name) continue;
    const row = { name, sets: Math.max(MIN_DAY_SETS, Math.min(SETS_PER_SLOT, own.length > 0 ? over : need)) };
    let victim = -1;
    for (let i = out.length - 1; i >= 0 && victim < 0; i--) {
      const e = out[i];
      const vg = groupOf(e.name) ?? '';
      if (!isIsolation(e.name) || isHeld(e.name) || placed.has(e.name)) continue;
      const rest = out.filter((x, j) => j !== i && groupOf(x.name) === vg);
      // What stays must still be able to carry the group's need (4 sets an exercise).
      if (rest.length > 0 || !needs[vg]) {
        if (rest.length * 4 >= (needs[vg] ?? 0)) victim = i;
      }
    }
    if (victim < 0 && isFocus) {
      victim = out.findLastIndex((e) => {
        const rest = out.filter((x) => x !== e && groupOf(x.name) === groupOf(e.name));
        return isFocus(e.name) && isIsolation(e.name) && !placed.has(e.name)
          && rest.length > (own.length > 0 ? 1 : 0) && room(rest) >= (needs[groupOf(e.name) ?? ''] ?? 0);
      });
    }
    if (victim >= 0) out[victim] = row;
    else if (out.length < cap) { out.push(row); added.push(name); } else continue;
    placed.add(name);
  }
  return { exercises: out, added };
}

/** The groups of a beginner's upper day; who gets a missing lift first. */
const UPPER_DAY_GROUPS = ['piept', 'spate', 'umeri', 'triceps', 'biceps'];
const ARMS = ['biceps', 'triceps'];

/**
 * dp_beginner_upper_one_each_v1 - which upper day of the week today is.
 * @param {string[]} clusters - the week's training days in order @param {number} pos - today's place in it
 * @returns {number|null} 0 = the first; null = not an upper day, or the only one
 */
export function upperDayOf(clusters, pos) {
  if (clusters[pos] !== 'upper' || clusters.filter((c) => c === 'upper').length < 2) return null;
  return clusters.slice(0, pos).filter((c) => c === 'upper').length;
}

/**
 * dp_beginner_upper_one_each_v1 - a group with no lift takes the place of another one's second lift.
 * @param {object} a
 * @param {Array<{name: string, sets: number}>} a.exercises
 * @param {(name: string) => string|undefined} a.groupOf
 * @param {(g: string) => boolean} a.isFocus
 * @param {boolean} a.keepFocusPair - the focus keeps two lifts today
 * @param {boolean} [a.keepSecond] - a later upper day: of two back lifts the one not done this week stays, else the second
 * @param {(name: string) => boolean} [a.isDone] - the lift's movement was trained earlier this week
 * @param {(name: string) => boolean} [a.isCompound]
 * @param {(g: string, taken: Set<string>) => string|null} a.pickFor
 * @returns {Array<{name: string, sets: number}>}
 */
export function oneLiftEach({ exercises, groupOf, isFocus, keepFocusPair, keepSecond = false, isDone = () => false, isCompound = () => false, pickFor }) {
  let out = [...exercises];
  const count = (/** @type {string} */ g) => out.filter((e) => groupOf(e.name) === g).length;
  for (const g of UPPER_DAY_GROUPS) {
    if (count(g) > 0) continue;
    const spare = (/** @type {string} */ v) => UPPER_DAY_GROUPS.includes(v) && count(v) > (isFocus(v) && keepFocusPair ? 2 : 1);
    const rest = out.map((e, i) => ({ i, v: groupOf(e.name) ?? '' })).filter((x) => spare(x.v)).reverse();
    // No second lift to give: a big group goes before an arm, biceps first.
    const arms = ARMS.filter((v) => !ARMS.includes(g) && !isFocus(v))
      .map((v) => ({ i: out.findIndex((e) => groupOf(e.name) === v), v })).filter((x) => x.i >= 0);
    const pair = rest.filter((x) => !isFocus(x.v));
    // On a later day the back lift whose movement he already did this week gives way (row, then pulldown).
    const backs = keepSecond && pair[0]?.v === 'spate' ? pair.filter((x) => x.v === 'spate') : [];
    const again = backs.length > 1 ? backs.find((x) => isDone(out[x.i].name)) ?? backs.at(-1) : null;
    const victim = again ?? pair[0] ?? rest[0] ?? arms[0];
    const name = victim ? pickFor(g, new Set(out.map((e) => e.name))) : null;
    if (!victim || !name) continue;
    const row = { name, sets: out[victim.i].sets };
    out = out.filter((_, i) => i !== victim.i);
    const arm = ARMS.includes(g) ? -1 : out.findIndex((e) => ARMS.includes(groupOf(e.name) ?? ''));
    out.splice(arm < 0 ? out.length : arm, 0, row);
  }
  // The only back lift repeats the movement of the first day: another one takes its place.
  const back = out.filter((e) => groupOf(e.name) === 'spate');
  if (keepSecond && back.length === 1 && isDone(back[0].name)) {
    const taken = new Set(out.map((e) => e.name));
    let name = pickFor('spate', taken);
    while (name && isDone(name) && !taken.has(name)) { taken.add(name); name = pickFor('spate', taken); }
    if (name && !isDone(name)) out = out.map((e) => (e === back[0] ? { ...e, name } : e));
  }
  // No compound waits behind an isolation lift put in here; the focus keeps its place in front.
  const iso = out.findIndex((e) => !isCompound(e.name) && !isFocus(groupOf(e.name) ?? ''));
  const late = iso < 0 ? [] : out.filter((e, i) => i > iso && isCompound(e.name));
  if (late.length === 0) return out;
  const others = out.filter((e) => !late.includes(e));
  return [...others.slice(0, iso), ...late, ...others.slice(iso)];
}

/** Weekly sets of a beginner's focus above its minimum: a focus must show. */
const FOCUS_ABOVE_MIN = 2;

/**
 * dp_beginner_upper_one_each_v1 - today's sets of the focus group: its minimum shared over the upper
 * days, the extra ones on the first, where it has two lifts. A day not logged counts as planned.
 * @param {object} a
 * @param {string[]} a.clusters - the week's training days in order
 * @param {number} a.pos - today's place in it, an upper day
 * @param {number} a.min
 * @param {Array<number|null>} a.logged - the group's logged sets per position, null = no session
 * @returns {number}
 */
export function focusUpperNeed({ clusters, pos, min, logged }) {
  const days = clusters.flatMap((c, i) => (c === 'upper' ? [i] : []));
  let left = min + FOCUS_ABOVE_MIN;
  for (const [k, d] of days.entries()) {
    const today = k === 0 ? FOCUS_ABOVE_MIN + Math.ceil(min / days.length) : Math.ceil(left / (days.length - k));
    if (d === pos) return Math.max(0, today);
    left -= logged[d] ?? today;
  }
  return 0;
}

/**
 * dp_beginner_upper_one_each_v1 - on a day whose needs fill the session, sets above a need are given up.
 * @param {Array<{name: string, sets: number}>} exercises
 * @param {Record<string, number>} needs @param {number} cap
 * @param {(name: string) => string|undefined} groupOf
 */
export function noneAboveNeed(exercises, needs, cap, groupOf) {
  if (!(cap > 0) || Object.values(needs).reduce((a, b) => a + b, 0) < cap) return exercises;
  const lone = (/** @type {string|undefined} */ g) => exercises.filter((e) => groupOf(e.name) === g).length === 1;
  return exercises.map((e) => {
    const g = groupOf(e.name) ?? '';
    return UPPER_DAY_GROUPS.includes(g) && lone(g) ? { ...e, sets: Math.min(e.sets, Math.max(MIN_DAY_SETS, needs[g] ?? 0)) } : e;
  });
}

/**
 * dp_beginner_upper_one_each_v1 - needs of the day that the session's most sets can hold: the arms wait,
 * biceps first, each down to a day's fewest sets.
 * @param {Record<string, number>} needs @param {number} cap 0 = no such limit
 * @returns {Record<string, number>}
 */
export function needsWithin(needs, cap) {
  const out = { ...needs };
  let over = cap > 0 ? Object.values(out).reduce((a, b) => a + b, 0) - cap : 0;
  for (const g of ARMS) {
    const take = Math.min(Math.max(0, over), Math.max(0, (out[g] ?? 0) - MIN_DAY_SETS));
    if (take > 0) { out[g] -= take; over -= take; }
  }
  return out;
}
