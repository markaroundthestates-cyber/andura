// ══ WEEK SETS — per muscle: done this week, and still planned (Progres card) ═════
// Both sides are the engine's own count: a set goes to the exercise's primary muscle.
// Done = its intra-week ledger; left = the days still ahead in the week the plan composed
// (weekSets), not the weekly budget, which the plan can land well over or under.

import { absDaysAhead, absSessionsBefore } from '../../engine/schedule/absDirect.js';
import { doneVolumeByGroupThisWeek } from '../../engine/schedule/intraWeekVolume.js';
import { weeklyMinimums } from '../../engine/schedule/weeklyMevFloor.js';
import { BIG11_RO_TO_EN_MAP } from '../../engine/periodization/constants.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { useScheduleStore } from '../stores/scheduleStore';
import { useWorkoutStore } from '../stores/workoutStore';
import { getTodayWorkout, getWorkoutForDay } from './engineWrappers';
import { weekStartMsAt } from './scheduleAdapterAggregate.builder';

/** Big-11 RO group → sets. */
export type GroupSets = Record<string, number>;

export interface WeekPlanSets {
  /** Sets on the days still ahead. */
  left: GroupSets;
  /** Sets that make the muscle's week done, skipped days included. */
  goal: GroupSets;
}

export interface WeekSetsRow {
  group: string;
  done: number;
  left: number;
}

const weekday = (now: number): number => (new Date(now).getDay() + 6) % 7;

export function readWeekDone(now: number = Date.now()): GroupSets {
  const done = doneVolumeByGroupThisWeek(useWorkoutStore.getState().sessionsHistory, weekStartMsAt(now), now, {
    secondaryCredit: 0,
  }) as GroupSets;
  const out: GroupSets = {};
  for (const [ro, en] of Object.entries(BIG11_RO_TO_EN_MAP as Record<string, string>)) {
    if (done[en]) out[ro] = done[en];
  }
  return out;
}

/** A training day still ahead this week, today included. */
export function weekHasDaysLeft(now: number = Date.now()): boolean {
  return useScheduleStore.getState().days.some((kind, d) => kind === 'training' && d >= weekday(now));
}

/**
 * What the week meant to give a muscle, or the engine's weekly minimum when that is less: a
 * beginner's arms are planned under it, and a day already done is laid out again a set or two off.
 */
function weekGoal(weekSets: Record<string, Record<number, number>>): GroupSets {
  const minimums = weeklyMinimums() as GroupSets;
  const out: GroupSets = {};
  for (const [ro, perDay] of Object.entries(weekSets)) {
    const meant = Object.values(perDay).reduce((n, s) => n + s, 0);
    if (meant > 0) out[ro] = Math.min(meant, minimums[ro] ?? meant);
  }
  return out;
}

/**
 * Sets the plan still gives this week, per muscle, and each muscle's goal. Shares the Coach
 * tab's plan cache: ready at once when nothing changed since, else it composes the week. Null when
 * there is no plan to read.
 */
export async function loadWeekPlan(now: number = Date.now()): Promise<WeekPlanSets | null> {
  const today = weekday(now);
  const { days } = useScheduleStore.getState();
  let plan = await getTodayWorkout();
  let from = today;
  let expected = days[today] === 'training';
  // Trained today: the plan is now a second session. It counts only as the rest of an unfinished one.
  const second = plan?.coachAdaptations?.find((a) => a.kind === 'second-session');
  if (second && second.cause !== 'finish') {
    plan = null;
    from = today + 1;
    expected = false;
  }
  // No plan of its own today (rest day, or done): the next training day carries the same week.
  for (let d = today + 1; d < 7 && !plan; d++) {
    if (days[d] !== 'training') continue;
    expected = true;
    plan = await getWorkoutForDay(d);
  }
  if (!plan && expected) return null;
  // Nothing ahead: the last training day still tells what the week meant to give.
  if (!plan) {
    const last = days.lastIndexOf('training');
    plan = last >= 0 ? await getWorkoutForDay(last) : null;
    from = 7;
  }
  if (!plan?.weekSets) return from === 7 ? { left: {}, goal: {} } : null;
  const left: GroupSets = {};
  for (const [ro, perDay] of Object.entries(plan.weekSets)) {
    let ahead = Object.keys(perDay).map(Number).filter((d) => d >= from);
    if (ro === 'core') {
      const { count, lastTs } = absSessionsBefore(useWorkoutStore.getState().sessionsHistory, weekStartMsAt(now), now, getExerciseMetadata);
      ahead = absDaysAhead({ days: ahead, daysPerWeek: days.filter((k) => k === 'training').length, count, lastTs, today, nowMs: now });
    }
    const sets = ahead.reduce((n, d) => n + (perDay[d] ?? 0), 0);
    if (sets > 0) left[ro] = sets;
  }
  return { left, goal: weekGoal(plan.weekSets) };
}

/** The muscles with sets done or planned, in the order the recovery map lists them. */
export function weekSetsRows(done: GroupSets, left: GroupSets): WeekSetsRow[] {
  return Object.keys(BIG11_RO_TO_EN_MAP)
    .map((group) => ({ group, done: done[group] ?? 0, left: left[group] ?? 0 }))
    .filter((r) => r.done + r.left > 0);
}
