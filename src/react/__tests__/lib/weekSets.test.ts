// The Progres "sets this week" numbers against the engine: done = its intra-week ledger,
// left = what the days still ahead really hold.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../../../db.js';
import { getTodayWorkout, getWorkoutForDay } from '../../lib/engineWrappers';
import { loadWeekPlan, readWeekDone, weekHasDaysLeft, weekSetsRows } from '../../lib/weekSets';
import { doneVolumeByGroupThisWeek } from '../../../engine/schedule/intraWeekVolume.js';
import { commitCalendarEdit, getDailyWorkout } from '../../../engine/schedule/scheduleAdapter.js';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { defaultWeekForFrequency, useScheduleStore } from '../../stores/scheduleStore';
import { useWorkoutStore } from '../../stores/workoutStore';

vi.mock('../../../engine/schedule/scheduleAdapter.js', async (original) => {
  const real = await original<typeof import('../../../engine/schedule/scheduleAdapter.js')>();
  return { ...real, getDailyWorkout: vi.fn(real.getDailyWorkout) };
});

const MONDAY = new Date('2026-10-05T00:00:00').getTime();
const at = (day: number, hour: number): number => MONDAY + (day * 24 + hour) * 3600_000;

/** Does the day's plan as written, one hour long; `keep` = only its first exercises. */
async function train(day: number, keep = 99, options = {}): Promise<void> {
  vi.setSystemTime(at(day, 18));
  const plan = (await getTodayWorkout(options))!;
  const exercises = plan.exercises.slice(0, keep).map((e, i) => ({
    exerciseId: e.id, exerciseName: e.name, engineName: e.engineName!, totalVolume: 1, peakOneRM: 1,
    sets: Array.from({ length: e.sets }, (_, k) => ({ kg: e.targetKg || 10, reps: e.targetReps, rating: 'potrivit' as const, timestamp: at(day, 18) + (i * 8 + k * 2) * 60_000 })),
  }));
  const ts = at(day, 19);
  useWorkoutStore.setState((s) => ({ sessionsHistory: [...s.sessionsHistory, { title: 'Workout', meta: '', ts, exercises }] }) as never);
  DB.set('logs', exercises.flatMap((e) => e.sets.map((x, k) => ({ ex: e.engineName, w: x.kg, kg: x.kg, reps: String(x.reps), set: k + 1, sets: 1, rpe: 7.5, ts: x.timestamp, session: ts, date: '2026-10-05' }))));
  vi.setSystemTime(at(day, 21));
}

const loadLeft = async () => (await loadWeekPlan())?.left;

const byGroup = (plans: Array<Awaited<ReturnType<typeof getWorkoutForDay>>>): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const e of plans.flatMap((p) => p?.exercises ?? [])) {
    const g = getExerciseMetadata(e.engineName ?? e.name).muscle_target_primary as string;
    out[g] = (out[g] ?? 0) + e.sets;
  }
  return out;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(0, 9));
  localStorage.clear();
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null, sessionTimeBudgetMin: null } as never);
  useOnboardingStore.setState({
    data: { age: 38, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 82, height: 178, trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null, absMode: 'off' } as never,
    completed: true,
  });
  useScheduleStore.setState({ days: defaultWeekForFrequency('4') }); // Mon Tue Thu Fri
});
afterEach(() => vi.useRealTimers());

describe('week sets', () => {
  it('a new week: nothing done, and what is left is the whole planned week', async () => {
    const left = await loadLeft();
    expect(readWeekDone()).toEqual({});
    expect(left).toEqual(byGroup(await Promise.all([0, 1, 3, 4].map(getWorkoutForDay))));
    expect(left!.piept).toBeGreaterThanOrEqual(8);
  });

  it('after Monday: done is the ledger the planner reads, left is Tuesday, Thursday and Friday', async () => {
    await train(0);
    const history = useWorkoutStore.getState().sessionsHistory;
    const ledger = doneVolumeByGroupThisWeek(history as never, MONDAY, Date.now(), { secondaryCredit: 0 });
    const done = readWeekDone();
    expect(done).toMatchObject({ piept: ledger.chest, spate: ledger.back, umeri: ledger.shoulders });
    expect(Object.values(done).reduce((a, b) => a + b, 0))
      .toBe(history[0]!.exercises!.reduce((n, e) => n + e.sets.length, 0));
    // The optional second session tonight is no part of the week.
    expect((await getTodayWorkout())?.exercises.length).toBeGreaterThan(0);
    // The planner lays out the other days as of midnight, a day's own preview as of this hour: a
    // muscle still recovering can differ by a couple of sets.
    const left = (await loadLeft())!;
    const ahead = byGroup(await Promise.all([1, 3, 4].map(getWorkoutForDay)));
    expect(Object.keys(left).sort()).toEqual(Object.keys(ahead).sort());
    for (const g of Object.keys(ahead)) expect(Math.abs(left[g]! - ahead[g]!), g).toBeLessThanOrEqual(2);
  });

  it('a session stopped early: the rest of today is still to do', async () => {
    await train(0, 1);
    const plan = await getTodayWorkout();
    expect(plan?.coachAdaptations).toContainEqual({ kind: 'second-session', cause: 'finish' });
    expect(await loadLeft()).toEqual(byGroup([plan, ...await Promise.all([1, 3, 4].map(getWorkoutForDay))]));
  });

  // dp_other_group_relay_v1: the card said 11 back sets left, Friday had 6.
  it('another group on Thursday: its workout is on Friday, counted once', async () => {
    for (const day of [0, 1]) await train(day);
    await train(3, 99, { differentMuscle: true, differentMuscleCluster: 'legs' });
    const friday = await getWorkoutForDay(4);
    expect(friday!.sessionType).toBe('UPPER');
    const left = await loadLeft();
    expect(left).toEqual(byGroup([friday]));
  });

  it('a rest day has no plan of its own: the days ahead still count', async () => {
    commitCalendarEdit(useScheduleStore.getState().days.map((k, i) => ({ day: (['L', 'M', 'M2', 'J', 'V', 'S', 'D'] as const)[i]!, active: k === 'training' })));
    vi.setSystemTime(at(2, 10));
    expect(await getTodayWorkout()).toBeNull();
    expect(await loadLeft()).toEqual(byGroup(await Promise.all([3, 4].map(getWorkoutForDay))));
    vi.setSystemTime(at(6, 10));
    expect(weekHasDaysLeft()).toBe(false);
    expect(await loadLeft()).toEqual({});
  });

  it('the goal is what the week meant to give, or the weekly minimum when that is less', async () => {
    for (const day of [0, 1, 3, 4]) await train(day);
    vi.setSystemTime(at(6, 10));
    const done = readWeekDone();
    const { left, goal } = (await loadWeekPlan())!;
    expect(left).toEqual({});
    expect(goal).toMatchObject({ piept: 8, spate: 10 });
    for (const g of ['piept', 'spate', 'umeri', 'picioare-quads']) expect(done[g], g).toBeGreaterThanOrEqual(goal[g]!);
  });

  it('days skipped: the goal does not shrink to what was done', async () => {
    await train(0);
    const done = readWeekDone();
    vi.setSystemTime(at(6, 10));
    const { left, goal } = (await loadWeekPlan())!;
    expect(left).toEqual({});
    expect(done.piept).toBeGreaterThan(0);
    expect(goal.piept).toBe(8);
    expect(done.piept).toBeLessThan(goal.piept!);
  });

  describe('usual minutes on some days only (dp_time_per_day_v1)', () => {
    beforeEach(() => {
      useOnboardingStore.setState((s) => ({ data: { ...s.data, age: 31, frequency: '5', experience: 'avansat', weight: 84, usualMinutes: { mon: 60, wed: 30, sat: 45 } } }) as never);
      useScheduleStore.setState({ days: ['training', 'training', 'training', 'rest', 'training', 'training', 'rest'] });
    });

    it('a day without a limit does not promise whole workouts on the short ones', async () => {
      vi.setSystemTime(at(1, 9)); // Tuesday, Monday skipped
      const { left, goal } = (await loadWeekPlan())!;
      expect(left).toEqual(byGroup(await Promise.all([1, 2, 4, 5].map(getWorkoutForDay))));
      const week = (sets: Record<string, number>): number => Object.values(sets).reduce((a, b) => a + b, 0);
      const whole = Object.values((await getTodayWorkout())!.weekSets!)
        .reduce((n, perDay) => n + [1, 2, 4, 5].reduce((m, d) => m + (perDay[d] ?? 0), 0), 0);
      expect(week(left)).toBeLessThan(whole);
      for (const [g, n] of Object.entries(goal)) expect(n, g).toBeGreaterThan(0);
    });

    it('a short day counts what it gives inside its own minutes', async () => {
      vi.setSystemTime(at(2, 9)); // Wednesday, 30 minutes
      expect((await loadWeekPlan())!.left).toEqual(byGroup(await Promise.all([2, 4, 5].map(getWorkoutForDay))));
    });

    it('opened again with nothing changed, no day is composed again', async () => {
      vi.setSystemTime(at(1, 9));
      await loadWeekPlan(); // the first plan ever writes what it learnt: one more after it
      const first = await loadWeekPlan();
      vi.mocked(getDailyWorkout).mockClear();
      expect(await loadWeekPlan()).toEqual(first);
      expect(getDailyWorkout).not.toHaveBeenCalled();
    });
  });

  /** Lifts done on a day of this week, in the history and in the log. */
  const did = (day: number, lifts: Record<string, number>): void => {
    const ts = at(day, 19);
    const exercises = Object.entries(lifts).map(([name, n]) => ({ exerciseId: name, exerciseName: name, engineName: name, totalVolume: 1, peakOneRM: 1,
      sets: Array.from({ length: n }, () => ({ kg: 20, reps: 10, rating: 'potrivit' as const, timestamp: ts })) }));
    useWorkoutStore.setState((s) => ({ sessionsHistory: [...s.sessionsHistory, { title: 'Workout', meta: '', ts, exercises }] }) as never);
    DB.set('logs', [...exercises.flatMap((e) => e.sets.map((x, k) => ({ ex: e.engineName, w: x.kg, kg: x.kg, reps: '10', set: k + 1, sets: 1, rpe: 7.5, ts, session: ts, date: '2026-10-05' }))), ...((DB.get('logs') ?? []) as object[])]);
  };

  // Founder, Sunday 27 December: pull and push from Monday to Thursday, 2 + 2 calf sets on his only leg day.
  it('the ceiling counts the days before as he trained them, not as leg days laid out again', async () => {
    useOnboardingStore.setState((s) => ({ data: { ...s.data, frequency: '5' } }) as never);
    useScheduleStore.setState({ days: ['training', 'training', 'training', 'training', 'rest', 'rest', 'training'] });
    const pull = { 'Lat Pulldown': 4, 'T-Bar Row Machine': 3, 'Cable Bicep Curl': 4 };
    const push = { 'Incline DB Press': 4, 'Pec Deck / Machine Fly': 3, 'Machine Shoulder Press': 3, 'DB Lateral Raise': 2, 'Cable Triceps Pushdown Rope': 3 };
    [pull, push, pull, push].forEach((lifts, day) => did(day, lifts));
    vi.setSystemTime(at(6, 9));
    const sunday = await getTodayWorkout();
    expect(byGroup([sunday]).gambe).toBe(8);
    const { left, goal } = (await loadWeekPlan())!;
    expect([left.gambe, goal.gambe]).toEqual([8, 8]);
  });

  it('the ceiling counts a leg workout on a rest day too: Friday squats 2 sets, not 3', async () => {
    useScheduleStore.setState({ days: ['training', 'training', 'rest', 'training', 'training', 'rest', 'rest'] });
    did(2, { 'Leg Curl': 8, 'Leg Extension': 10, 'Standing Calf Raise Machine': 8 });
    vi.setSystemTime(at(4, 9));
    const friday = await getTodayWorkout();
    expect(friday!.exercises.find((e) => e.engineName === 'Hack Squat Machine')?.sets).toBe(2);
  });

  it('sets already done cannot be taken back: after ten side raises on Wednesday, Thursday has 8 shoulder sets, not 9', async () => {
    useOnboardingStore.setState((s) => ({ data: { ...s.data, experience: 'avansat', focusPreset: 'shoulders' } }) as never);
    did(2, { 'DB Lateral Raise': 10 });
    vi.setSystemTime(at(3, 9));
    expect(byGroup([await getTodayWorkout()]).umeri).toBe(8);
  });

  it('last week does not count, and a muscle with nothing done or planned has no row', () => {
    useWorkoutStore.setState({ sessionsHistory: [{ title: 'W', meta: '', ts: at(-1, 18), exercises: [{ exerciseName: 'Lat Pulldown', sets: [{ kg: 50, reps: 10 }] }] }] } as never);
    expect(readWeekDone()).toEqual({});
    expect(weekSetsRows({ piept: 6 }, { piept: 4, spate: 12 })).toEqual([
      { group: 'piept', done: 6, left: 4 },
      { group: 'spate', done: 0, left: 12 },
    ]);
  });
});
