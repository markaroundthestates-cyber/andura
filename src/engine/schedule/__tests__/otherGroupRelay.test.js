// dp_other_group_relay_v1 (final review 2026-12-23): "Different group" on push day, he picks the pull of
// Friday, and Friday was the pull again; the push was lost. Set counts are those of the simulated man of 28.
import { describe, it, expect, beforeEach } from 'vitest';
import { getDailyWorkout } from '../scheduleAdapter/getDailyWorkout.js';
import { relayAfterRestDay } from '../scheduleAdapter/restDaySwap.js';
import { mainGroups } from '../scheduleAdapter/secondSessionWeek.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';

const UPPER = [['Lat Pulldown', 4], ['Flat Chest Press Machine', 5], ['Machine Shoulder Press', 5], ['Cable Curl', 4], ['Cable Overhead Triceps Extension Rope', 3]];
const LOWER = [['Pendulum Squat', 5], ['Romanian Deadlift', 4], ['Smith Hip Thrust', 4], ['Standing Calf Raise Machine', 5]];
const PUSH = [['Flat Chest Press Machine', 4], ['Incline DB Press', 3], ['Machine Shoulder Press', 4], ['DB Lateral Raise', 3], ['Cable Triceps Kickback Rope', 4]];
// The rear delts made this day read as an upper day.
const PULL = [['Lat Pulldown', 3], ['Chest-Supported Row', 3], ['Cable Curl', 4], ['Reverse Pec Deck', 2]];
const LEGS = [['Pendulum Squat', 4], ['Romanian Deadlift', 4], ['Smith Hip Thrust', 3], ['Leg Curl', 3], ['Standing Calf Raise Machine', 4]];
const FIVE = [0, 1, 3, 4, 5];
const FOUR = [0, 1, 3, 4];

/** Day of the week of Monday 11 January 2027. @param {number} day @param {number} [hour] */
const at = (day, hour = 18) => new Date(2027, 0, 11 + day, hour, 0);
/** @param {Array<any>} lifts @param {number} day */
const session = (lifts, day) => ({
  ts: at(day).getTime(),
  exercises: lifts.map(([name, n]) => ({ exerciseName: name, engineName: name, sets: Array.from({ length: n }, (_, i) => ({ kg: 50, reps: 10, timestamp: at(day).getTime() + i * 60000 })) })),
});
/** @param {number[]} days */
const calendar = (days) => localStorage.setItem('wv2-schedule-store', JSON.stringify({ state: { days: Array.from({ length: 7 }, (_, i) => (days.includes(i) ? 'training' : 'rest')), weekStartISO: '2027-01-11' }, version: 0 }));
/** @param {any[]} recentSessions @param {number} day @param {object} [who] @param {object} [options] */
const plan = (recentSessions, day, who = {}, options = {}) => getDailyWorkout({
  user: { frequency: 5, experience: 'intermediar', goal: 'hipertrofie', age: 28, noDirectCore: true, ...who },
  recentSessions, weights: {}, profileTier: 'T1', flags: {}, meta: {},
}, at(day, 17), options);
/** @param {any[]} sessions @param {number} day @param {object} [who] */
const type = async (sessions, day, who) => (await plan(sessions, day, who))?.sessionType;
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_other_group_relay_v1: false }));
const on = () => localStorage.removeItem('_devFlags');
/** @param {any} p @param {string} g */
const sets = (p, g) => p.exercises.reduce((/** @type {number} */ n, /** @type {any} */ e) => n + (getExerciseMetadata(e.name).muscle_target_primary === g ? e.sets : 0), 0);

const FIVE_BEFORE = [session(UPPER, -7), session(LOWER, -6), session(PUSH, -4), session(PULL, -3), session(LEGS, -2)];
const FOUR_BEFORE = [session(UPPER, -7), session(LOWER, -6), session(UPPER, -4), session(LOWER, -3)];
const PICKED = [...FIVE_BEFORE, session(UPPER, 0), session(LOWER, 1), session(PULL, 3)];

beforeEach(() => { localStorage.clear(); calendar(FIVE); });

describe('another group on a training day', () => {
  it('pull on push day: Friday is the push, Saturday stays legs', async () => {
    expect([await type(PICKED, 4), await type([...PICKED, session(PUSH, 4)], 5)]).toEqual(['PUSH', 'LEGS']);
    off();
    expect(await type(PICKED, 4)).toBe('PULL');
  });

  it('a beginner on upper / lower: legs picked on Thursday, Friday is the upper day', async () => {
    calendar(FOUR);
    const who = { experience: 'incepator', frequency: 4 };
    const week = [...FOUR_BEFORE, session(UPPER, 0), session(LOWER, 1), session(LOWER, 3)];
    expect(await type(week, 4, who)).toBe('UPPER');
    off();
    expect(await type(week, 4, who)).toBe('LOWER');
  });

  it('fewer sets on legs worked two days before still count as his day', async () => {
    calendar(FOUR);
    const light = LOWER.map(([n]) => [n, 3]);
    const week = [...FOUR_BEFORE, session(UPPER, 0), session(LOWER, 1), session(light, 3)];
    expect(await type(week, 4, { frequency: 4 })).toBe('UPPER');
  });

  it('upper two days in a row: both leg days are still trained', async () => {
    calendar(FOUR);
    const week = [...FOUR_BEFORE, session(UPPER, 0), session(UPPER, 1)];
    expect([await type(week, 3, { frequency: 4 }), await type([...week, session(LOWER, 3)], 4, { frequency: 4 })]).toEqual(['LOWER', 'LOWER']);
  });

  it('a push on Tuesday is no upper day: with the back trained once, Friday is still upper', () => {
    const week = [[0, 'upper'], [1, 'lower'], [2, 'upper'], [4, 'lower']].map(([day, cluster]) => ({ day, cluster }));
    const did = (/** @type {number} */ day, /** @type {string} */ cluster, /** @type {string[]} */ groups) => ({ day, ts: day * 24, groups, total: 16, cluster });
    const sessions = [did(0, 'upper', mainGroups('full')), did(1, 'upper', mainGroups('push')), did(2, 'lower', mainGroups('lower'))];
    expect(relayAfterRestDay({ plan: week, sessions, from: 4, enginePick: () => null, otherGroup: true })?.[4].cluster).toBe('upper');
  });

  it('a full-body Monday on what is now a lower day did that day too: Friday stays upper', () => {
    const week = [[0, 'lower'], [1, 'upper'], [2, 'lower'], [4, 'upper']].map(([day, cluster]) => ({ day, cluster }));
    const did = (/** @type {number} */ day, /** @type {string} */ cluster, /** @type {string[]} */ groups) => ({ day, ts: day * 24, groups, total: 20, cluster });
    const noQuads = ['piept', 'spate', 'umeri', 'triceps', 'biceps', 'picioare-hamstrings', 'fese'];
    for (const monday of [mainGroups('full'), noQuads]) {
      const sessions = [did(0, 'upper', monday), did(1, 'upper', mainGroups('push')), did(2, 'lower', mainGroups('lower'))];
      expect(relayAfterRestDay({ plan: week, sessions, from: 4, enginePick: () => null, otherGroup: true })).toBeNull();
    }
  });

  it('the pick carries what the week still owes its muscles: the day it came from is gone', async () => {
    const pick = { differentMuscle: true, differentMuscleCluster: 'pull' };
    const week = PICKED.slice(0, -1);
    const p = await plan(week, 3, {}, pick);
    expect(p.__mevNeeds.spate).toBeGreaterThanOrEqual(6);
    off();
    expect((await plan(week, 3, {}, pick)).__mevNeeds).toBeUndefined();
  });

  it('his week: Wednesday switched on for a pull, Thursday is not the pull again', async () => {
    calendar([0, 1, 2, 3, 4, 5]);
    const who = { frequency: 5, focusPreset: 'upper', experience: 'avansat', age: 35 };
    const last = [session(PULL, -7), session(PUSH, -6), session(PULL, -4), session(PUSH, -3), session(LEGS, -1)];
    expect(await type([...last, session(PULL, 0), session(PUSH, 1), session(PULL, 2)], 3, who)).not.toBe('PULL');
  });
});

// dp_rest_day_next_day_relay_v1 (2026-12-24): the rest card's session on Wednesday of an upper / lower week was
// the upper day, and Thursday was the upper day again. The lifts and sets are the ones
// the simulated man of 28 logged that Monday and Tuesday.
describe('a rest day trained without switching it on', () => {
  const who = { frequency: 4 };
  const MONDAY = [['Triceps Press Machine', 3], ['Neutral-Grip Lat Pulldown', 3], ['Hammer Strength Row', 3], ['Incline DB Press', 3], ['Converging Chest Press', 3], ['Behind-the-Back Cable Lateral', 4], ['Machine Seated Curl', 4]];
  const TUESDAY = [['Hack Squat Machine', 3], ['Romanian Deadlift', 3], ['Glute Drive Machine', 3], ['Leg Extension', 2], ['Standing Calf Raise Machine', 3], ['Hack Squat Calf Raise', 3], ['Cable Crunch Kneeling', 4]];
  const before = [...FOUR_BEFORE, session(MONDAY, 0), session(TUESDAY, 1)];
  const nextDayOff = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_rest_day_next_day_relay_v1: false }));
  beforeEach(() => calendar(FOUR));

  it("after the engine's own session Thursday is the lower day, and the short upper is still owed on Friday", async () => {
    const extra = await plan(before, 2, who, { trainOnRestDay: true });
    expect(extra.sessionType).toBe('UPPER');
    const week = [...before, session(extra.exercises.map((/** @type {any} */ e) => [e.name, e.sets]), 2)];
    expect([await type(week, 3, who), await type([...week, session(LOWER, 3)], 4, who)]).toEqual(['LOWER', 'UPPER']);
    nextDayOff();
    expect(await type(week, 3, who)).toBe('UPPER');
  });

  it('a push is no upper day: the back is still trained on Friday', async () => {
    const week = [...before, session(PUSH, 2)];
    expect([await type(week, 3, who), await type([...week, session(LOWER, 3)], 4, who)]).toEqual(['LOWER', 'UPPER']);
    nextDayOff();
    expect(await type(week, 3, who)).toBe('UPPER');
  });

  it('curls with pushdowns or side raises are not the upper day: chest and back keep their Thursday', async () => {
    const [upper, lower] = [[UPPER, [4, 4, 3, 3, 2]], [LOWER, [4, 4, 4, 4]]].map(([lifts, n]) => lifts.map(([name], i) => [name, n[i]]));
    const sixteen = [session(upper, -7), session(lower, -6), session(upper, -4), session(lower, -3), session(upper, 0), session(lower, 1)];
    for (const [done, n] of [[sixteen, 4], [before, 6]]) {
      for (const other of ['Cable Triceps Pushdown Rope', 'DB Lateral Raise']) {
        const week = [...done, session([['Cable Curl', n], [other, n]], 2)];
        expect([await type(week, 3, who), await type([...week, session(UPPER, 3)], 4, who)]).toEqual(['UPPER', 'LOWER']);
      }
      // All three small ones together, 12 sets: chest and back have still rested since Monday.
      const small = [['Cable Curl', 4], ['Cable Triceps Pushdown Rope', 4], ['DB Lateral Raise', 4]];
      expect(await type([...done, session(small, 2)], 3, who)).toBe('UPPER');
      // Chest and triceps are: the chest would be trained two days in a row.
      expect(await type([...done, session([['Incline DB Press', 4], ['Flat Chest Press Machine', 4], ['Cable Triceps Pushdown Rope', 4]], 2)], 3, who)).toBe('LOWER');
      // Rows and curls are: the back, the biggest part of the upper day, was trained the evening before.
      expect(await type([...done, session([['Lat Pulldown', 3], ['Chest-Supported Row', 3], ['Cable Curl', 6]], 2)], 3, who)).toBe('LOWER');
    }
  });

  it('a few sets, legs on Wednesday or a full-body week: the plan stands', async () => {
    const few = [...before, session(UPPER.slice(0, 2).map(([n]) => [n, 3]), 2)];
    expect([await type(few, 3, who), await type(few, 4, who)]).toEqual(['UPPER', 'LOWER']);
    expect(await type([...before, session(LOWER, 2)], 3, who)).toBe('UPPER');
    const full = [0, 2, 4].map((day) => ({ day, cluster: 'full' }));
    const did = (/** @type {number} */ day) => ({ day, ts: day * 24, groups: mainGroups('full'), total: 16, cluster: 'full' });
    expect(relayAfterRestDay({ plan: full, sessions: [did(0), did(1)], from: 2, enginePick: () => 'full', nextDay: true })).toBeNull();
  });
});

describe('the evening after another group', () => {
  const who = { frequency: 4 };
  /** @param {any[]} week @param {number} day */
  const tonight = async (week, day) => {
    const p = await getDailyWorkout({
      user: { frequency: 4, experience: 'intermediar', goal: 'hipertrofie', age: 28, noDirectCore: true },
      recentSessions: week, weights: {}, profileTier: 'T1', flags: {}, meta: {},
    }, at(day, 21), {});
    return { cause: p?.coachAdaptations.find((/** @type {any} */ a) => a.kind === 'second-session')?.cause, type: p?.sessionType, p };
  };
  const MONTUE = [...FOUR_BEFORE, session(UPPER, 0), session(LOWER, 1)];
  beforeEach(() => calendar(FOUR));

  it('legs on Thursday, upper moved to Friday: tonight does not offer the upper day again', async () => {
    const week = [...MONTUE, session(LOWER, 3)];
    expect(await type(week, 4, who)).toBe('UPPER');
    const { cause, type: offered, p } = await tonight(week, 3);
    expect(cause).not.toBe('finish');
    expect(offered).not.toBe('UPPER');
    expect(sets(p, 'spate') + sets(p, 'piept')).toBe(0);
    off();
    expect(await tonight(week, 3)).toMatchObject({ cause: 'finish', type: 'UPPER' });
  });

  it('half of the legs he picked: tonight is the rest of them', async () => {
    const legs = (/** @type {number} */ n) => LOWER.map(([name]) => [name, n]);
    const half = legs(2).filter(([name]) => name !== 'Smith Hip Thrust');
    const week = [session(UPPER, -7), session(legs(3), -6), session(UPPER, -4), session(legs(3), -3), session(UPPER, 0), session(legs(3), 1), session(half, 3)];
    expect(await type(week, 4, who)).toBe('UPPER');
    const { cause, type: offered, p } = await tonight(week, 3);
    expect([cause, offered]).toEqual(['finish', 'LOWER']);
    expect(sets(p, 'fese')).toBeGreaterThanOrEqual(2);
    expect(sets(p, 'spate')).toBe(0);
  });

  it('no day left for the upper work (Friday, the last day): the offer stays', async () => {
    const week = [...MONTUE, session(LOWER, 3), session(LOWER, 4)];
    expect(await tonight(week, 4)).toMatchObject({ cause: 'finish', type: 'UPPER' });
  });

  it('his planned workout stopped early is still offered to finish', async () => {
    expect(await tonight([...MONTUE, session(UPPER.slice(0, 2), 3)], 3)).toMatchObject({ cause: 'finish', type: 'UPPER' });
  });
});

describe('the plan is unchanged', () => {
  it.each([['five days', FIVE, FIVE_BEFORE, [UPPER, LOWER, null, PUSH, PULL, LEGS]], ['four days', FOUR, FOUR_BEFORE, [UPPER, LOWER, null, UPPER, LOWER]]])('trained as planned, %s', async (_n, days, before, lifts) => {
    calendar(days);
    for (const d of days) {
      const week = [...before, ...lifts.slice(0, d).flatMap((l, i) => (l ? [session(l, i)] : []))];
      on();
      const now = await plan(week, d, { frequency: days.length });
      off();
      expect(await plan(week, d, { frequency: days.length })).toEqual(now);
    }
  });

  it('a push day without its triceps lift, or with a back lift on top, is still the push day', () => {
    const week = [[0, 'upper'], [1, 'lower'], [3, 'push'], [4, 'pull'], [5, 'legs']].map(([day, cluster]) => ({ day, cluster }));
    const did = (/** @type {number} */ day, /** @type {string} */ cluster, groups = mainGroups(cluster)) => ({ day, ts: day * 24, groups, total: 16, cluster });
    for (const groups of [['piept', 'umeri'], [...mainGroups('push'), 'spate']]) {
      const sessions = [did(0, 'upper'), did(1, 'lower'), did(3, 'push', groups)];
      expect(relayAfterRestDay({ plan: week, sessions, from: 4, enginePick: () => null, otherGroup: true })).toBeNull();
    }
  });
});
