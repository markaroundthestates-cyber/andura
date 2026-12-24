// dp_weekly_mev_floor_v1 (2026-12-22) - the last step of the day's set counts. The engine says
// how many sets each group needs today (schedule/weeklyMevFloor.js); the cuts before this one
// (de-balloon, recovery, energy, time) may have left fewer. Sets come back while the day fits
// his minutes, else they move from a group above its need. No exercise is added here. Pure.

import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { gluteShare } from '../../engine/schedule/gluteCredit.js';
import { weeklyMinimums } from '../../engine/schedule/weeklyMevFloor.js';

interface Row { name: string; engineName?: string; sets: number }

const ISOLATION_MAX = 4;
const COMPOUND_MAX = 5;
const MINIMUMS: Readonly<Record<string, number>> = weeklyMinimums();

const metaOf = (e: Row) =>
  getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string; tier?: number } | null;
const groupOf = (e: Row): string => metaOf(e)?.muscle_target_primary ?? '';
const setsOf = (xs: ReadonlyArray<Row>, g: string): number =>
  xs.reduce((n, e) => n + (groupOf(e) === g ? e.sets : 0), 0);
const total = (xs: ReadonlyArray<Row>): number => xs.reduce((n, e) => n + e.sets, 0);

export interface MevTopUpOptions<T extends Row> {
  /** Sets needed today per RO group. */
  needs: Readonly<Record<string, number>>;
  /** Minutes of a list, same scale as capMin. */
  duration: (xs: ReadonlyArray<T>) => number;
  capMin: number;
  /** Most sets for the whole session (senior / beginner), or null. */
  maxSets: number | null;
  /** Fewest sets a row may be left with when it gives one away. */
  setFloor: (e: T, idx: number) => number;
  /** Rows that take no extra set (a lift on its comeback ramp). */
  isLocked: (e: T) => boolean;
  /** Rows in the place of a main lift (the row under the bar for a pull-up): as many sets as a main lift. */
  asMain?: (e: T) => boolean;
  /** Groups that give no set (the focus). */
  keepGroups: ReadonlySet<string>;
  /** dp_focus_keeps_minimum_v1 - when nobody else can, the focus gives what it has over its need; its first group keeps one set more. */
  focusGives?: boolean;
  /** dp_session_back_load_v1 - a lift that may leave a full day when its group keeps its need without it and another group is short. */
  mayLeave?: (e: T) => boolean;
}

/**
 * dp_lower_focus_upper_75_v1 - sets above today's needs go until the day fits, from the lift with the
 * most sets first (the later one of two); no lift under two sets.
 */
export function shaveToMinutes<T extends Row>(
  list: ReadonlyArray<T>,
  { needs, duration, capMin }: Pick<MevTopUpOptions<T>, 'needs' | 'duration' | 'capMin'>,
): T[] {
  let out = [...list];
  while (duration(out) > capMin) {
    let at = -1;
    out.forEach((e, i) => {
      const g = groupOf(e);
      if (e.sets > 2 && setsOf(out, g) > (needs[g] ?? 0) && (at < 0 || e.sets >= out[at]!.sets)) at = i;
    });
    if (at < 0) break;
    out = out.map((e, i) => (i === at ? { ...e, sets: e.sets - 1 } : e));
  }
  return out;
}

/**
 * dp_focus_keeps_minimum_v1 - a day cut to his minutes, by what each group needs today: sets above a need go to
 * the groups under theirs, and a lift nobody needs today leaves when that brings the day closer to its needs.
 * @param whole - the day before the cut; no lift gets more sets than there
 * @param o - lead: the focus group that leads the short day (pickedTime.ts); its last lift stays, also with its week done
 */
export function cutToNeeds<T extends Row>(whole: ReadonlyArray<T>, cut: ReadonlyArray<T>, o: MevTopUpOptions<T> & { lead?: string | undefined }): T[] {
  const most = new Map(whole.map((e) => [e.name, e.sets]));
  const fill = (xs: ReadonlyArray<T>): T[] =>
    mevTopUp(whole, xs, { ...o, isLocked: (e) => o.isLocked(e) || e.sets >= (most.get(e.name) ?? 0) });
  const missing = (xs: ReadonlyArray<T>): number =>
    Object.entries(o.needs).reduce((n, [g, need]) => n + Math.max(0, need - setsOf(xs, g)), 0);
  let out = fill(cut);
  for (;;) {
    const fewer = out.flatMap((e, i) => {
      const rest = setsOf(out, groupOf(e)) - e.sets;
      return rest >= (o.needs[groupOf(e)] ?? 0) && (rest > 0 || groupOf(e) !== o.lead) ? [fill(out.filter((_, j) => j !== i))] : [];
    });
    const best = fewer.sort((a, b) => missing(a) - missing(b))[0];
    if (!best || missing(best) >= missing(out)) return out;
    out = best;
  }
}

/**
 * dp_kept_days_minimum_v1 - a day kept under capMin, whatever the needs. Sets above today's needs go first;
 * when that is not enough, the lifts mayGo names (abs trained on another day) and the small lifts their
 * group can spare go before them. Only then sets under a need, the one that takes longest first, and single
 * sets for somebody very slow. A main lift stays, and so does each group's last one.
 */
export function holdToMinutes<T extends Row>(
  list: ReadonlyArray<T>,
  { mayGo, ...o }: Pick<MevTopUpOptions<T>, 'needs' | 'duration' | 'capMin'> & { mayGo: (e: T) => boolean },
): T[] {
  let out = shaveToMinutes(list, o);
  const over = (): boolean => o.duration(out) > o.capMin;
  const isMain = (e: T): boolean => (metaOf(e)?.tier ?? 2) === 1;
  const dropLast = (can: (e: T) => boolean): void => {
    for (let i = out.length - 1; i >= 0 && over(); i--) if (can(out[i]!)) out = out.filter((_, j) => j !== i);
  };
  const hasMate = (e: T): boolean => setsOf(out, groupOf(e)) > e.sets;
  const shave = (can: (e: T) => boolean): void => {
    while (over()) {
      const shorter = out.flatMap((e, i) => (can(e) ? [out.map((x, j) => (j === i ? { ...x, sets: x.sets - 1 } : x))] : []));
      if (!shorter.length) return;
      out = shorter.reduce((a, b) => (o.duration(b) <= o.duration(a) ? b : a));
    }
  };
  if (!over()) return out;
  out = [...list];
  dropLast(mayGo);
  dropLast((e) => !isMain(e) && hasMate(e) && setsOf(out, groupOf(e)) - e.sets >= (o.needs[groupOf(e)] ?? 0));
  out = shaveToMinutes(out, o);
  shave((e) => e.sets > 2);
  dropLast((e) => !isMain(e) && hasMate(e));
  shave((e) => e.sets > 1 && !isMain(e));
  shave((e) => e.sets > 1);
  return out;
}

/**
 * @param planned - the day before the time trim
 * @param trimmed - the day after it
 */
export function mevTopUp<T extends Row>(planned: ReadonlyArray<T>, trimmed: ReadonlyArray<T>, o: MevTopUpOptions<T>): T[] {
  const { needs, duration, setFloor } = o;
  // Never longer than the day already was, unless it stays inside the cap.
  const cap = Math.max(o.capMin, duration(trimmed));
  const spare = (xs: ReadonlyArray<T>, e: T): number => setsOf(xs, groupOf(e)) - (needs[groupOf(e)] ?? 0);

  /** Take one set from the last row that can spare it; null when none can. */
  const giveOne = (xs: ReadonlyArray<T>, not: number): T[] | null => {
    for (let i = xs.length - 1; i >= 0; i--) {
      const e = xs[i]!;
      if (i === not || o.keepGroups.has(groupOf(e)) || spare(xs, e) < 1 || e.sets <= setFloor(e, i)) continue;
      return xs.map((x, j) => (j === i ? { ...x, sets: x.sets - 1 } : x));
    }
    if (!o.focusGives) return null;
    const [lead] = o.keepGroups;
    let at = -1;
    xs.forEach((e, i) => {
      if (i !== not && o.keepGroups.has(groupOf(e)) && spare(xs, e) > (groupOf(e) === lead ? 1 : 0) && e.sets > setFloor(e, i)
        && (at < 0 || e.sets >= xs[at]!.sets)) at = i;
    });
    return at < 0 ? null : xs.map((x, j) => (j === at ? { ...x, sets: x.sets - 1 } : x));
  };

  /** Its muscle does without it today: another lift works it (a squat or a hinge does for the glutes), or it has no weekly minimum. */
  const isExtra = (xs: ReadonlyArray<T>, e: T): boolean => setsOf(xs, groupOf(e)) > e.sets || MINIMUMS[groupOf(e)] === undefined
    || (groupOf(e) === 'fese' && xs.some((x) => gluteShare(x.engineName ?? x.name) > 0));

  /**
   * The smallest lift its group can spare today leaves, the last one of two; the day's first lift stays. A muscle's only
   * lift gives single sets first, down to two, and leaves when nothing else can pay for the minimum.
   */
  const oneLeaves = (xs: ReadonlyArray<T>, not: number): T[] | null => {
    const can = xs.filter((e, i) => i > 0 && i !== not && o.mayLeave?.(e) && !o.keepGroups.has(groupOf(e)) && spare(xs, e) >= e.sets);
    const extra = can.filter((e) => isExtra(xs, e));
    const gives = extra.length ? undefined : can.filter((e) => e.sets > 2).pop();
    if (gives) return xs.map((x) => (x === gives ? { ...x, sets: x.sets - 1 } : x));
    const goes = (extra.length ? extra : can).reduce<T | null>((a, b) => (a && a.sets < b.sets ? a : b), null);
    return goes && xs.filter((x) => x !== goes);
  };

  let out = trimmed.map((e) => ({ ...e }));

  // The time trim dropped a needed group's last exercise: bring it back, paid for with
  // spare sets, then with exercises of groups that keep their need without them.
  for (const [g, need] of Object.entries(needs)) {
    if (!(need > 0) || setsOf(out, g) > 0) continue;
    const back = planned.find((e) => groupOf(e) === g);
    if (!back) continue;
    const kept = new Set(out.map((e) => e.name));
    let next: T[] | null = planned
      .filter((e) => kept.has(e.name) || e === back)
      .map((e) => (e === back ? { ...e, sets: 2 } : out.find((x) => x.name === e.name)!));
    while (next && duration(next) > cap) {
      const cut: T[] | null = giveOne(next, next.findIndex((e) => e.name === back.name));
      if (cut) { next = cut; continue; }
      let d = -1;
      next.forEach((e, i) => {
        if (i > 0 && e.name !== back.name && !o.keepGroups.has(groupOf(e)) && spare(next!, e) >= e.sets) d = i;
      });
      next = d < 0 ? null : next.filter((_, i) => i !== d);
    }
    if (next) out = next;
  }

  // Sets, one at a time, to the group furthest below its need.
  const stuck = new Set<string>();
  for (;;) {
    let g = '';
    let low = 1;
    for (const [k, need] of Object.entries(needs)) {
      const share = need > 0 ? setsOf(out, k) / need : 1;
      if (!stuck.has(k) && share > 0 && share < low) { g = k; low = share; }
    }
    if (!g) return out;
    let at = -1;
    // Outside the focus, one set over an isolation lift's usual four when no other lift of the group has room.
    for (const extra of o.focusGives && !o.keepGroups.has(g) ? [0, 1] : [0]) {
      out.forEach((e, i) => {
        const max = (metaOf(e)?.tier ?? 2) === 1 || o.asMain?.(e) ? COMPOUND_MAX : ISOLATION_MAX + extra;
        if (groupOf(e) === g && e.sets < max && !o.isLocked(e) && (at < 0 || e.sets < out[at]!.sets)) at = i;
      });
      if (at >= 0) break;
    }
    if (at < 0) { stuck.add(g); continue; }
    let next: T[] | null = out.map((e, i) => (i === at ? { ...e, sets: e.sets + 1 } : e));
    const fits = (xs: ReadonlyArray<T>): boolean =>
      duration(xs) <= cap && (o.maxSets === null || total(xs) <= Math.max(o.maxSets, total(out)));
    const { name } = out[at]!;
    const atNow = (xs: ReadonlyArray<T>): number => xs.findIndex((e) => e.name === name);
    while (next && !fits(next)) next = giveOne(next, atNow(next)) ?? oneLeaves(next, atNow(next));
    if (next) out = next; else stuck.add(g);
  }
}
