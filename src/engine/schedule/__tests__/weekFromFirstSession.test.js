// dp_week_from_first_session_v1 through the real planner: who starts on a Thursday did not miss
// Monday and Tuesday; who trained last week and stayed home did.
import { describe, it, expect, beforeEach } from 'vitest';
import { getDailyWorkout } from '../scheduleAdapter/getDailyWorkout.js';
import { doneVolumeByGroupThisWeek } from '../intraWeekVolume.js';

const UPPER = [['Lat Pulldown', 4], ['Flat Chest Press Machine', 4], ['Machine Shoulder Press', 3], ['Incline DB Curl', 3], ['Cable Overhead Triceps Extension Rope', 3]];
const LEGS = [['Smith Machine Squat', 3], ['Romanian Deadlift', 3], ['Leg Extension', 2], ['Glute Walking Lunge', 3], ['Leg Press Calf Raise', 4]];
/** Day of the week of Monday 7 December 2026. @param {number} day @param {number} [hour] */
const at = (day, hour = 8) => new Date(2026, 11, 7 + day, hour, 0);
/** @param {Array<any>} lifts @param {Date} when */
const session = (lifts, when) => ({
  ts: when.getTime(),
  exercises: lifts.map(([name, n]) => ({ exerciseName: name, engineName: name, sets: Array.from({ length: n }, (_, i) => ({ kg: 50, reps: 10, timestamp: when.getTime() + i * 60000 })) })),
});
// Four days: upper / lower / upper / lower on Mon, Tue, Thu, Fri.
/** @param {Array<any>} recentSessions @param {Date} now @param {number} [frequency] */
const plan = (recentSessions, now, frequency = 4) => getDailyWorkout(/** @type {any} */ ({
  user: { frequency, experience: 'intermediar', goal: 'hipertrofie', age: 30, noDirectCore: true }, recentSessions, weights: {}, profileTier: 'T1', flags: {}, meta: {},
  weekContext: { volumeDone: doneVolumeByGroupThisWeek(recentSessions, at(0, 0).getTime(), now.getTime()) },
}), now);
/** @param {any} p */
const sets = (p) => p.exercises.reduce((/** @type {number} */ s, /** @type {any} */ e) => s + e.sets, 0);
/** @param {any} p */
const added = (p) => Object.keys(p.weekMakeup.added);
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_week_from_first_session_v1: false }));
const LAST_WEEK = [session(UPPER, at(-7)), session(LEGS, at(-6)), session(UPPER, at(-4)), session(LEGS, at(-3))];

beforeEach(() => localStorage.clear());

describe('starting midweek', () => {
  it('the first workout, on Thursday, is a plain one, nothing on top', async () => {
    const thursday = await plan([], at(3));
    expect(added(thursday)).toEqual([]);
    off();
    const before = await plan([], at(3));
    expect(added(before)).toContain('chest');
    expect(sets(before)).toBeGreaterThan(sets(thursday));
  });

  it('Friday, after that Thursday: legs without Tuesday\'s on top', async () => {
    const week = [session(UPPER, at(3))];
    expect((await plan(week, at(4))).weekMakeup.added.quads).toBeUndefined();
    off();
    expect((await plan(week, at(4))).weekMakeup.added.quads).toBeGreaterThan(0);
  });

  it('back after three weeks away: the same', async () => {
    expect(added(await plan([session(UPPER, at(-22))], at(3)))).toEqual([]);
  });

  // Three days: Mon, Wed, Fri.
  it('a second session after two workouts since Tuesday: a bonus, nothing to recover', async () => {
    const cause = async () => (await plan([session(UPPER, at(1)), session(LEGS, at(2))], at(2, 19), 3)).coachAdaptations.find((/** @type {any} */ a) => a.kind === 'second-session')?.cause;
    expect(await cause()).toBe('bonus');
    off();
    expect(await cause()).toBe('full');
  });
});

it('trained last week, then skipped Monday and Tuesday: still made up, exactly as before', async () => {
  for (const [week, day] of /** @type {Array<[any[], number]>} */ ([[LAST_WEEK, 3], [[...LAST_WEEK, session(UPPER, at(3))], 4]])) {
    localStorage.clear();
    const now = await plan(week, at(day));
    expect(added(now).length).toBeGreaterThan(0);
    off();
    expect(await plan(week, at(day))).toEqual(now);
  }
});
