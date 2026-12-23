// ══ PICKED TIME (dp_picked_time_rotates_v1, founder 2026-12-23) ══
// He picked 30, 45, 60 or 90 minutes and the whole day does not fit: fewer lifts with real sets,
// inside those minutes. What stays out goes first at the next session that can train it, read from
// the logs, so nothing has to be remembered and what he really did is what counts. Sets never go
// over the planned ones: a short day is not made up by a heavier one. No minutes picked = this
// file is not reached. Pure, except the readers of the pick and of the weekday setting.
// dp_time_per_day_v1 (founder 2026-12-23, idea 154): the usual minutes of a weekday (Settings > Profile)
// are the pick of that day until he picks something else for today, "no limit" included.

import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { gluteShare } from '../../engine/schedule/gluteCredit.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useOnboardingStore } from '../stores/onboardingStore';
import type { UsualMinutes } from '../stores/onboardingStore';
import { useScheduleStore } from '../stores/scheduleStore';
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

export const TIME_CHOICES = [30, 45, 60, 90] as const;
/** Monday first, as the calendar. Letters, not 0-6: RTDB turns number keys into a list. */
export const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
/** "No limit" picked for today on a day that has usual minutes. */
const NO_LIMIT_TODAY = 0;

/**
 * What he picked for `date` on the time screen, or null. A pick belongs to the day it was made (or to
 * the session under way that started on it): yesterday's never shortens today, today's never the
 * other days of the week.
 */
function dayPick(date: Date): number | null {
  const { sessionTimeBudgetMin: min, sessionTimeBudgetAt: at, sessionStart } = useWorkoutStore.getState();
  if (typeof min !== 'number' || !Number.isFinite(min) || min < 0) return null;
  if (typeof at !== 'number' || !isEnabled('dp_time_pick_one_day_v1')) return min;
  const running = sessionStart !== null && dayOf(at) === dayOf(sessionStart) && dayOf(date.getTime()) === dayOf(Date.now());
  return running || dayOf(at) === dayOf(date.getTime()) ? min : null;
}

/** The usual minutes of a weekday (Monday = 0), or null: none set, or no training day this week. */
function usualOf(dayIdx: number): number | null {
  if (!isEnabled('dp_time_per_day_v1')) return null;
  const min = useOnboardingStore.getState().data.usualMinutes?.[WEEKDAY_KEYS[dayIdx]!];
  if (typeof min !== 'number' || !(min > 0)) return null;
  return useScheduleStore.getState().days[dayIdx] === 'training' ? min : null;
}

/** A session that runs past midnight keeps the minutes of the day it started on. */
function usualMinutes(date: Date): number | null {
  const { sessionStart } = useWorkoutStore.getState();
  const from = sessionStart !== null && dayOf(date.getTime()) === dayOf(Date.now()) ? new Date(sessionStart) : date;
  return usualOf((from.getDay() + 6) % 7);
}

/** Does any training day of the week have usual minutes? */
export const hasUsualMinutes = (): boolean => WEEKDAY_KEYS.some((_, i) => usualOf(i) !== null);

/** The minutes `date` is built for, or null = no limit: today's pick, else the weekday's usual ones. */
export function pickedMinutes(date: Date = new Date()): number | null {
  const pick = dayPick(date);
  return pick === null ? usualMinutes(date) : pick === NO_LIMIT_TODAY ? null : pick;
}

/** A tap on the time screen; null = no limit, also over the weekday's usual minutes. */
export function pickToday(min: number | null): void {
  useWorkoutStore.getState().setSessionTimeBudgetMin(min ?? (usualMinutes(new Date()) === null ? null : NO_LIMIT_TODAY));
}

/** The setting with one weekday changed; null = no limit. Nothing left = null. */
export function withUsualMinutes(all: UsualMinutes | null | undefined, dayIdx: number, min: number | null): UsualMinutes | null {
  const { [WEEKDAY_KEYS[dayIdx]!]: _was, ...rest } = all ?? {};
  const next: UsualMinutes = min === null ? rest : { ...rest, [WEEKDAY_KEYS[dayIdx]!]: min };
  return Object.keys(next).length > 0 ? next : null;
}

/** The time screen opens on a pick from another day: it is gone. */
export function dropOldPick(): void {
  if (useWorkoutStore.getState().sessionTimeBudgetMin !== null && dayPick(new Date()) === null) {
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

/**
 * dp_time_per_day_v1 - sets each group needs on `today` for the week to reach its minimum, given what the
 * other days really hold: a day with sets logged counts those, any other day its plan inside its own
 * minutes. A longer day takes over what a shorter one cannot hold.
 */
export function needsBesideWeek(
  { minimums, logged, planned, today }: {
    minimums: Readonly<Record<string, number>>;
    logged: Readonly<Record<number, Record<string, number>>>;
    planned: Readonly<Record<number, ReadonlyArray<Row>>>;
    today: number;
  },
): Record<string, number> {
  const out: Record<string, number> = {};
  const sets = (d: number, g: string): number => logged[d]?.[g] ?? (logged[d] || d === today ? 0
    : (planned[d] ?? []).reduce((n, e) => n + (groupOf(e) === g ? e.sets : g === 'fese' ? e.sets * gluteShare(e.engineName ?? e.name) : 0), 0));
  for (const [g, min] of Object.entries(minimums)) {
    const left = Math.ceil(WEEKDAY_KEYS.reduce((n, _, d) => n - sets(d, g), min));
    if (left > 0) out[g] = left;
  }
  return out;
}

/** Groups with a weekly minimum that got nothing today, a first session of the day included; the plan's order. */
export function leftForNextTime(
  planned: ReadonlyArray<Row>, day: ReadonlyArray<Row>, minimums: Readonly<Record<string, number>>, doneToday: Readonly<Record<string, number>>,
): string[] {
  const kept = new Set([...day.map(groupOf), ...Object.keys(doneToday)]);
  return [...new Set(planned.map(groupOf))].filter((g) => (minimums[g] ?? 0) > 0 && !kept.has(g));
}
