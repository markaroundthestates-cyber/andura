// dp_second_session_full_v1 through the real planner: whole weeks, flag on against off.
import { describe, it, expect, beforeEach } from 'vitest';
import { getDailyWorkout } from '../scheduleAdapter/getDailyWorkout.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';

const LEGS = [['Smith Machine Squat', 3], ['Romanian Deadlift', 3], ['Leg Extension', 2], ['Glute Walking Lunge', 3], ['Leg Press Calf Raise', 4]];
const UPPER = [['Lat Pulldown', 4], ['Flat Chest Press Machine', 4], ['Machine Shoulder Press', 3], ['Incline DB Curl', 3], ['Cable Overhead Triceps Extension Rope', 3]];
const PULL = [['Lat Pulldown', 5], ['Cable Row', 5], ['Incline DB Curl', 4]];
const PUSH = [['Flat Chest Press Machine', 6], ['Machine Shoulder Press', 5], ['Cable Overhead Triceps Extension Rope', 4]];

/** Day of the week of Monday 7 December 2026. @param {number} day @param {number} [hour] */
const at = (day, hour = 8) => new Date(2026, 11, 7 + day, hour, 0);
/** @param {Array<any>} lifts @param {Date} when */
const session = (lifts, when) => ({
  ts: when.getTime(),
  exercises: lifts.map(([name, n]) => ({ exerciseName: name, engineName: name, sets: Array.from({ length: n }, (_, i) => ({ kg: 50, reps: 10, timestamp: when.getTime() + i * 60000 })) })),
});
/** @param {Array<any>} recentSessions @param {number} [frequency] */
const user = (recentSessions, frequency = 4) => ({
  user: { frequency, experience: 'intermediar', goal: 'hipertrofie', age: 30, noDirectCore: true }, recentSessions, weights: {}, profileTier: 'T1', flags: {}, meta: {},
});
/** @param {any} p */
const groups = (p) => new Set(p.exercises.map((/** @type {any} */ e) => getExerciseMetadata(e.name)?.muscle_target_primary));
/** @param {any} p */
const sets = (p) => p.exercises.reduce((/** @type {number} */ s, /** @type {any} */ e) => s + e.sets, 0);
/** @param {any} p */
const cause = (p) => p.coachAdaptations.find((/** @type {any} */ a) => a.kind === 'second-session')?.cause;
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_second_session_full_v1: false }));

// Four days: upper / lower / upper / lower on Mon, Tue, Thu, Fri.
const LAST_WEEK = [session(UPPER, at(-7)), session(LEGS, at(-6)), session(UPPER, at(-4)), session(LEGS, at(-3))];

describe('a second session, whole weeks', () => {
  beforeEach(() => localStorage.clear());

  it('Thursday\'s upper missed, legs on Friday morning, no day left: a full upper in the evening', async () => {
    const week = user([...LAST_WEEK, session(UPPER, at(0)), session(LEGS, at(1)), session(LEGS, at(4))]);
    const plan = await getDailyWorkout(week, at(4, 18));
    expect(cause(plan)).toBe('full');
    for (const g of ['picioare-quads', 'picioare-hamstrings', 'fese']) expect(groups(plan).has(g)).toBe(false);
    off();
    const before = await getDailyWorkout(week, at(4, 18));
    expect(cause(before)).toBe('bonus');
    expect(sets(plan)).toBeGreaterThan(sets(before) * 1.15);
  });

  // Five days: pull / push / lower / upper / legs on Mon, Tue, Wed, Fri, Sat.
  it('pull on the last morning, legs still to do: the evening is the whole leg day', async () => {
    const week = [...LAST_WEEK, session(PULL, at(0)), session(PUSH, at(1)), session(LEGS, at(2)), session(UPPER, at(4))];
    const plan = await getDailyWorkout(user([...week, session(PULL, at(5))], 5), at(5, 18));
    expect(cause(plan)).toBe('finish');
    expect(groups(plan).has('picioare-quads')).toBe(true);
    expect(groups(plan).has('spate')).toBe(false);
  });

  it('pull and push on Monday: Tuesday is legs, not push again', async () => {
    const week = user([...LAST_WEEK, session(PULL, at(0)), session(PUSH, at(0, 18))], 5);
    expect((await getDailyWorkout(week, at(1))).sessionType).toBe('LOWER');
    off();
    expect((await getDailyWorkout(week, at(1))).sessionType).toBe('PUSH');
  });

  it('the week is covered: the short bonus, without the back worked yesterday', async () => {
    const week = user([...LAST_WEEK, session(UPPER, at(0)), session(LEGS, at(1)), session(UPPER, at(3)), session(LEGS, at(4))]);
    const plan = await getDailyWorkout(week, at(4, 18));
    expect(cause(plan)).toBe('bonus');
    expect(groups(plan).has('piept')).toBe(true);
    expect(groups(plan).has('spate')).toBe(false);
    off();
    expect(groups(await getDailyWorkout(week, at(4, 18))).has('spate')).toBe(true);
  });

  it('he picks upper after legs, with legs planned tomorrow: all its sets', async () => {
    const week = user([...LAST_WEEK, session(LEGS, at(0))]);
    const pick = { differentMuscle: true, differentMuscleCluster: 'upper' };
    const plan = await getDailyWorkout(week, at(0, 18), pick);
    expect(cause(plan)).toBe('picked');
    expect(groups(plan).has('spate')).toBe(true);
  });

  it('he picks legs the evening before legs: he gets them, with fewer sets, and is told', async () => {
    const pick = { differentMuscle: true, differentMuscleCluster: 'lower' };
    const plan = await getDailyWorkout(user([...LAST_WEEK, session(UPPER, at(0))]), at(0, 18), pick);
    expect(cause(plan)).toBe('pickedDue');
    expect(groups(plan).has('picioare-quads')).toBe(true);
    expect(groups(plan).has('spate')).toBe(false);
    expect(Math.max(...plan.exercises.map((/** @type {any} */ e) => e.sets))).toBeLessThanOrEqual(3);
  });

  it('one session a day: every day of the week is identical with the flag off', async () => {
    for (const frequency of [3, 4, 5]) {
      for (let d = 0; d < 7; d++) {
        const doneSoFar = [UPPER, LEGS, null, UPPER, LEGS].slice(0, d).flatMap((l, i) => (l ? [session(l, at(i))] : []));
        const week = user([...LAST_WEEK, ...doneSoFar], frequency);
        localStorage.clear();
        const on = await getDailyWorkout(week, at(d));
        off();
        expect(await getDailyWorkout(week, at(d))).toEqual(on);
      }
    }
  });
});
