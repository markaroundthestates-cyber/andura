// dp_time_left_v1 — "Plec in X minute": what stays, what goes, and what the cut never touches.

import { beforeEach, describe, expect, it } from 'vitest';
import type { PlannedExercise } from '../../lib/engineWrappers';
import { fullSession, isTimeCut, planTimeLeft, weekForTimeLeft, type TimeLeftWeek } from '../../lib/timeLeft';
import { keepTimeCut, sessionPosition } from '../../lib/timeCut';
import { followLeaderSwaps, hostSwaps, keepLiveSlots } from '../../lib/liveLeader';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { partnerNowMove } from '../../lib/liveOrder';
import { timeLeftLines } from '../../routes/screens/antrenor/workout/useTimeLeft';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { weeklyMinimums } from '../../../engine/schedule/weeklyMevFloor.js';
import { DB } from '../../../db.js';
import { setLocale } from '../../../i18n/index.js';

const row = (engineName: string, sets: number, restSec: number): PlannedExercise =>
  ({ id: engineName, name: engineName, engineName, sets, restSec, targetKg: 40, targetReps: 10 });

const BENCH = 'Flat Barbell Bench';
const PULLDOWN = 'Wide-Grip Lat Pulldown';
const LEGS = 'Leg Press';
const CURL = 'Cable Curl';
const PUSHDOWN = 'Tricep Pushdown';
const SESSION = [row(BENCH, 4, 180), row(CURL, 3, 60), row(PUSHDOWN, 3, 60), row(PULLDOWN, 3, 120), row(LEGS, 3, 150)];

// Wednesday: chest and arms had their week, the back is short, the legs had nothing.
const week = (over: Partial<TimeLeftWeek> = {}): TimeLeftWeek => ({
  minimums: weeklyMinimums({}),
  done: { piept: 12, spate: 4, biceps: 10, triceps: 10 },
  emphasized: new Set(),
  pace: 1,
  ...over,
});
const sets = (n: number): Array<{ engineName: string }> => Array.from({ length: n }, () => ({ engineName: BENCH }));
const at = (list: readonly PlannedExercise[], history: Record<number, Array<{ engineName: string }>> = {}, current = 0) =>
  ({ list, history, dropped: {}, current });
const setsOf = (list: readonly PlannedExercise[]): number[] => list.map((e) => e.sets);

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  useWorkoutStore.setState({ sessionsHistory: [] });
});

describe('planTimeLeft', () => {
  it('keeps the groups still short this week, drops the ones that had theirs', () => {
    const p = planTimeLeft(at(SESSION, { 0: sets(4) }, 1), week(), 20);
    expect(p.stays.map((e) => e.name)).toEqual([PULLDOWN, LEGS]);
    expect(p.goes.map((e) => e.name)).toEqual([CURL, PUSHDOWN]);
    expect(p.list[0]).toEqual(SESSION[0]);
    expect(p.list[1]).toMatchObject({ sets: 0, timeCutFrom: 3 });
  });

  it('only one exercise fits: the most important one, done properly', () => {
    const p = planTimeLeft(at(SESSION, { 0: sets(4) }, 1), week(), 10);
    expect(p.stays).toHaveLength(1);
    expect(p.stays[0]).toMatchObject({ name: LEGS });
    expect(p.stays[0]!.sets).toBeGreaterThanOrEqual(2);
    expect(timeLeftLines(p)[0]).toBe('Incape un singur exercitiu, asa ca il pastrez pe cel mai important.');
  });

  it('never leaves nothing, not even at a slow pace', () => {
    const p = planTimeLeft(at(SESSION, {}, 0), week({ pace: 1.8 }), 5);
    expect(p.stays).toHaveLength(1);
    expect(p.stays[0]!.sets).toBeGreaterThanOrEqual(1);
  });

  it('two or more exercises kept: none is left with a single set', () => {
    for (const min of [5, 10, 15, 20]) {
      const p = planTimeLeft(at(SESSION), week(), min);
      if (p.stays.length > 1) for (const e of p.stays) expect(e.sets).toBeGreaterThanOrEqual(2);
    }
  });

  it('logged sets stay: a started exercise ends at them or goes on shorter', () => {
    const p = planTimeLeft(at(SESSION, { 0: sets(2) }), week(), 10);
    expect(p.list[0]!.sets).toBeGreaterThanOrEqual(2);
    expect(p.goes).toContainEqual({ name: BENCH, started: true });
    expect(timeLeftLines(p).join(' ')).toContain(`ce a mai ramas la ${BENCH}`);
  });

  it('his emphasis comes before a group that is just as covered', () => {
    const list = [row(PUSHDOWN, 3, 60), row(CURL, 3, 60)];
    expect(planTimeLeft(at(list), week(), 5).stays.map((e) => e.name)).toEqual([PUSHDOWN]);
    expect(planTimeLeft(at(list), week({ emphasized: new Set(['biceps']) }), 5).stays.map((e) => e.name)).toEqual([CURL]);
  });

  it('the rest already running is part of the minutes left', () => {
    const list = [row(BENCH, 5, 180)];
    const s = at(list, { 0: sets(2) });
    // 3 min of rest + a set (50 s) = 3:50. A second one ends at 7:40.
    expect(planTimeLeft({ ...s, restLeftSec: 180 }, week(), 5).stays).toEqual([{ name: BENCH, sets: 1, started: true }]);
    expect(planTimeLeft(s, week(), 5).stays[0]!.sets).toBe(2); // 50 s + 180 s + 50 s
    // A rest longer than the minutes left still leaves one set.
    expect(planTimeLeft({ ...s, restLeftSec: 400 }, week(), 5).stays[0]!.sets).toBe(1);
  });

  it('a short rest on an exercise that goes costs nothing on the one that stays', () => {
    const pulldown = row(PULLDOWN, 4, 120);
    const alone = planTimeLeft(at([pulldown]), week(), 8).stays;
    const beside = planTimeLeft(at([pulldown, row(CURL, 3, 30)]), week(), 8);
    expect(beside.goes.map((e) => e.name)).toEqual([CURL]);
    expect(beside.stays).toEqual(alone);
  });

  it('time for everything: nothing changes', () => {
    const p = planTimeLeft(at([row(CURL, 2, 60)]), week(), 20);
    expect(p.changed).toBe(false);
    expect(timeLeftLines(p)).toEqual(['Ai timp pentru tot ce a ramas.']);
  });

  it('a second choice starts from the plan, not from the first cut', () => {
    const five = planTimeLeft(at(SESSION, { 0: sets(4) }, 1), week(), 5);
    const again = planTimeLeft(at(five.list, { 0: sets(4) }, 4), week(), 20);
    expect(setsOf(again.list)).toEqual(setsOf(planTimeLeft(at(SESSION, { 0: sets(4) }, 1), week(), 20).list));
  });

  it('an exercise the user skipped earlier stays skipped', () => {
    const p = planTimeLeft(at(SESSION, { 0: sets(4) }, 3), week(), 20);
    expect([...p.stays, ...p.goes].map((e) => e.name)).toEqual([PULLDOWN, LEGS]);
  });
});

describe('the cut on the list', () => {
  const cut = planTimeLeft(at(SESSION, { 0: sets(4) }, 1), week(), 20).list;

  it('undo gives back the planned sets', () => {
    expect(isTimeCut(cut)).toBe(true);
    const back = fullSession(cut, { 0: sets(4) });
    expect(back).toEqual(SESSION);
    expect(isTimeCut(back)).toBe(false);
  });

  it('a replacement taken on a cut slot stays cut', () => {
    const next = cut.map((e, i) => (i === 1 ? row('Hammer Curl', 3, 60) : e));
    expect(keepLiveSlots(cut, next)[1]).toMatchObject({ engineName: 'Hammer Curl', sets: 0, timeCutFrom: 3 });
    expect(keepTimeCut(SESSION[1]!, SESSION[2]!)).toBe(SESSION[2]);
  });

  it('a friend\'s "Fa-l acum" does not pull back an exercise I gave up', () => {
    const mark = { engineName: PUSHDOWN, at: 0 };
    const ctx = (list: readonly PlannedExercise[]) => ({ list, safeExIdx: 1, history: { 0: sets(4) }, dropped: {} });
    expect(partnerNowMove(mark, ctx(SESSION), 0)).toEqual({ from: 2, to: 1 });
    expect(partnerNowMove(mark, ctx(cut), 0)).toBeNull();
  });

  it('a replacement on a cut slot: undo gives what IT was planned with, not the old count', () => {
    const list = [{ ...row(LEGS, 2, 150), timeCutFrom: 4 }, row(CURL, 3, 60)];
    const undone = (now: PlannedExercise) => fullSession(keepLiveSlots(list, [now, list[1]!]), {})[0]!;
    // Planned with 2: the cut's two sets are all of it. With 3: it runs with 2 until the undo.
    expect(keepLiveSlots(list, [row('Hammer Curl', 2, 60), list[1]!])[0]).not.toHaveProperty('timeCutFrom');
    expect(undone(row('Hammer Curl', 2, 60)).sets).toBe(2);
    expect(keepLiveSlots(list, [row('Hammer Curl', 3, 60), list[1]!])[0]).toMatchObject({ sets: 2, timeCutFrom: 3 });
    expect(undone(row('Hammer Curl', 3, 60)).sets).toBe(3);
    // The original taken back after the cut was undone comes back whole.
    expect(keepTimeCut(row(CURL, 3, 60), list[0]!)).toEqual(row(LEGS, 4, 150));
  });

  it('the host replaces a slot I cut: still short here, whole after the undo', () => {
    const list = [{ ...row(LEGS, 2, 150), timeCutFrom: 4 }, row(CURL, 3, 60)];
    let out: readonly PlannedExercise[] = list;
    followLeaderSwaps('Ana', [{ of: LEGS, to: 'Leg Extension' }], { list, safeExIdx: 1, history: {}, dropped: {} }, false,
      { setExercises: (fn) => { out = fn(out)!; }, swapExercise: () => {} });
    expect(out[0]).toMatchObject({ engineName: 'Leg Extension', sets: 2, timeCutFrom: 4 });
    expect(fullSession(out, {})[0]!.sets).toBe(4);
    expect(buildSwappedExercise('Leg Extension', 0, '', 4).sets).toBe(4);
  });

  it('undo never goes under the sets already logged', () => {
    const over = [{ ...row(LEGS, 3, 150), timeCutFrom: 2 }];
    expect(fullSession(over, { 0: sets(3) })[0]!.sets).toBe(3);
  });

  it('tells the friends in a live session nothing', () => {
    expect(hostSwaps(cut)).toEqual([]);
  });

  it('counts "exercitiul 2 din 3" without the dropped ones', () => {
    expect(sessionPosition(cut, 3)).toEqual({ n: 2, total: 3 });
    expect(sessionPosition(SESSION, 3)).toEqual({ n: 4, total: 5 });
  });
});

describe('weekForTimeLeft', () => {
  it('counts this week from Monday, today included, and his minimums', () => {
    const now = new Date(2026, 11, 23, 18, 0); // Wednesday
    const log = (d: number, ex: string) => ({ ex, w: 60, reps: '10', ts: new Date(2026, 11, d, 18).getTime() });
    DB.set('logs', [log(20, BENCH), log(21, PULLDOWN), log(21, PULLDOWN)]); // Sunday, Monday x2
    const w = weekForTimeLeft({ list: SESSION, history: { 0: sets(3) } }, now);
    expect(w.done['piept']).toBe(3);
    expect(w.done['spate']).toBe(2);
    expect(w.pace).toBe(1);
    const { data } = useOnboardingStore.getState();
    useOnboardingStore.setState({ data: { ...data, goal: 'mentenanta', age: 65 } as never });
    expect(weekForTimeLeft({ list: SESSION, history: {} }, now).minimums['spate']).toBe(4);
    useOnboardingStore.setState({ data });
  });
});
