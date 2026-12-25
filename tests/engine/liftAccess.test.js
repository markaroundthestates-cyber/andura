// Which lifts may reach which person (dp_lift_access_v1): whole weeks composed the way the app does it,
// for a beginner, somebody of 66, somebody back after a break and a friend in a live session.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { composeOn, finish, firstWeek, groupOf, seed, weekSets } from './plan-check/person.js';
import { DB } from '../../src/db.js';
import { DP } from '../../src/engine/dp.js';
import { EXERCISE_METADATA } from '../../src/engine/exerciseLibrary.js';
import { movementKey, poolForGroup } from '../../src/engine/sessionBuilder.js';
import { buildSwapPickList, findRefusalPool } from '../../src/engine/alternativeFinder.js';
import { bodyShareKg } from '../../src/engine/dp/bodyAdded.js';
import { onLadders, otherRungs } from '../../src/engine/dp/bodyweightLadder.js';
import { doseOf } from '../../src/engine/dp/nordicDose.js';
import { resolveSubstitute } from '../../src/engine/dp/painMemory.js';
import { doneLately, keptLifts } from '../../src/engine/regularLifts.js';
import { addMissingEquipmentExercise } from '../../src/engine/schedule/scheduleAdapter.js';
import { isBodyweightExercise } from '../../src/engine/bodyweightLoad.js';
import { isUnsupportedRow } from '../../src/engine/movementExclusion.js';
import { composeLivePlan } from '../../src/react/lib/livePlan';
import { buildSwappedExercise, profileTierNow } from '../../src/react/lib/scheduleAdapterAggregate';
import { sessionListUnderLimits } from '../../src/react/lib/sessionLimits';
import { dedupQueueAfterSwap, recomposeWithBusyTypes, resolveSwapPickList } from '../../src/react/lib/substitution';
import { useWorkoutSwap } from '../../src/react/routes/screens/antrenor/workout/useWorkoutSwap';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';

afterAll(() => { vi.useRealTimers(); localStorage.clear(); });
beforeEach(() => localStorage.clear());

const OFF = { dp_lift_access_v1: false };
const NONE = ['bodyweight'];
const BAR = ['barbell', 'bodyweight'];
const BAR_AND_DB = ['barbell', 'dumbbell', 'bodyweight'];
const DAY = 86400000;
const CHAIR = ['Bench Dip', 'Bench Dip Knees-Bent', 'Bench Dip Feet-on-Floor'];
const NEW_PRESSES = ['Bradford Press', 'Bradford Press DB', 'Klokov Press', 'Snatch-Grip Push Press', 'Cuban Press'];
const OWN_WEIGHT_60 = ['Pull-up', 'Chin-up', 'Dip', 'Decline Push-up', 'Glute-Ham Raise', 'Nordic Hamstring Curl'];
const HINGE = /deadlift|\brdl\b|good morning/i;

const person = (days, equipmentProfile, data = {}, sex = 'm') =>
  ({ days, sex, data: { experience: 'intermediar', age: 30, ...(equipmentProfile ? { equipmentProfile } : {}), ...data } });
const names = (week) => week.flatMap((w) => w.exercises.map((e) => e.engineName));
const at = (d) => new Date(2026, 8, 7 + d, 18).getTime();
/** As the app logs it: the share of his own body counts. */
const logged = (n, kg) => (isBodyweightExercise(n) ? bodyShareKg(n) : 0) + kg;
/** [weekday offset, [[lift, kg, reps]], more] of finished sessions, three sets each. */
function history(sessions) {
  const logs = [];
  const hist = sessions.map(([d, lifts, more = {}]) => {
    const start = at(d);
    const exercises = lifts.map(([n, kg, reps], j) => {
      const w = logged(n, kg);
      const sets = [0, 1, 2].map((s) => ({ kg: w, reps, rating: 'potrivit', timestamp: start + (j * 3 + s) * 150000 }));
      for (const s of sets) logs.push({ ex: n, w, reps: String(reps), rpe: 7.5, ts: s.timestamp, session: start });
      return { exerciseId: n, exerciseName: n, engineName: n, sets, totalVolume: w * reps * 3, peakOneRM: Math.round(w * (1 + reps / 30)) };
    });
    return { title: 'x', meta: '', ts: start + 3600000, sessionStart: start, durationMin: 60, exercises, ...more };
  });
  DB.set('logs', logs.sort((a, b) => b.ts - a.ts));
  useWorkoutStore.setState({ sessionsHistory: hist.sort((a, b) => a.ts - b.ts) });
}
/** The week of somebody with this history, each day done as planned. */
async function weekAfter(p, sessions, flags) {
  await seed(p, flags);
  history(sessions);
  const week = [];
  for (const d of { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 6: [0, 1, 2, 3, 4, 5] }[p.days]) {
    const plan = await composeOn(d);
    if (!plan) continue;
    week.push(plan);
    finish({ ...plan, exercises: plan.exercises.map((e) => ({ ...e, targetKg: logged(e.engineName, e.targetKg || 0) })) });
    await new Promise((r) => setTimeout(r, 20));
  }
  return week;
}
const row = (ex, reps, daysAgo, now, w = 20) => ({ ex, w, reps: String(reps), rpe: 7.5, ts: now - daysAgo * DAY });
const threeSets = (ex, reps, daysAgo, now) => [0, 1, 2].map((k) => ({ ...row(ex, reps, daysAgo, now), ts: now - daysAgo * DAY - k * 150000 }));

describe('A1 the bench dips are only his own pick', () => {
  const people = [person(3, NONE, { experience: 'incepator', age: 28 }, 'f'), person(3, NONE, { experience: 'incepator', age: 66 }, 'f'), person(4, NONE, { focusPreset: 'arms' }, 'f')];

  it('no equipment: never in a plan, and the triceps keep their sets', async () => {
    const before = [];
    for (const p of people) {
      const off = await weekAfter(p, [], OFF);
      const on = await weekAfter(p, []);
      before.push(...names(off).filter((n) => CHAIR.includes(n)));
      expect(names(on).filter((n) => CHAIR.includes(n))).toEqual([]);
      expect(weekSets(on).triceps ?? 0).toBeGreaterThanOrEqual(weekSets(off).triceps ?? 0);
    }
    expect(before.length).toBeGreaterThan(0);
  }, 60000);

  const now = at(0);
  const rung = (rows, who = { bodyweightKg: 64, sex: 'f', age: 28, experience: 'beginner' }) => onLadders([{ name: 'Diamond Push-up', sets: 3 }], {
    who, rowsOf: (n) => rows.filter((r) => r.ex === n), allowed: (n) => !CHAIR.includes(n), now,
  }).map((e) => `${e.name} ${e.sets}x${e.ownReps?.reps}`);

  it('the weakest open with the hands close on a wall or a table', () => {
    expect(rung([])[0]).toMatch(/^Close-Grip Incline Push-up 3x/);
  });

  it('who logged chair dips goes on from there: same version at 10, the next one after three sets of 15', () => {
    expect(rung(threeSets('Bench Dip Knees-Bent', 10, 3, now))).toEqual(['Close-Grip Incline Push-up 3x11']);
    expect(rung(threeSets('Bench Dip Knees-Bent', 15, 3, now))[0]).toMatch(/^Knee Diamond Push-up 3x/);
  });

  it('no ladder and no swap list names one', async () => {
    await seed(people[0]);
    for (const n of ['Diamond Push-up', 'Knee Diamond Push-up', 'Close-Grip Incline Push-up', 'Dip', 'Lying Triceps Extension EZ-bar']) {
      expect(otherRungs(n).filter((x) => CHAIR.includes(x)), n).toEqual([]);
      expect(resolveSwapPickList(n, 0, [n]).rows.map((r) => r.engineName).filter((x) => CHAIR.includes(x)), n).toEqual([]);
    }
  }, 30000);
});

describe('A2 five more presses are only his own pick', () => {
  const pool = (group, logged) => [1, 2, 3].flatMap((tier) => [['barbell'], ['dumbbell'], ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight']]
    .flatMap((gym) => poolForGroup(group, new Set(gym), tier, 3, new Set(logged), 7, null, null, null, true).map((e) => e.name)));

  it('not in a pool though he logged them, not a stand-in, not a swap', () => {
    for (const n of [...NEW_PRESSES, ...CHAIR]) {
      expect(EXERCISE_METADATA[n], n).toBeTruthy();
      expect(pool(EXERCISE_METADATA[n].muscle_target_primary, [n]), n).not.toContain(n);
    }
    for (const ex of Object.keys(EXERCISE_METADATA).filter((n) => ['umeri', 'triceps'].includes(EXERCISE_METADATA[n].muscle_target_primary))) {
      const offers = [resolveSubstitute(ex, 'umeri'), ...buildSwapPickList(ex).items.map((x) => x.name), ...findRefusalPool(ex).candidates.map((x) => x.name)];
      expect(offers.filter((n) => n !== ex && [...NEW_PRESSES, ...CHAIR].includes(n)), ex).toEqual([]);
    }
  });
});

describe('A3 one set does not bring back a lift the coach would not choose', () => {
  const few = [['DB Row', 26, 10], ['Flat Barbell Bench', 60, 8], ['DB Curl Standing', 12, 12]];
  const once = (more) => [[-7, few], [-4, [['Weighted Pull-up', 5, 6]], more]];

  it('a Weighted Pull-up tried once by somebody in his first months', async () => {
    const p = person(4, BAR_AND_DB, { focusPreset: 'back' });
    expect(names(await weekAfter(p, once(), OFF))).toContain('Weighted Pull-up');
    expect(names(await weekAfter(p, once()))).not.toContain('Weighted Pull-up');
    // Twice, a week apart: his. With a friend: people compromise there.
    const twice = [[-14, [['Weighted Pull-up', 5, 6]]], ...once()];
    expect(names(await weekAfter(p, twice))).toContain('Weighted Pull-up');
    expect(names(await weekAfter(p, [[-14, [['Weighted Pull-up', 5, 6]], { withFriends: true }], ...once({ withFriends: true })]))).not.toContain('Weighted Pull-up');
  }, 60000);

  it('says advanced, lifts like less: what he did alone lately goes on; with a friend, or six weeks ago, it does not', async () => {
    const p = person(4, BAR_AND_DB, { experience: 'avansat', focusPreset: 'back' });
    const at4 = (d, more) => [...[-44, -30, -14, -7].map((x) => [x, few]), [d, [['Weighted Pull-up', 5, 6]], more]];
    const back = async (d, more, flags) => names(await weekAfter(p, at4(d, more), flags)).includes('Weighted Pull-up');
    expect(await back(-4, { withFriends: true }, OFF)).toBe(true);
    expect(await back(-4)).toBe(true);
    expect(profileTierNow()).toBe('T1');
    expect(await back(-4, { withFriends: true })).toBe(false);
    expect(await back(-40)).toBe(false);
    const s = (d, more) => ({ ts: at(d), exercises: [{ engineName: 'OHP', sets: [{}] }], ...more });
    expect([doneLately([s(-20)], at(0)).size, doneLately([s(-21)], at(0)).size, doneLately([s(-4, { liveWith: ['x'] })], at(0)).size, doneLately(null, at(0)).size]).toEqual([1, 0, 0, 0]);
  }, 60000);

  // None of these four is the coach's own choice.
  const main = [['Barbell Back Squat (Low Bar)', 90, 6], ['Paused Bench Press', 65, 6], ['Yates Row', 60, 8], ['Weighted Pull-up', 10, 6]];
  const rest = [['Romanian Deadlift', 80, 8], ['DB Lateral Raise', 10, 12], ['Cable Curl', 25, 12]];
  const weeks = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .flatMap((w) => [[-7 * w, [main[0], main[1], ...rest]], [-7 * w + 3, [main[2], main[3], ...rest]]]);

  it('a year of log with main lifts of his own: he finds them all', async () => {
    const p = person(2, undefined, { experience: 'avansat', age: 40 });
    const off = names(await weekAfter(p, weeks(1, 52), OFF));
    const on = names(await weekAfter(p, weeks(1, 52)));
    const mine = main.map(([n]) => n).filter((n) => off.includes(n));
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(on).toEqual(expect.arrayContaining(mine));
  }, 60000);

  it.each([['three months', 13], ['a year', 53]])('back at home after %s away: every lift he had is there', async (_n, from) => {
    const his = [['Bulgarian Split Squat', 14, 9], ['Pull-up', 0, 7], ['Cossack Squat', 0, 10], ['Flat DB Press', 24, 9], ['DB Romanian Deadlift', 26, 10], ['DB Lateral Raise', 10, 12]];
    const log = Array.from({ length: 12 }, (_, i) => [-7 * (from + i), his]);
    const p = person(4, ['dumbbell', 'bodyweight'], { experience: 'avansat', age: 40 });
    const mine = his.map(([n]) => n);
    const off = names(await weekAfter(p, log, OFF));
    const on = names(await weekAfter(p, log));
    expect(mine.filter((n) => off.includes(n))).toEqual(mine);
    expect(mine.filter((n) => on.includes(n))).toEqual(mine);
  }, 60000);

  it('a lift he tried once a year ago is not his after a break either', () => {
    const groups = (n) => EXERCISE_METADATA[n]?.muscle_target_primary;
    const s = (d, lifts) => ({ ts: at(d), exercises: lifts.map((engineName) => ({ engineName, sets: [{}] })) });
    const old = [s(-300, ['Upright Row']), ...Array.from({ length: 20 }, (_, i) => s(-100 - 7 * i, ['OHP', 'Yates Row']))];
    const kept = keptLifts(old, at(0), groups);
    expect([...kept.keys()].sort()).toEqual(['OHP', 'Yates Row']);
    expect(keptLifts([], at(0), groups)).toBeNull();
  });
});

describe('A4 facts of the library', () => {
  it('levels: a Glute-Ham Raise is advanced, a Copenhagen Plank intermediate', () => {
    expect(EXERCISE_METADATA['Glute-Ham Raise'].skill_level).toBe('advanced');
    expect(EXERCISE_METADATA['Copenhagen Plank'].skill_level).toBe('intermediate');
  });

  it('a Lateral Lunge is a leg lift: its first load is a lunge, not a lateral raise', async () => {
    expect(movementKey('Lateral Lunge', EXERCISE_METADATA['Lateral Lunge'])).toMatch(/lunge/);
    expect(movementKey('Lateral Lunge', EXERCISE_METADATA['Lateral Lunge'])).not.toMatch(/raise/);
    expect(movementKey('DB Lateral Raise', EXERCISE_METADATA['DB Lateral Raise'])).toMatch(/lateral-raise/);
    await seed(person(3));
    const first = (n) => DP.coldStartPopulationSeed(n, 10, { bodyweightKg: 82, sex: 'm', age: 30, experience: 'intermediate' })?.raw ?? 0;
    expect(first('Lateral Lunge')).toBeGreaterThan(8);
    expect(first('Lateral Lunge')).toBeCloseTo(first('Curtsy Lunge'), 5);
  });

  it('a gym week of an intermediate: the Glute-Ham Raise gives its slot to a leg curl, the rest stays', async () => {
    let gone = 0;
    for (const p of [person(3), person(4), person(4, undefined, { goal: 'forta' })]) {
      const off = await weekAfter(p, [], OFF);
      const on = await weekAfter(p, []);
      expect(names(on)).not.toContain('Glute-Ham Raise');
      gone += names(off).filter((n) => n === 'Glute-Ham Raise').length;
      expect(weekSets(on)['picioare-hamstrings']).toBeGreaterThanOrEqual(weekSets(off)['picioare-hamstrings']);
      const extra = names(on).filter((n) => !names(off).includes(n));
      expect(extra.filter((n) => !/Leg Curl/.test(n))).toEqual([]);
    }
    expect(gone).toBeGreaterThan(0);
  }, 60000);

  it('a Cossack Squat is not planned at home, and stays with who does it', async () => {
    const p = person(4, ['dumbbell', 'bodyweight'], { experience: 'avansat' });
    expect(names(await firstWeek(p, OFF))).toContain('Cossack Squat');
    expect(names(await firstWeek(p))).not.toContain('Cossack Squat');
    const his = Array.from({ length: 8 }, (_, i) => [-7 * (i + 1), [['Cossack Squat', 0, 10], ['DB Romanian Deadlift', 26, 10], ['Flat DB Press', 24, 9]]]);
    expect(names(await weekAfter(p, his))).toContain('Cossack Squat');
  }, 60000);
});

describe('A5 the dose of a Nordic curl', () => {
  const NORDIC = 'Nordic Hamstring Curl';
  const p = (goal = 'masa', days = 3, sex = 'm', age = 30) => person(days, BAR, { experience: 'avansat', goal, age }, sex);

  it('first week: 2 sets of 5, once, never beside a heavy hinge, and the hamstrings keep their sets', async () => {
    let seen = 0;
    const read = (week, who) => {
      const wrong = [];
      const its = week.filter((w) => names([w]).includes(NORDIC));
      seen += its.length;
      if (its.length > 1) wrong.push(`${who}: ${its.length} times`);
      for (const w of its) {
        const e = w.exercises.find((x) => x.engineName === NORDIC);
        if (e.sets !== 2 || e.targetReps !== 5) wrong.push(`${who}: ${e.sets}x${e.targetReps}`);
        if (names([w]).some((n) => HINGE.test(n))) wrong.push(`${who}: beside ${names([w]).find((n) => HINGE.test(n))}`);
      }
      return wrong;
    };
    const before = [];
    const after = [];
    for (const [goal, days, sex, age] of [['masa', 6, 'f', 40], ['forta', 6, 'f', 25], ['forta', 4, 'm', 25], ['masa', 6, 'm', 25]]) {
      const off = await weekAfter(p(goal, days, sex, age), [], OFF);
      before.push(...read(off, `${goal} ${days} ${sex}`));
      seen = 0;
      const on = await weekAfter(p(goal, days, sex, age), []);
      after.push(...read(on, `${goal} ${days} ${sex}`));
      if (sex === 'f') expect(seen).toBe(1);
      expect(weekSets(on)['picioare-hamstrings']).toBeGreaterThanOrEqual(Math.min(6, weekSets(off)['picioare-hamstrings']));
    }
    expect(before.length).toBeGreaterThan(4);
    expect(after).toEqual([]);
  }, 90000);

  it('then 2x6, from the fourth session 3 sets of 6 to 8, never over 10', () => {
    const now = at(0);
    const days = (list) => list.flatMap(([reps, ago]) => threeSets(NORDIC, reps, ago, now)).sort((a, b) => b.ts - a.ts);
    expect(doseOf(NORDIC, [], now)).toMatchObject({ sets: 2, ownReps: { reps: 5 } });
    expect(doseOf(NORDIC, days([[5, 7]]), now)).toMatchObject({ sets: 2, ownReps: { reps: 6 } });
    expect(doseOf(NORDIC, days([[6, 7], [5, 14]]), now)).toMatchObject({ sets: 2, ownReps: { reps: 6 } });
    const fourth = doseOf(NORDIC, days([[6, 7], [6, 14], [5, 21]]), now);
    expect(fourth.sets).toBe(3);
    expect(fourth.ownReps.reps).toBe(7);
    expect(doseOf(NORDIC, days([[20, 7], [18, 14], [15, 21]]), now).ownReps.reps).toBeLessThanOrEqual(10);
    expect(doseOf('Seated Leg Curl', [], now)).toBeNull();
  });

  it('back after weeks without it: 2 sets of at most 6 the first time, then his own again', () => {
    const now = at(0);
    const days = (list) => list.flatMap(([reps, ago]) => threeSets(NORDIC, reps, ago, now)).sort((a, b) => b.ts - a.ts);
    const old = [[9, 40], [8, 47], [8, 54], [7, 61]];
    expect(doseOf(NORDIC, days(old), now)).toMatchObject({ sets: 2, ownReps: { reps: 6 } });
    expect(doseOf(NORDIC, days([[6, 3], ...old]), now)).toMatchObject({ sets: 3, ownReps: { reps: 7 } });
    expect(doseOf(NORDIC, days([[8, 20], [8, 27], [7, 34]]), now).sets).toBe(3);
  });

  it('who does it every week keeps it, beside a hinge too, at 3 sets of at most 10', async () => {
    const his = Array.from({ length: 8 }, (_, i) => [-7 * (i + 1), [['Nordic Hamstring Curl', 0, 7], ['Romanian Deadlift', 80, 8], ['Flat Barbell Bench', 70, 8]]]);
    const week = await weekAfter(p(), his);
    const e = week.flatMap((w) => w.exercises).filter((x) => x.engineName === NORDIC);
    expect(e.length).toBeGreaterThan(0);
    for (const x of e) { expect(x.sets).toBeLessThanOrEqual(3); expect(x.targetReps).toBeLessThanOrEqual(10); expect(x.targetReps).toBeGreaterThanOrEqual(6); }
  }, 30000);

  it.each([['a bar', BAR], ['dumbbells', ['dumbbell']]])('%s at home: a beginner opens the slider curl at 5 reps', async (_n, eq) => {
    const week = await firstWeek(person(4, eq, { experience: 'incepator', goal: 'masa' }), undefined, { log: true });
    const slides = week.flatMap((w) => w.exercises).filter((e) => e.engineName === 'Slider Hamstring Curl');
    expect(slides.length).toBeGreaterThan(0);
    for (const e of slides) expect(e.targetReps).toBe(5);
  }, 30000);

  it('a Glute-Ham Raise opens at 5 reps', async () => {
    const week = await weekAfter(person(4, undefined, { experience: 'avansat', goal: 'masa' }), []);
    const first = week.flatMap((w) => w.exercises).find((e) => e.engineName === 'Glute-Ham Raise');
    expect(first?.targetReps).toBe(5);
  }, 30000);
});

describe('A6 from 60 on a lift of his own whole body waits for his first set', () => {
  const old = (days, eq, data = {}) => person(days, eq, { age: 66, ...data });

  it.each([['a bar', BAR], ['a bar and dumbbells', BAR_AND_DB], ['a gym', undefined], ['no equipment', NONE]])('%s: none of them in the first week, no muscle loses sets', async (_n, eq) => {
    let before = 0;
    for (const experience of ['intermediar', 'avansat']) for (const focusPreset of ['balanced', 'back']) {
      const off = await firstWeek(old(4, eq, { experience, focusPreset }), OFF);
      const on = await firstWeek(old(4, eq, { experience, focusPreset }));
      before += names(off).filter((n) => OWN_WEIGHT_60.includes(n)).length;
      expect(names(on).filter((n) => OWN_WEIGHT_60.includes(n))).toEqual([]);
      for (const g of ['spate', 'piept', 'picioare-hamstrings']) expect(weekSets(on)[g] ?? 0, g).toBeGreaterThanOrEqual(weekSets(off)[g] ?? 0);
    }
    if (eq) expect(before).toBeGreaterThan(0);
  }, 90000);

  it('a beginner of 66 gets no walking lunge; one of 40 may', async () => {
    const walking = (week) => names(week).filter((n) => /Walking Lunge/.test(n));
    const p = (age) => person(4, ['dumbbell', 'bodyweight'], { experience: 'incepator', age, focusPreset: 'lower' }, 'f');
    expect(walking(await firstWeek(p(66), OFF)).length).toBeGreaterThan(0);
    expect(walking(await firstWeek(p(66)))).toEqual([]);
    expect(walking(await firstWeek(p(40)))).toEqual(walking(await firstWeek(p(40), OFF)));
  }, 60000);

  it('the pull-ups he does every week stay his at 66', async () => {
    const his = Array.from({ length: 8 }, (_, i) => [-7 * (i + 1), [['Pull-up', 0, 7], ['Dip', 0, 8], ['Romanian Deadlift', 60, 8]]]);
    const week = names(await weekAfter(old(3, BAR), his));
    expect(week).toContain('Pull-up');
    expect(week).toContain('Dip');
  }, 30000);

  it('the question "ready to try it without help?" still comes at 66', async () => {
    const his = Array.from({ length: 9 }, (_, i) => [[-7 * (i + 1), 1], [-7 * (i + 1) + 3, 1]]).flat()
      .map(([d]) => [d, [['Band-Assisted Pull-up', 10, 10], ['Flat DB Press', 24, 9], ['Romanian Deadlift', 60, 8]]]);
    const asked = (await weekAfter(old(4, undefined, { weight: 80 }), his)).map((w) => w.liftProposal).filter(Boolean);
    expect(asked[0]).toMatchObject({ from: 'Band-Assisted Pull-up', to: 'Pull-up', reason: 'free' });
  }, 30000);

  it('the swap list shows them, last, and never picks one for him', async () => {
    await seed(old(3, undefined, { experience: 'avansat' }));
    const lists = ['Lat Pulldown', 'Barbell Row', 'Flat DB Press', 'Cable Triceps Pushdown Rope', 'Seated Leg Curl', 'Romanian Deadlift'].map((n) => resolveSwapPickList(n, 0, [n]).rows);
    const rows = lists.flat().filter((r) => OWN_WEIGHT_60.includes(r.engineName));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => r.prePick)).toEqual([]);
    for (const l of lists) expect(OWN_WEIGHT_60).not.toContain(l[0]?.engineName);
  }, 30000);

  // The roads that put a lift in without showing a list.
  const day = (lifts) => lifts.map((n, i) => buildSwappedExercise(n, i, '', 3));
  const engineNames = (list) => list.map((e) => e.engineName);
  /** "Aparat lipsa" on slot i, confirmed: the day after it. */
  const missing = (lifts, i = 0) => {
    let list = day(lifts);
    const { result } = renderHook(() => useWorkoutSwap({
      exercises: list, safeExIdx: i, currentExercise: list[i], refusalTriedByEx: {}, currentSetIdx: 0,
      markRefusalTried: vi.fn(), swapExercise: vi.fn(), dropExercise: vi.fn(), deferExercise: vi.fn(),
      setExercises: (f) => { list = f(list); }, bumpActivity: vi.fn(), advanceOrFinish: vi.fn(), navigate: vi.fn(),
    }));
    act(() => { result.current.handleConfirmMissing(); });
    return engineNames(list);
  };

  it('"Aparat lipsa" on a pulldown: a row, not the pull-up he never did', async () => {
    const gym = ['Lat Pulldown', 'T-Bar Row Machine', 'Flat Chest Press Machine'];
    for (const experience of ['intermediar', 'avansat']) {
      await seed(old(3, undefined, { experience }), OFF);
      expect(missing(gym)[0], experience).toMatch(/^(Weighted )?Pull-up$/);
      await seed(old(3, undefined, { experience }));
      const mine = missing(gym);
      expect(mine[0], experience).toBe('Chest-Supported Row');
      // Two rows now: the second one does not turn into another pulldown.
      expect(mine.filter((n) => /Pull-up|Pulldown/.test(n) && !/Band/.test(n)), experience).toEqual([]);
    }
    // At 40, and at 66 once he does them, the pull-up is as good as before.
    await seed(person(3));
    expect(missing(gym)[0]).toBe('Pull-up');
    await seed(old(3));
    history([[-7, [['Pull-up', 0, 7]]]]);
    expect(missing(gym)[0]).toBe('Pull-up');
  }, 30000);

  it('machines busy, on the assisted dips: dumbbells, not a free dip', async () => {
    const gym = ['Assisted Dip Machine', 'Flat Chest Press Machine', 'Lat Pulldown'];
    await seed(old(3), OFF);
    expect(engineNames(recomposeWithBusyTypes(day(gym), ['machine']))[0]).toBe('Dip');
    await seed(old(3));
    expect(engineNames(recomposeWithBusyTypes(day(gym), ['machine']))).toEqual(['Incline DB Press', 'Flat DB Press', 'Lat Pulldown']);
  }, 30000);

  it('a swap that doubles a later row leaves that row, rather than a pull-up', async () => {
    // Without the shrug, the pull-up is the only other back lift a bar gives.
    const swapped = () => {
      addMissingEquipmentExercise('BB Shrug', 'workout');
      return dedupQueueAfterSwap(day(['Barbell Row', 'Inverted Row Bar']), 0, 'Barbell Row');
    };
    await seed(old(3, BAR), OFF);
    expect(engineNames(swapped())[1]).toBe('Pull-up');
    await seed(old(3, BAR));
    expect(engineNames(swapped())[1]).toBe('Inverted Row Bar');
  }, 30000);

  it('no equipment, the easier version excluded: the harder one is listed, not picked for him', async () => {
    const list = (n) => resolveSwapPickList(n, 0, [n]).rows.map((r) => r.engineName + (r.prePick ? ' *' : ''));
    const limited = () => sessionListUnderLimits(day(['Wall Pike Push-up']), {})[0];
    for (const flags of [OFF, undefined]) {
      await seed(old(3, NONE), flags);
      addMissingEquipmentExercise('Knee Push-up', 'workout');
      addMissingEquipmentExercise('Wall Pike Push-up', 'workout');
      expect(list('Push-up')).toEqual(flags ? ['Decline Push-up *', 'Incline Push-up'] : ['Incline Push-up *', 'Decline Push-up']);
      expect(list('Wall Pike Push-up')).toEqual([flags ? 'Pike Push-up *' : 'Pike Push-up']);
      if (flags) expect(limited().engineName).toBe('Pike Push-up');
      else expect(limited()).toMatchObject({ engineName: 'Wall Pike Push-up', sets: 0 });
    }
  }, 30000);
});

describe('A7 a guest in a live session', () => {
  const HOST = ['Barbell Back Squat (High Bar)', 'Romanian Deadlift', 'Flat Barbell Bench', 'Weighted Pull-up', 'Behind-the-Neck Press', 'Nordic Hamstring Curl', 'Bench Dip'];
  const live = (lifts = HOST) => ({ host: 'h', hostName: 'Ana', title: 'W', startedAt: 1, exercises: lifts.map((engineName) => ({ engineName, sets: 3 })) });
  const guest = async (data, flags) => { await seed(person(3, undefined, data), flags); return composeLivePlan(live()).exercises; };

  it.each([['a beginner of 28', { experience: 'incepator', age: 28 }], ['an advanced lifter of 66, first time', { experience: 'avansat', age: 66 }]])('%s gets his best alternative on the same slot', async (_n, data) => {
    const bad = ['Weighted Pull-up', 'Behind-the-Neck Press', 'Nordic Hamstring Curl', 'Bench Dip'];
    expect((await guest(data, OFF)).map((e) => e.engineName)).toEqual(HOST);
    const mine = await guest(data);
    expect(mine.map((e) => e.liveOf)).toEqual(HOST);
    expect(mine.map((e) => e.engineName).filter((n) => bad.includes(n))).toEqual([]);
    for (const e of mine) {
      if (!bad.includes(e.liveOf)) { expect(e.engineName).toBe(e.liveOf); continue; }
      expect(e.swapReason).toBeTruthy();
      expect(groupOf(e), e.liveOf).toBe(EXERCISE_METADATA[e.liveOf].muscle_target_primary);
      expect(e.sets).toBeLessThanOrEqual(3);
    }
  }, 30000);

  it('a lift he does regularly always passes', async () => {
    await seed(person(3, undefined, { experience: 'avansat', age: 66 }));
    history(Array.from({ length: 8 }, (_, i) => [-7 * (i + 1), [['Weighted Pull-up', 5, 6], ['Nordic Hamstring Curl', 0, 7], ['Flat Barbell Bench', 70, 8]]]));
    const mine = composeLivePlan(live()).exercises.map((e) => e.engineName);
    expect(mine).toEqual(expect.arrayContaining(['Weighted Pull-up', 'Nordic Hamstring Curl', 'Flat Barbell Bench']));
    expect(mine).not.toContain('Behind-the-Neck Press');
  }, 30000);

  it('a lift his own plan gave him last week passes, though light first loads read him lower than he says', async () => {
    const week = await weekAfter(person(4, ['dumbbell', 'bodyweight']), []);
    expect(names(week)).toContain('Bulgarian Split Squat');
    expect(profileTierNow()).toBe('T0');
    expect(names([composeLivePlan(live(['Bulgarian Split Squat']))])).toEqual(['Bulgarian Split Squat']);
    // Never done: above what he lifts.
    expect(names([composeLivePlan(live(['Front Squat']))])).not.toContain('Front Squat');
  }, 30000);

  describe('at the home of a host with a bar', () => {
    const BAR_DAY = ['Flat Barbell Bench', 'Barbell Row', 'Pull-up', 'OHP', 'Pike Push-up', 'EZ-bar Preacher Curl', 'Lying Triceps Extension EZ-bar'];
    const mine = async (data, sore, lifts = BAR_DAY) => {
      await seed(person(3, undefined, data));
      if (sore) DB.set('pain-cdl', [{ type: 'pain', region: sore, intensity: 2, ts: Date.now() }]);
      return names([composeLivePlan(live(lifts))]);
    };
    const move = (n) => movementKey(n, EXERCISE_METADATA[n]);

    it('with a sore shoulder: a push-up, not a machine', async () => {
      const got = await mine({}, 'umar-drept');
      expect(got).toHaveLength(BAR_DAY.length);
      expect(got[0]).toBe('Push-up');
      expect(got.map((n) => EXERCISE_METADATA[n].equipment_type)).not.toContain('machine');
      // A cable in the host's day: he trains in a gym.
      expect((await mine({}, 'umar-drept', [...BAR_DAY, 'Cable Crunch Kneeling']))[0]).toBe('Flat Chest Press Machine');
    }, 30000);

    it('a push-up he cannot do for a whole set comes in the version he can', async () => {
      const got = async (data, sore, lift, sex) => {
        await seed(person(3, undefined, data, sex));
        if (sore) DB.set('pain-cdl', [{ type: 'pain', region: sore, intensity: 2, ts: Date.now() }]);
        const e = composeLivePlan(live([lift, 'Barbell Row', 'EZ-bar Preacher Curl'])).exercises[0];
        return `${e.engineName} x${e.targetReps}${e.repsBand ? ` (${e.repsBand})` : ''}`;
      };
      expect(await got({ experience: 'incepator', age: 63 }, null, 'Incline Barbell Bench', 'f')).toBe('Wall Push-up x12');
      expect(await got({ age: 35 }, 'lombar', 'OHP', 'f')).toBe('Wall Pike Push-up x12');
      // He can do a set of these: the lift stays.
      expect(await got({}, 'umar-drept', 'Flat Barbell Bench', 'm')).toMatch(/^Push-up x12/);
    }, 30000);

    it('a beginner gets what the floor and that bar can do, not a cable or a dumbbell', async () => {
      const got = await mine({ experience: 'incepator', age: 70 }, null, ['Pull-up', 'Incline Barbell Bench', 'Meadows Row', 'Dip', 'OHP', 'Lying Triceps Extension EZ-bar']);
      expect(got.filter((n) => !['barbell', 'bodyweight'].includes(EXERCISE_METADATA[n].equipment_type))).toEqual([]);
      expect(got).toEqual(expect.arrayContaining(['Inverted Row Bar', 'Wall Pike Push-up']));
    }, 30000);

    it('at 61 no row bent over before the squat', async () => {
      expect(await mine({ age: 61 }, null, ['Pull-up', 'Barbell Back Squat (High Bar)', 'Romanian Deadlift']))
        .toEqual(['Inverted Row Bar', 'Barbell Back Squat (High Bar)', 'Romanian Deadlift']);
    }, 30000);

    it('a host with dumbbells and bands only: nothing that needs a bench for the hips or a pull-up bar', async () => {
      const day = ['Goblet Squat', 'Band Leg Curl', 'Glute Walking Lunge', 'Standing DB Calf Raise'];
      expect(await mine({ age: 28 }, null, day)).toEqual(['Goblet Squat', 'DB Romanian Deadlift', 'Glute Walking Lunge', 'Standing DB Calf Raise']);
    }, 30000);

    it('a beginner of 66 gets one shoulder press and one row with nothing under the chest, not two', async () => {
      const got = await mine({ experience: 'incepator', age: 66 });
      expect(got).toHaveLength(BAR_DAY.length);
      expect(got.filter((n) => move(n) === move('OHP'))).toEqual(['DB Shoulder Press']);
      expect(got.filter(isUnsupportedRow)).toEqual(['Barbell Row']);
    }, 30000);
  });
});

describe('A8 dumbbells before the bar bench at home', () => {
  const BENCH = ['Flat Barbell Bench', 'Incline Barbell Bench', 'Close-Grip Bench Press', 'Decline Barbell Bench'];
  it.each([['a beginner of 28', { experience: 'incepator', age: 28 }], ['an intermediate of 66, first time', { age: 66 }]])('%s with a bar and dumbbells', async (_n, data) => {
    let before = 0;
    for (const days of [3, 4]) {
      const off = await firstWeek(person(days, BAR_AND_DB, data), OFF);
      const on = await firstWeek(person(days, BAR_AND_DB, data));
      before += names(off).filter((n) => BENCH.includes(n)).length;
      expect(names(on).filter((n) => BENCH.includes(n))).toEqual([]);
      expect(names(on).some((n) => ['Flat DB Press', 'Incline DB Press'].includes(n))).toBe(true);
      expect(weekSets(on).piept).toBeGreaterThanOrEqual(Math.min(8, weekSets(off).piept));
    }
    expect(before).toBeGreaterThan(0);
  }, 60000);

  it('with only a bar, in a gym, or past the first months the bar bench stays', async () => {
    for (const p of [person(3, BAR), person(3, BAR_AND_DB), person(3, undefined, { experience: 'incepator' })]) {
      const bench = (w) => names(w).filter((n) => BENCH.includes(n));
      expect(bench(await firstWeek(p))).toEqual(bench(await firstWeek(p, OFF)));
    }
  }, 60000);
});
