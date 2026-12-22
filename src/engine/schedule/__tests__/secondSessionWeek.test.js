// dp_second_session_full_v1 (founder 2026-12-22) — a second session is a full one when the week
// missed that work or when he picked the group; else it stays a 60% bonus.
import { describe, it, expect } from 'vitest';
import { planSecondSession, secondSessionExercises } from '../scheduleAdapter/secondSession.js';
import { mainGroups, owedTonight, relayWeek, weekSessions } from '../scheduleAdapter/secondSessionWeek.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';

const groupOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.muscle_target_primary;
/** @param {number} day @param {string} cluster @param {number} [total] @param {number} [hour] */
const did = (day, cluster, total = 16, hour = 8) => ({ day, ts: day * 24 + hour, groups: mainGroups(cluster), total, cluster });
const LAST_WEEK = did(-3, 'legs');
/** @param {Record<string, number>} sets */
const done = (sets) => ({ sets, total: Object.values(sets).reduce((a, b) => a + b, 0), names: new Set(), lastTs: 0 });
/** @param {Array<[number, string]>} days */
const planOf = (...days) => days.map(([day, cluster]) => ({ day, cluster }));

const PPL = planOf([0, 'legs'], [2, 'push'], [4, 'pull']);
const PULLED = done({ spate: 9, biceps: 5 });

describe('morning pull, legs missed, no day left', () => {
  const week = { plan: PPL, sessions: [LAST_WEEK, did(2, 'push'), did(4, 'pull')], today: 4, recoveryState: {} };

  it('the evening is a full leg session', () => {
    const p = planSecondSession({
      done: PULLED, dayCluster: 'pull', tomorrowCluster: null, bonusCluster: 'legs', owedFor: (blocked) => owedTonight({ ...week, blocked }),
    });
    expect(p).toMatchObject({ mode: 'full', cluster: 'legs' });
    const built = [{ name: 'Leg Extension', sets: 4 }, { name: 'Lat Pulldown', sets: 4 }];
    expect(secondSessionExercises(built, p, new Set(), groupOf, () => true)).toEqual([{ name: 'Leg Extension', sets: 4 }]);
  });

  it('a group still fatigued stays out; with nearly all of them fatigued nothing is owed tonight', () => {
    expect(owedTonight({ ...week, blocked: [], recoveryState: { fese: 'fatigued' } })).toEqual({ cluster: 'legs', skipGroups: ['fese'] });
    const tired = { fese: 'fatigued', 'picioare-quads': 'fatigued', 'picioare-hamstrings': 'fatigued' };
    expect(owedTonight({ ...week, blocked: [], recoveryState: tired })).toBeNull();
  });

  it('due tomorrow: not tonight', () => {
    const plan = [...PPL, { day: 5, cluster: 'legs' }];
    expect(owedTonight({ ...week, plan, blocked: mainGroups('legs') })).toBeNull();
  });
});

describe('the week does not need it', () => {
  it('covered: the short bonus, as before', () => {
    const sessions = [LAST_WEEK, did(0, 'legs'), did(2, 'push'), did(4, 'pull')];
    const p = planSecondSession({
      done: PULLED, dayCluster: 'pull', tomorrowCluster: null, bonusCluster: 'legs',
      owedFor: (blocked) => owedTonight({ plan: PPL, sessions, today: 4, blocked, recoveryState: {} }),
    });
    expect(p.mode).toBe('bonus');
    expect(secondSessionExercises([{ name: 'Leg Extension', sets: 5 }], p, new Set(), groupOf, () => true)[0].sets).toBe(3);
  });

  it('days before his first logged session were not missed', () => {
    expect(owedTonight({ plan: PPL, sessions: [did(4, 'pull')], today: 4, blocked: [], recoveryState: {} })).toBeNull();
  });

  it('a day left whose own work is already done can still take it', () => {
    // Legs missed Monday; pull was done early on Wednesday, so Friday is free for legs.
    const sessions = [LAST_WEEK, did(1, 'pull'), did(2, 'push')];
    expect(owedTonight({ plan: PPL, sessions, today: 2, blocked: [], recoveryState: {} })).toBeNull();
  });
});

describe('he picked the group himself', () => {
  const pick = { done: PULLED, dayCluster: 'pull', bonusCluster: 'push', picked: 'legs' };

  it('all its sets, without the groups worked today', () => {
    const p = planSecondSession({ ...pick, tomorrowCluster: null });
    expect(p).toEqual({ mode: 'picked', cluster: 'legs', skipGroups: ['spate', 'biceps'], trimGroups: [] });
  });

  it('due tomorrow: he still gets it, with fewer sets for those groups, and the coach says so', () => {
    const p = planSecondSession({ ...pick, picked: 'upper', tomorrowCluster: 'push' });
    expect(p).toMatchObject({ mode: 'pickedDue', cluster: 'upper', trimGroups: ['piept', 'umeri', 'triceps'] });
    const built = [{ name: 'Flat Chest Press Machine', sets: 5 }, { name: 'Lat Pulldown', sets: 4 }];
    expect(secondSessionExercises(built, p, new Set(), groupOf, () => true)).toEqual([{ name: 'Flat Chest Press Machine', sets: 3 }]);
  });
});

describe('the rest of the week after two whole sessions in a day', () => {
  it('Tuesday pull + legs: Wednesday is not legs again', () => {
    const plan = planOf([0, 'push'], [1, 'pull'], [2, 'legs'], [4, 'push']);
    const relaid = relayWeek({ plan, sessions: [LAST_WEEK, did(0, 'push'), did(1, 'pull'), did(1, 'legs', 16, 18)], before: 2 });
    expect(relaid?.[2].cluster).toBe('push');
    expect(relaid?.[4].cluster).toBe('legs');
  });

  it('one session a day: the plan stands', () => {
    expect(relayWeek({ plan: PPL, sessions: [LAST_WEEK, did(0, 'legs'), did(2, 'push')], before: 4 })).toBeNull();
  });
});

describe('weekSessions', () => {
  const friday = new Date(2026, 11, 11, 20, 0);
  /** @param {Array<[string, number]>} lifts @param {Date} at */
  const session = (lifts, at) => ({
    ts: at.getTime(),
    exercises: lifts.map(([name, n]) => ({ exerciseName: name, engineName: name, sets: Array.from({ length: n }, (_, i) => ({ kg: 50, reps: 10, timestamp: at.getTime() + i * 60000 })) })),
  });
  const PULL = /** @type {Array<[string, number]>} */ ([['Lat Pulldown', 8], ['Incline DB Curl', 6]]);

  it('names the planned cluster; a short bonus is no planned day', () => {
    const LEGS = /** @type {Array<[string, number]>} */ ([['Leg Extension', 3], ['Romanian Deadlift', 3], ['Glute Walking Lunge', 2]]);
    const got = weekSessions([session(PULL, new Date(2026, 11, 11, 8, 0)), session(LEGS, new Date(2026, 11, 11, 18, 0))], friday, 4, PPL, groupOf);
    expect(got.map((s) => [s.day, s.cluster])).toEqual([[4, 'pull'], [4, null]]);
  });

  it('sets after midnight belong to the evening before', () => {
    const got = weekSessions([session(PULL, new Date(2026, 11, 11, 0, 40))], friday, 4, PPL, groupOf);
    expect(got[0].day).toBe(3);
  });
});
