// ══ TIME LEFT — "Plec in X minute" (dp_time_left_v1, founder 2026-12-22) ══
// Mid-workout the user says how many minutes he still has. The rest of the session is put
// in the order it matters this week and cut by the planner's own time trim, so what stays
// is a few exercises done properly. Logged sets are never touched. What is not done is
// simply not logged: the next days see the group short of its weekly minimum and bring it
// back, exactly as after a planned time trim. It is no refusal and no skip.

import { computeEstimatedDurationMin, personalPaceFactor, trimSessionToTimeBudget } from './scheduleAdapterAggregate';
import { keepLiveSlots } from './liveLeader';
import { sessionListUnderLimits } from './sessionLimits';
import { withoutTimeCut } from './timeCut';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { setsByWeekday, weeklyMinimums } from '../../engine/schedule/weeklyMevFloor.js';
import { gluteShare } from '../../engine/schedule/gluteCredit.js';
import { emphasizedGroups } from '../../engine/schedule/scheduleAdapter/focus.js';
import { useOnboardingStore } from '../stores/onboardingStore';
import { useWorkoutStore } from '../stores/workoutStore';
import { DB } from '../../db.js';
import type { PlannedExercise } from './engineWrappers';

export { SET_WORK_SEC } from './scheduleAdapterAggregate';

export const TIME_LEFT_CHOICES = [5, 10, 15, 20] as const;

type History = Readonly<Record<number, ReadonlyArray<{ engineName?: string }> | undefined>>;

export interface TimeLeftSession {
  list: readonly PlannedExercise[];
  history: History;
  dropped: Readonly<Record<number, unknown>>;
  /** The slot the screen is on: earlier ones left open were skipped by the user. */
  current: number;
  /** Seconds left of the rest already running: they pass before the next set. */
  restLeftSec?: number;
}

export interface TimeLeftWeek {
  /** Weekly minimum per group. */
  minimums: Readonly<Record<string, number>>;
  /** Sets done this week per group, today's included. */
  done: Readonly<Record<string, number>>;
  emphasized: ReadonlySet<string>;
  /** His real minutes for one estimated minute (>= 1). */
  pace: number;
}

export interface TimeLeftPlan {
  list: readonly PlannedExercise[];
  /** What is still to do, in session order. */
  stays: Array<{ name: string; sets: number; started: boolean }>;
  /** What is given up; `started` = only its remaining sets. */
  goes: Array<{ name: string; started: boolean }>;
  /** Something is shorter than it was planned. */
  changed: boolean;
}

const metaOf = (e: PlannedExercise): { muscle_target_primary?: string; tier?: number } | null =>
  getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string; tier?: number } | null;

// How much a slot matters now: how far its group is from the weekly minimum (1 = nothing
// done yet) weighs most, then a main lift and his focus, then one already under way.
const W_SHORT = 4;
const W_MAIN = 2;
const W_FOCUS = 2;
const W_STARTED = 1;

/** Slots ordered by what matters most this week. Each pick counts toward its group, so a
 *  second chest exercise waits for the back that has had nothing. */
function byImportance<T extends { row: PlannedExercise; started: boolean }>(open: T[], week: TimeLeftWeek): T[] {
  const done: Record<string, number> = { ...week.done };
  const left = [...open];
  const out: T[] = [];
  while (left.length > 0) {
    let best = 0;
    let top = -1;
    left.forEach(({ row, started }, i) => {
      const meta = metaOf(row);
      const g = meta?.muscle_target_primary ?? '';
      const min = week.minimums[g] ?? 0;
      const short = min > 0 ? Math.max(0, min - (done[g] ?? 0)) / min : 0;
      const score = W_SHORT * short + (meta?.tier === 1 ? W_MAIN : 0)
        + (week.emphasized.has(g) ? W_FOCUS : 0) + (started ? W_STARTED : 0);
      if (score > top) { top = score; best = i; }
    });
    const [picked] = left.splice(best, 1);
    out.push(picked!);
    const g = metaOf(picked!.row)?.muscle_target_primary ?? '';
    done[g] = (done[g] ?? 0) + picked!.row.sets;
  }
  return out;
}

/** The session as it was before the cut, under the limits (pain, refusals) set since. */
export function fullSession(list: readonly PlannedExercise[], history: History): readonly PlannedExercise[] {
  const full = list.map((e, i) => {
    const logged = history[i]?.length ?? 0;
    const was = withoutTimeCut(e);
    return was !== e && was.sets < logged ? { ...was, sets: logged } : was;
  });
  return keepLiveSlots(full, sessionListUnderLimits(full, history));
}

/** What the estimate counts and he does not do: it has a rest after every set and a walk to
 *  every exercise, but he does not rest after the last set and stands at one under way. */
const spareMin = (of: ReadonlyArray<{ id?: string; restSec: number }>, underWay: number | null): number =>
  (Math.min(...of.map((e) => e.restSec || 0)) + (of.some((e) => e.id === String(underWay)) ? 60 : 0)) / 60;

/** Minutes of the session still to do at the standard pace; null = nothing left. */
export function minutesLeft({ list, history, dropped, current }: TimeLeftSession): number | null {
  const logged = (i: number): number => history[i]?.length ?? 0;
  const open = list.flatMap((e, i) => ((i >= current || e.timeCutFrom !== undefined) && !dropped[i] && e.sets > logged(i)
    ? [{ id: String(i), sets: e.sets - logged(i), restSec: e.restSec }] : []));
  const minutes = computeEstimatedDurationMin(open);
  return minutes === null ? null : Math.max(0, minutes - spareMin(open, logged(current) > 0 ? current : null));
}

/** His real minutes for one estimated minute; null = too few workouts to know. */
export function ownPace(sessions: Parameters<typeof personalPaceFactor>[0] | undefined): number | null {
  const pace = personalPaceFactor(sessions ?? [], null, NaN);
  return Number.isNaN(pace) ? null : pace;
}

/** The session cut to the minutes left, from the plan as it was before any earlier cut. */
export function planTimeLeft(s: TimeLeftSession, week: TimeLeftWeek, minutes: number): TimeLeftPlan {
  const full = fullSession(s.list, s.history);
  const logged = (i: number): number => s.history[i]?.length ?? 0;
  const open = full.flatMap((e, i) => {
    const mine = i >= s.current || s.list[i]!.timeCutFrom !== undefined;
    const sets = e.sets - logged(i);
    return mine && !s.dropped[i] && sets > 0 ? [{ i, started: logged(i) > 0, row: { ...e, sets } }] : [];
  });
  const ranked = byImportance(open, week);
  const rows = ranked.map((o) => ({ ...o.row, id: String(o.i) }));
  const spare = (of: ReadonlyArray<{ id?: string; restSec: number }>): number => spareMin(of, logged(s.current) > 0 ? s.current : null);
  const cap = Math.max(0, minutes - (s.restLeftSec ?? 0) / 60) / Math.max(1, week.pace);
  const fit = (extra: number): typeof rows => trimSessionToTimeBudget(rows, 0, cap + extra, undefined, true, true) as typeof rows;
  // What is spared belongs to what stays, known only after a first cut.
  let kept = fit(spare(rows));
  const again = fit(spare(kept));
  if (spare(again) >= spare(kept)) kept = again;
  const keptSets = new Map(kept.map((e) => [Number(e.id), e.sets]));
  const plan: TimeLeftPlan = { list: full, stays: [], goes: [], changed: false };
  const list = full.slice();
  for (const { i, started, row } of open) {
    const sets = keptSets.get(i) ?? 0;
    if (sets > 0) plan.stays.push({ name: row.name, sets, started });
    else plan.goes.push({ name: row.name, started });
    if (sets === row.sets) continue;
    plan.changed = true;
    list[i] = { ...full[i]!, sets: logged(i) + sets, timeCutFrom: full[i]!.sets };
  }
  return { ...plan, list };
}

/** The session is running shortened. */
export const isTimeCut = (list: readonly PlannedExercise[] | null): boolean =>
  list?.some((e) => e.timeCutFrom !== undefined) ?? false;

/** The week so far, from the logs, today's session and the profile. */
export function weekForTimeLeft(s: Pick<TimeLeftSession, 'list' | 'history'>, now = new Date()): TimeLeftWeek {
  const { focusPreset, goal, age, experience } = useOnboardingStore.getState().data;
  const emphasized = emphasizedGroups(focusPreset) as Set<string>;
  const groupOf = (name: string): string | undefined =>
    (getExerciseMetadata(canonicalLoggedName(name)) as { muscle_target_primary?: string } | null)?.muscle_target_primary;
  const today = Object.entries(s.history).flatMap(([i, sets]) =>
    (sets ?? []).map((x) => ({ ex: x.engineName ?? s.list[Number(i)]?.engineName ?? '', ts: now.getTime() })));
  const rows = [...((DB.get('logs') as Array<{ ex: string; ts: number }> | null) ?? []), ...today];
  // "Before tomorrow" is the whole week so far.
  const dayIdx = (now.getDay() + 6) % 7;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const done: Record<string, number> = {};
  for (const day of Object.values(setsByWeekday(rows, tomorrow, dayIdx + 1, groupOf, emphasized.has('fese') ? undefined : gluteShare))) {
    for (const [g, n] of Object.entries(day)) done[g] = (done[g] ?? 0) + n;
  }
  const maintenanceDose = goal === 'mentenanta' && (Number(age) >= 60 || experience === 'incepator');
  return {
    minimums: weeklyMinimums({ maintenanceDose }),
    done,
    emphasized,
    pace: Math.max(1, personalPaceFactor(useWorkoutStore.getState().sessionsHistory ?? [], null)),
  };
}
