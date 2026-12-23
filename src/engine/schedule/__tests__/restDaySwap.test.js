// dp_rest_day_session_swap_v1 (founder 2026-12-23): Mon pull, Tue push, his own pull on Wednesday (a
// calendar rest day), and Thursday still planned the whole pull again. Calendar and set counts are his.
import { describe, it, expect, beforeEach } from 'vitest';
import { getDailyWorkout } from '../scheduleAdapter/getDailyWorkout.js';
import { relayAfterRestDay } from '../scheduleAdapter/restDaySwap.js';
import { mainGroups } from '../scheduleAdapter/secondSessionWeek.js';

const PULL = [['Lat Pulldown', 2], ['Chest-Supported Row', 3], ['Straight-Arm Lat Pulldown', 2], ['Incline DB Curl', 3], ['Hammer Curl', 3], ['Reverse Pec Deck', 2]];
const PUSH = [['Flat Chest Press Machine', 3], ['Incline DB Press', 3], ['Machine Shoulder Press', 3], ['DB Lateral Raise', 2], ['Pec Deck / Cable Fly', 2], ['Cable Triceps Kickback Rope', 3], ['Cable Overhead Triceps Extension Rope', 3]];
const LEGS = [['Barbell Back Squat (High Bar)', 5], ['Romanian Deadlift', 2], ['Plate-Loaded Hip Thrust Machine', 3], ['Leg Curl', 2], ['Leg Extension', 3], ['Seated Calf Raise Machine', 2], ['Hip Abduction Machine', 2]];

/** Day of the week of Monday 21 December 2026. @param {number} day @param {number} [hour] */
const at = (day, hour = 9) => new Date(2026, 11, 21 + day, hour, 0);
/** @param {Array<any>} lifts @param {number} day */
const session = (lifts, day) => ({
  ts: at(day).getTime(),
  exercises: lifts.map(([name, n]) => ({ exerciseName: name, engineName: name, sets: Array.from({ length: n }, (_, i) => ({ kg: 50, reps: 10, timestamp: at(day).getTime() + i * 60000 })) })),
});
/** @param {any[]} recentSessions @param {number} [today] the real weekday, when a later day is previewed */
const user = (recentSessions, today) => ({
  user: { frequency: 5, focusPreset: 'upper', experience: 'avansat', goal: 'hipertrofie', age: 35, noDirectCore: true },
  recentSessions, weights: {}, profileTier: 'T2', flags: {}, meta: {},
  ...(today === undefined ? {} : { weekContext: { volumeDone: {}, weekStartMs: at(0, 0).getTime(), todayIdx: today } }),
});
const LAST_WEEK = [session(PULL, -7), session(PUSH, -6), session(PULL, -4), session(PUSH, -3), session(LEGS, -1)];
const SO_FAR = [...LAST_WEEK, session(PULL, 0), session(PUSH, 1)];
const HIS = [...SO_FAR, session(PULL, 2)];
/** @param {any[]} sessions @param {number} day @param {number} [today] */
const type = async (sessions, day, today) => (await getDailyWorkout(user(sessions, today), at(day, 8)))?.sessionType;
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_rest_day_session_swap_v1: false }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('wv2-schedule-store', JSON.stringify({ state: { days: ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'], weekStartISO: '2026-12-21' }, version: 0 }));
});

describe('his week: pull on the Wednesday rest day', () => {
  it('Thursday is legs (4 days), not the pull again', async () => {
    expect(await type(HIS, 3)).toBe('LEGS');
    off();
    expect(await type(HIS, 3)).toBe('PULL');
  });

  it('then Friday push and Saturday pull, three days of rest each; legs do not come back after two', async () => {
    const thu = [...HIS, session(LEGS, 3)];
    const fri = [...thu, session(PUSH, 4)];
    expect([await type(thu, 4), await type(fri, 5)]).toEqual(['PUSH', 'PULL']);
    off();
    expect(await type(fri, 5)).toBe('LEGS');
  });

  it('the days ahead read the same from Thursday morning', async () => {
    expect([await type(HIS, 3, 3), await type(HIS, 4, 3), await type(HIS, 5, 3)]).toEqual(['LEGS', 'PUSH', 'PULL']);
  });

  it('a skipped Thursday does not lose the legs', async () => {
    expect(await type(HIS, 4, 4)).toBe('PUSH');
    expect(await type([...HIS, session(PUSH, 4)], 5, 5)).toBe('LEGS');
    expect(await type(HIS, 5, 5)).toBe('LEGS');
  });

  it('push instead of legs on Thursday: Friday is legs', async () => {
    expect(await type([...HIS, session(PUSH, 3)], 4)).toBe('LEGS');
  });
});

describe('the plan is unchanged', () => {
  /** @param {any[]} sessions @param {number[]} days */
  const same = async (sessions, days) => {
    for (const d of days) {
      const on = await getDailyWorkout(user(sessions), at(d, 8));
      off();
      expect(await getDailyWorkout(user(sessions), at(d, 8))).toEqual(on);
      localStorage.removeItem('_devFlags');
    }
  };

  it('with no rest-day session', () => same(SO_FAR, [2, 3, 4, 5]));

  it('after a small bonus on the rest day', () => same([...SO_FAR, session([['Lat Pulldown', 3], ['Incline DB Curl', 3]], 2)], [3, 4, 5]));

  it('after the extra day the engine picked', async () => {
    const extra = await getDailyWorkout(user(SO_FAR), at(2, 8), { trainOnRestDay: true });
    const did = session(extra.exercises.map((/** @type {any} */ e) => [e.name, e.sets]), 2);
    await same([...SO_FAR, did], [3, 4, 5]);
  });
});

describe('relayAfterRestDay', () => {
  /** @param {number} day @param {string} cluster @param {number} [total] */
  const did = (day, cluster, total = 16) => ({ day, ts: day * 24, groups: mainGroups(cluster), total, cluster });
  /** @param {Array<[number, string]>} days */
  const planOf = (...days) => days.map(([day, cluster]) => ({ day, cluster }));
  const none = () => null;

  it('a full version of what the engine would offer two days ahead: the plan stands', () => {
    const a = { plan: planOf([0, 'push'], [1, 'pull'], [4, 'push'], [5, 'legs']), sessions: [did(-2, 'legs'), did(0, 'push'), did(1, 'pull'), did(2, 'push')], from: 3 };
    expect(relayAfterRestDay({ ...a, enginePick: () => 'push' })).toBeNull();
    expect(relayAfterRestDay({ ...a, enginePick: none })?.[4].cluster).toBe('pull');
  });

  it('a beginner upper day without arm lifts is upper, so it is not planned again the next day', () => {
    const plan = planOf([0, 'pull'], [1, 'push'], [3, 'lower'], [4, 'upper']);
    const upper = { ...did(3, 'push'), groups: ['spate', 'umeri', 'piept'] };
    const sessions = [did(-4, 'lower'), did(0, 'pull'), did(1, 'push'), did(2, 'lower'), upper];
    expect(relayAfterRestDay({ plan, sessions, from: 4, enginePick: none })?.[4].cluster).toBe('lower');
  });

  it('rear delts on the pull day do not keep push away from the day after', () => {
    const plan = planOf([0, 'upper'], [1, 'lower'], [3, 'push'], [4, 'pull'], [5, 'legs']);
    const pull = { ...did(4, 'pull'), groups: ['spate', 'biceps', 'umeri'] };
    const sessions = [did(0, 'upper'), did(1, 'lower'), did(2, 'upper'), did(3, 'lower'), pull];
    expect(relayAfterRestDay({ plan, sessions, from: 5, enginePick: none })?.[5].cluster).toBe('push');
  });

  it('nothing else to train: the template stands', () => {
    const plan = planOf([0, 'full'], [2, 'full'], [4, 'full']);
    expect(relayAfterRestDay({ plan, sessions: [did(0, 'full'), did(1, 'full')], from: 2, enginePick: none })?.[2]).toEqual({ cluster: 'full', fromDay: 2 });
  });

  it('a repeated day is not owed: it is planned as the first day of that work', () => {
    const plan = planOf([0, 'pull'], [1, 'push'], [3, 'pull'], [4, 'push'], [5, 'lower']);
    const got = relayAfterRestDay({ plan, sessions: [did(-1, 'lower'), did(0, 'pull'), did(1, 'push'), did(2, 'pull')], from: 3, enginePick: none });
    expect(got).toEqual({ 3: { cluster: 'lower', fromDay: 3 }, 4: { cluster: 'push', fromDay: 4 }, 5: { cluster: 'pull', fromDay: 0 } });
  });

  it('no swap puts a group on two days in a row, whatever the week and the rest-day session', () => {
    const week = planOf([0, 'upper'], [1, 'lower'], [3, 'push'], [4, 'pull'], [5, 'legs']);
    for (const cluster of ['upper', 'push', 'pull', 'legs']) {
      const got = relayAfterRestDay({ plan: week, sessions: [did(-2, 'legs'), did(0, 'upper'), did(1, 'lower'), did(2, cluster)], from: 3, enginePick: none });
      if (!got) continue;
      const days = [{ cluster, own: false }, ...[3, 4, 5].map((d) => ({ cluster: got[d].cluster, own: got[d].cluster === week.find((p) => p.day === d)?.cluster }))];
      for (let i = 1; i < days.length; i++) {
        if (days[i].own && (i === 1 || days[i - 1].own)) continue;
        expect(mainGroups(days[i].cluster).filter((g) => mainGroups(days[i - 1].cluster).includes(g))).toEqual([]);
      }
    }
  });
});
