// dp_second_session_v1 (2026-12-22, probe follow1222) — a second session on the same day was
// the first one again: Smith squat and RDL at 08:00 and at 18:00.
import { describe, it, expect, beforeEach } from 'vitest';
import { loggedToday, planSecondSession, secondSessionExercises } from '../scheduleAdapter/secondSession.js';
import { getDailyWorkout } from '../scheduleAdapter/getDailyWorkout.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';

const groupOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.muscle_target_primary;
const DAY = 86400000;
// Tuesday; 4 days a week = upper / lower / upper / lower on Mon, Tue, Thu, Fri.
const evening = new Date(2026, 11, 8, 18, 0);
const LEGS = [['Smith Machine Squat', 3], ['Romanian Deadlift', 3], ['Leg Extension', 2], ['Glute Walking Lunge', 3], ['Leg Press Calf Raise', 4]];
const UPPER = [['Lat Pulldown', 4], ['Flat Chest Press Machine', 4], ['Machine Shoulder Press', 3], ['Incline DB Curl', 3], ['Cable Overhead Triceps Extension Rope', 3]];

/** @param {Array<any>} lifts @param {number} at */
const session = (lifts, at) => ({
  ts: at,
  exercises: lifts.map(([name, n]) => ({ exerciseName: name, engineName: name, sets: Array.from({ length: n }, (_, i) => ({ kg: 50, reps: 10, timestamp: at + i * 60000 })) })),
});
/** @param {Array<any>} recentSessions */
const user = (recentSessions) => ({
  user: { frequency: 4, experience: 'intermediar', goal: 'hipertrofie', age: 30, noDirectCore: true }, recentSessions, weights: {}, profileTier: 'T1', flags: {}, meta: {},
});
const morning = new Date(2026, 11, 8, 8, 0).getTime();
const HISTORY = [session(LEGS, morning - 4 * DAY), session(UPPER, morning - DAY)];
/** @param {any} p */
const groups = (p) => new Set(p.exercises.map((/** @type {any} */ e) => groupOf(e.name)));

describe('a second session on the same day', () => {
  beforeEach(() => localStorage.clear());

  it('takes no group the first one worked, at lower volume', async () => {
    const first = await getDailyWorkout(user(HISTORY), new Date(morning));
    expect(groups(first).has('picioare-quads')).toBe(true);
    const plan = await getDailyWorkout(user([...HISTORY, session(LEGS, morning)]), evening);
    expect(plan.exercises.length).toBeGreaterThan(1);
    for (const g of ['picioare-quads', 'picioare-hamstrings', 'fese', 'gambe']) expect(groups(plan).has(g)).toBe(false);
    expect(Math.max(...plan.exercises.map((/** @type {any} */ e) => e.sets))).toBeLessThanOrEqual(3);
    expect(plan.coachAdaptations).toContainEqual({ kind: 'second-session', cause: 'bonus' });
  });

  it('flag off: the same legs again', async () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_second_session_v1: false }));
    const plan = await getDailyWorkout(user([...HISTORY, session(LEGS, morning)]), evening);
    expect(groups(plan).has('picioare-quads')).toBe(true);
  });

  it('the week recomposed for the volume ceiling keeps the planned day', async () => {
    const plan = await getDailyWorkout(user([...HISTORY, session(LEGS, morning)]), evening, { _mrvRecompute: true });
    expect(groups(plan).has('picioare-quads')).toBe(true);
  });
});

/** @param {Record<string, number>} sets */
const done = (sets) => ({ sets, total: Object.values(sets).reduce((a, b) => a + b, 0), names: new Set(), lastTs: 0 });

describe('planSecondSession', () => {

  it('a first session cut short: the rest of the plan', () => {
    const p = planSecondSession({ done: done({ piept: 4 }), dayCluster: 'upper', tomorrowCluster: 'lower', bonusCluster: 'lower' });
    expect(p).toEqual({ mode: 'finish', cluster: 'upper', skipGroups: ['piept'] });
  });

  it('another group than planned in the morning: the planned day stays', () => {
    const p = planSecondSession({ done: done({ 'picioare-quads': 8, fese: 6 }), dayCluster: 'push', tomorrowCluster: null, bonusCluster: 'pull' });
    expect(p.mode).toBe('finish');
    expect(p.cluster).toBe('push');
  });

  it('today upper, tomorrow legs: nothing left, a short light session', () => {
    const p = planSecondSession({
      done: done({ piept: 6, spate: 6, umeri: 4, biceps: 3, triceps: 3 }), dayCluster: 'upper', tomorrowCluster: 'lower', bonusCluster: 'lower',
    });
    expect(p.mode).toBe('light');
    const built = [{ name: 'Seated Calf Raise Machine', sets: 4 }, { name: 'Lat Pulldown', sets: 4 }];
    expect(secondSessionExercises(built, p, new Set(), groupOf, () => true)).toEqual([{ name: 'Seated Calf Raise Machine', sets: 2 }]);
  });
});

describe('a bonus on tired muscles', () => {
  // Legs on Sunday, pull on Monday, push on Tuesday morning: the evening offered squats and
  // RDL again, the "freshest" group two days after a hard leg day.
  it('no legs two days after legs: a light session', () => {
    const p = planSecondSession({
      done: done({ piept: 7, umeri: 6, triceps: 6 }), dayCluster: 'push', tomorrowCluster: null, bonusCluster: 'legs',
      tired: ['piept', 'spate', 'umeri', 'biceps', 'triceps', 'picioare-quads', 'picioare-hamstrings', 'fese'],
    });
    expect(p.mode).toBe('light');
  });

  it('rested legs: the bonus stays', () => {
    const p = planSecondSession({ done: done({ piept: 7, umeri: 6, triceps: 6 }), dayCluster: 'push', tomorrowCluster: null, bonusCluster: 'legs', tired: ['spate', 'biceps'] });
    expect(p.mode).toBe('bonus');
  });
});

describe('the rest of the week', () => {
  it('legs and an extra upper on Tuesday: Thursday stays upper, not legs before Friday\'s legs', async () => {
    const plan = await getDailyWorkout(user([...HISTORY, session(LEGS, morning), session(UPPER, evening.getTime())]), new Date(2026, 11, 10, 8, 0));
    expect(plan.sessionType).toBe('UPPER');
  });
});

describe('loggedToday', () => {
  it('sets after midnight belong to the evening before', () => {
    expect(loggedToday([{ ex: 'Leg Extension', ts: new Date(2026, 11, 8, 0, 40).getTime() }], evening, groupOf)).toBeNull();
  });

  it('counts only the sets of that calendar day, before now', () => {
    const rows = [{ ex: 'Lat Pulldown', ts: morning - DAY }, { ex: 'Leg Extension', ts: morning }, { ex: 'Leg Extension', ts: evening.getTime() + 1 }];
    expect(loggedToday(rows, evening, groupOf)?.sets).toEqual({ 'picioare-quads': 1 });
    expect(loggedToday(rows.slice(0, 1), evening, groupOf)).toBeNull();
  });
});
