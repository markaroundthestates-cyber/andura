// ══ WEEK SETS — per muscle: done this week, and still planned (Progres card) ═════
// Both sides are the engine's own count: a set goes to the exercise's primary muscle.
// Done = its intra-week ledger; left = the days still ahead in the week the plan composed
// (weekSets), not the weekly budget, which the plan can land well over or under.

import { absDaysAhead, absSessionsBefore } from '../../engine/schedule/absDirect.js';
import { doneVolumeByGroupThisWeek } from '../../engine/schedule/intraWeekVolume.js';
import { BIG11_RO_TO_EN_MAP } from '../../engine/periodization/constants.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { useScheduleStore } from '../stores/scheduleStore';
import { useWorkoutStore } from '../stores/workoutStore';
import { getTodayWorkout, getWorkoutForDay } from './engineWrappers';
import { weekStartMsAt } from './scheduleAdapterAggregate.builder';

/** Big-11 RO group → sets. */
export type GroupSets = Record<string, number>;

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
 * Sets the plan still gives this week, per muscle. Shares the Coach tab's plan cache: ready at
 * once when nothing changed since, else it composes the week. Null when there is no plan to read.
 */
export async function loadWeekLeft(now: number = Date.now()): Promise<GroupSets | null> {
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
  if (!plan) return expected ? null : {};
  if (!plan.weekSets) return null;
  const out: GroupSets = {};
  for (const [ro, perDay] of Object.entries(plan.weekSets)) {
    let ahead = Object.keys(perDay).map(Number).filter((d) => d >= from);
    if (ro === 'core') {
      const { count, lastTs } = absSessionsBefore(useWorkoutStore.getState().sessionsHistory, weekStartMsAt(now), now, getExerciseMetadata);
      ahead = absDaysAhead({ days: ahead, daysPerWeek: days.filter((k) => k === 'training').length, count, lastTs, today, nowMs: now });
    }
    const left = ahead.reduce((n, d) => n + (perDay[d] ?? 0), 0);
    if (left > 0) out[ro] = left;
  }
  return out;
}

/** The muscles with sets done or planned, in the order the recovery map lists them. */
export function weekSetsRows(done: GroupSets, left: GroupSets): WeekSetsRow[] {
  return Object.keys(BIG11_RO_TO_EN_MAP)
    .map((group) => ({ group, done: done[group] ?? 0, left: left[group] ?? 0 }))
    .filter((r) => r.done + r.left > 0);
}
