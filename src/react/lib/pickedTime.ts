// ══ PICKED TIME (dp_picked_time_rotates_v1, founder 2026-12-23) ══
// He picked 30, 45, 60 or 90 minutes and the whole day does not fit: fewer lifts with real sets,
// inside those minutes. What stays out goes first at the next session that can train it, read from
// the logs, so nothing has to be remembered and what he really did is what counts. Sets never go
// over the planned ones: a short day is not made up by a heavier one. No minutes picked = this
// file is not reached. Pure, except pickedMinutes, which reads the pick.

import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useWorkoutStore } from '../stores/workoutStore';

interface Row { name: string; engineName?: string; sets: number }

/** Real working sets of a lift; 2 only when 3 do not fit. Never fewer. */
const REAL_SETS = 3;
const FEWEST_SETS = 2;
const UPPER = ['piept', 'spate', 'umeri', 'biceps', 'triceps', 'antebrate'];
const LOWER = ['picioare-quads', 'picioare-hamstrings', 'fese', 'gambe'];
const LARGE = new Set(['piept', 'spate', 'umeri', 'picioare-quads', 'picioare-hamstrings', 'fese']);
const HISTORY_MS = 21 * 86400000;

const groupOfName = (name: string): string =>
  (getExerciseMetadata(name) as { muscle_target_primary?: string } | null)?.muscle_target_primary ?? '';
const groupOf = (e: Row): string => groupOfName(e.engineName ?? e.name);
const dayOf = (ms: number): string => new Date(ms).toDateString();

/**
 * The minutes he picked for `date`, or null. A pick belongs to the day it was made (or to the
 * session under way that started on it): yesterday's never shortens today, today's never the
 * other days of the week.
 */
export function pickedMinutes(date: Date = new Date()): number | null {
  const { sessionTimeBudgetMin: min, sessionTimeBudgetAt: at, sessionStart } = useWorkoutStore.getState();
  if (typeof min !== 'number' || !Number.isFinite(min) || min <= 0) return null;
  if (typeof at !== 'number' || !isEnabled('dp_time_pick_one_day_v1')) return min;
  const running = sessionStart !== null && dayOf(at) === dayOf(sessionStart) && dayOf(date.getTime()) === dayOf(Date.now());
  return running || dayOf(at) === dayOf(date.getTime()) ? min : null;
}

/** The time screen opens on a pick from another day: it is gone. */
export function dropOldPick(): void {
  if (useWorkoutStore.getState().sessionTimeBudgetMin !== null && pickedMinutes() === null) {
    useWorkoutStore.getState().setSessionTimeBudgetMin(null);
  }
}

/**
 * Training days since each group was last trained, counting only days of its half of the body:
 * a leg day is no chance for the biceps. On a full-body day (`today` has both halves) every day was one.
 * 0 = trained on the last such day.
 */
export function daysWithout(rows: ReadonlyArray<{ ex: string; ts: number }>, now: number, today: ReadonlyArray<string>): (group: string) => number {
  const days = new Map<string, { at: number; groups: Set<string> }>();
  for (const r of rows) {
    if (!(r?.ts > now - HISTORY_MS) || r.ts > now) continue;
    const day = days.get(dayOf(r.ts)) ?? { at: r.ts, groups: new Set<string>() };
    const g = groupOfName(canonicalLoggedName(r.ex));
    if (g) day.groups.add(g);
    days.set(dayOf(r.ts), day);
  }
  const wholeBody = [UPPER, LOWER].every((h) => h.some((g) => today.includes(g)));
  const past = [...days.values()].sort((a, b) => b.at - a.at);
  return (group) => {
    const half = [UPPER, LOWER].find((h) => h.includes(group));
    if (!half) return 0;
    const chances = past.filter((d) => wholeBody || half.some((g) => d.groups.has(g)));
    const last = chances.findIndex((d) => d.groups.has(group));
    return last < 0 ? chances.length : last;
  };
}

/** Direct sets per group since Monday, or only today's. */
export function setsDone(rows: ReadonlyArray<{ ex: string; ts: number }>, now: Date, since: 'monday' | 'today'): Record<string, number> {
  const back = since === 'today' ? 0 : (now.getDay() + 6) % 7;
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime();
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (!(r?.ts >= from) || r.ts > now.getTime()) continue;
    const g = groupOfName(canonicalLoggedName(r.ex));
    out[g] = (out[g] ?? 0) + 1;
  }
  return out;
}

export interface GroupOrder {
  /** Training days since the group was last trained. */
  without: (group: string) => number;
  isFocus: (group: string) => boolean;
  /** Weekly minimum; 0 = none, such a group goes last. */
  minimums: Readonly<Record<string, number>>;
  /** Sets done this week. */
  done: Readonly<Record<string, number>>;
}

/** Groups of the day, the one that must stay first. One focus group always leads. */
export function groupsByTurn(groups: ReadonlyArray<string>, o: GroupOrder): string[] {
  const short = (g: string): number => 1 - Math.min(1, (o.done[g] ?? 0) / (o.minimums[g] || 1));
  const keys = (g: string): number[] => [
    o.minimums[g] ? 1 : 0, o.without(g), o.isFocus(g) ? 1 : 0, LARGE.has(g) ? 1 : 0, short(g),
  ];
  const out = [...groups].sort((a, b) => {
    const [x, y] = [keys(a), keys(b)];
    const i = x.findIndex((v, k) => v !== y[k]);
    return i < 0 ? 0 : y[i]! - x[i]!;
  });
  const lead = out.find((g) => o.isFocus(g));
  return lead ? [lead, ...out.filter((g) => g !== lead)] : out;
}

/**
 * The day inside `capMin`: one lift for each group in turn, then second lifts, then the sets that
 * still fit, up to the planned ones. Order of the plan kept; at least one lift stays.
 */
export function fitPickedTime<T extends Row>(
  list: ReadonlyArray<T>,
  { turn, duration, capMin }: { turn: ReadonlyArray<string>; duration: (xs: ReadonlyArray<T>) => number; capMin: number },
): T[] {
  const sets = new Map<number, number>();
  const day = (): T[] => list.flatMap((e, i) => (sets.has(i) ? [{ ...e, sets: sets.get(i)! }] : []));
  const fits = (): boolean => duration(day()) <= capMin;
  const rows = turn.map((g) => list.flatMap((e, i) => (groupOf(e) === g ? [i] : [])));
  const order = [...rows.flatMap((r) => r.slice(0, 1)), ...rows.flatMap((r) => r.slice(1))];
  for (const i of order) {
    const planned = list[i]!.sets;
    for (const n of new Set([Math.min(planned, REAL_SETS), Math.min(planned, FEWEST_SETS)])) {
      sets.set(i, n);
      if (fits() || sets.size === 1 && n <= FEWEST_SETS) break;
      sets.delete(i);
    }
  }
  for (let more = true; more;) {
    more = false;
    for (const i of order) {
      const n = sets.get(i);
      if (n === undefined || n >= list[i]!.sets) continue;
      sets.set(i, n + 1);
      if (fits()) more = true; else sets.set(i, n);
    }
  }
  return day();
}

/** Groups with a weekly minimum that got nothing today, a first session of the day included; the plan's order. */
export function leftForNextTime(
  planned: ReadonlyArray<Row>, day: ReadonlyArray<Row>, minimums: Readonly<Record<string, number>>, doneToday: Readonly<Record<string, number>>,
): string[] {
  const kept = new Set([...day.map(groupOf), ...Object.keys(doneToday)]);
  return [...new Set(planned.map(groupOf))].filter((g) => (minimums[g] ?? 0) > 0 && !kept.has(g));
}
