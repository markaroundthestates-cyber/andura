// dp_pain_safer_lift_v1 - what replaces a lift after a pain report, on whole weeks composed the way the app
// does it. The lists here are names, not the engine's own rules, so a rule that lets one through fails.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { composeOn, finish, groupOf, seed, weekSets } from './plan-check/person.js';
import { recordPainReport } from '../../src/engine/injuredDayCap.js';
import { painSwapMap, pinPain } from '../../src/engine/dp/painMemory.js';
import { mayGetLift } from '../../src/engine/sessionBuilder.js';
import { findProposal } from '../../src/engine/liftProposal.js';
import { weeklyMinimums } from '../../src/engine/schedule/weeklyMevFloor.js';
import { bringInGate, buildSwappedExercise, hardLiftsDone } from '../../src/react/lib/scheduleAdapterAggregate';
import { manualSwapRows, recomposeWithBusyTypes, resolveSwapPickList } from '../../src/react/lib/substitution';
import { getTodayWorkout, getWorkoutForDay } from '../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../src/react/lib/planCache';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';
import { leftForNextText } from '../../src/react/lib/leftForNext';
import { useScheduleStore, weekStartIso } from '../../src/react/stores/scheduleStore';
import { setLocale } from '../../src/i18n/index.js';
import { DB } from '../../src/db.js';

const looked = vi.hoisted(() => ({ up: 0 }));
vi.mock('../../src/engine/dp/logIdentity.js', async (load) => {
  const real = await load();
  return { ...real, canonicalLoggedName: (n) => { looked.up += 1; return real.canonicalLoggedName(n); } };
});

afterAll(() => { vi.useRealTimers(); localStorage.clear(); });
beforeEach(() => setLocale('ro'));

const DAYS = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5] };
const HOME = { dumbbells: ['dumbbell', 'bodyweight'], bar: ['barbell', 'bodyweight'], nothing: ['bodyweight'] };
const settle = () => new Promise((r) => setTimeout(r, 30));
const names = (week) => week.flatMap((d) => d.exercises.map((e) => e.engineName));
const setsOf = (week) => ({ ...weekSets(week) });

/** Somebody's week, each day done as planned. `home` = what he has there, none = a gym; `regular` = a week without pain first. */
async function weekOf({ home, regular, pain, flags, data, ...p }) {
  await seed({ ...p, data: { ...data, ...(home ? { equipmentProfile: HOME[home] } : {}) } }, flags);
  const train = async (w) => {
    const out = [];
    vi.setSystemTime(new Date(2026, 8, 7 + w * 7, 8));
    useScheduleStore.setState({ weekStartISO: weekStartIso(), days: Array.from({ length: 7 }, (_, i) => (DAYS[p.days].includes(i) ? 'training' : 'rest')) });
    await settle();
    if (pain && w === (regular ? 1 : 0)) recordPainReport(pain, 2, Date.now());
    for (const d of DAYS[p.days]) {
      const plan = await composeOn(w * 7 + d);
      out.push(plan);
      finish(plan);
      await settle();
    }
    return out;
  };
  if (regular) await train(0);
  return train(regular ? 1 : 0);
}

/** One session of these lifts, by hand. @param {Array<[string, number, number, number] | [string, number[][]]>} lifts name, kg, reps, sets; or name and [kg, reps] of each set */
const did = async (day, lifts, hour = 17) => {
  const start = new Date(2026, 8, 7 + day, hour).getTime();
  let t = start;
  useWorkoutStore.setState({ sessionStart: start, phase: 'logging' });
  vi.setSystemTime(start + 3600000);
  useWorkoutStore.getState().finishSession({ title: 'x', meta: '', ts: start + 3600000, sessionStart: start, exercises: lifts.map(([n, kg, reps, sets, each = Array.isArray(kg) ? kg : Array.from({ length: sets }, () => [kg, reps])]) => (
    { exerciseId: n, exerciseName: n, engineName: n, totalVolume: 0, peakOneRM: 0, sets: each.map(([w, r]) => ({ kg: w, reps: r, rating: 'potrivit', timestamp: (t += 150000) })) })) });
  await settle();
};
const onMonday = async (day) => {
  vi.setSystemTime(new Date(2026, 8, 7 + day, 8));
  useScheduleStore.setState({ weekStartISO: weekStartIso(), days: Array.from({ length: 7 }, (_, i) => ([0, 2, 4].includes(i) ? 'training' : 'rest')) });
  await settle();
};

const OFF = { dp_pain_safer_lift_v1: false };
const HER = { sex: 'f', days: 3, data: { experience: 'incepator', age: 27, goal: 'masa' } };
const HIM = { sex: 'm', days: 4, data: { experience: 'intermediar', age: 41, goal: 'forta' } };
const MUSCLE = { ...HIM, data: { ...HIM.data, goal: 'masa' } };
const OLDER = { sex: 'f', days: 3, data: { experience: 'avansat', age: 66, goal: 'masa', focusPreset: 'lower' } };
const PEOPLE = [
  ['a beginner, gym', { ...HER }],
  ['a regular lifter, gym', { ...HIM, regular: true }],
  ['a woman of 66, gym', { ...OLDER }],
  ['dumbbells at home', { ...HIM, home: 'dumbbells', regular: true }],
  ['a bar at home', { ...HER, days: 4, home: 'bar' }],
  ['nothing at home', { ...HIM, home: 'nothing' }],
];

const BENCHES = ['Flat Barbell Bench', 'Incline Barbell Bench', 'Smith Machine Bench', 'Smith Incline Bench', 'Floor Press Barbell',
  'Close-Grip Bench Press', 'Smith Close-Grip Bench'];
const DIPS = ['Dip', 'Assisted Dip Machine', 'Triceps Dip Machine', 'Triceps Dip Parallel Bars', 'Bench Dip Knees-Bent'];
const OVERHEAD_TRICEPS = ['Cable Overhead Triceps Extension Rope', 'Cable Overhead Triceps Extension EZ-bar',
  'Cable Single-Arm Overhead Triceps Extension', 'DB Overhead Triceps Extension Two-Hand'];
const DEEP_SQUATS = ['Barbell Back Squat (High Bar)', 'Barbell Back Squat (Low Bar)', 'Front Squat', 'Hack Squat Machine', 'Pendulum Squat',
  'Smith Machine Squat', 'Belt Squat', 'Goblet Squat', 'DB Sumo Squat', 'Bulgarian Split Squat', 'Smith Split Squat', 'Cossack Squat'];
const LUNGES = ['Walking Lunge', 'Glute Walking Lunge', 'DB Lunge', 'Reverse Lunge', 'Smith Reverse Lunge'];
const SHOULDER = [...BENCHES, ...DIPS, ...OVERHEAD_TRICEPS, 'DB Fly', 'Cable Crossover High-to-Low', 'Cable Crossover Standing',
  'Incline DB Press', 'Incline Chest Press Machine', 'Decline Push-up', 'Pull-up', 'Weighted Pull-up', 'Band-Assisted Pull-up',
  'Neutral-Grip Pull-up', 'Chin-up', 'Dead Hang', 'Hanging Knee Raise', 'Hanging Leg Raise', 'Barbell Back Squat (Low Bar)',
  'OHP', 'Smith OHP', 'DB Shoulder Press', 'Seated DB Press', 'Machine Shoulder Press', 'Pike Push-up'];
const BACK = ['Barbell Row', 'Pendlay Row', 'Landmine T-Bar Row', 'Meadows Row', 'Kroc Row', 'Yates Row', 'T-Bar Row', 'Smith Machine Row',
  'Walking Lunge', 'Glute Walking Lunge', 'Glute-Focus Step-up', 'OHP', 'Landmine Shoulder Press', 'Romanian Deadlift', 'DB Romanian Deadlift',
  'Barbell Back Squat (High Bar)', 'Barbell Back Squat (Low Bar)', 'Front Squat', 'Goblet Squat', 'Cable Crunch Kneeling', 'Decline Sit-up',
  'Ab Wheel Rollout', 'Hanging Leg Raise', 'Hanging Knee Raise', 'Captains Chair Leg Raise', 'Cable Woodchop High-to-Low', 'Bicycle Crunch',
  'Reverse Crunch'];
/** Region of the report -> the lifts that ask more of it than what stays. */
const HARDER = {
  'umar-drept': SHOULDER,
  gat: SHOULDER,
  'cot-stang': [...DIPS, ...OVERHEAD_TRICEPS, 'Close-Grip Bench Press', 'Smith Close-Grip Bench', 'Lying Triceps Extension EZ-bar',
    'Lying Triceps Extension Barbell', 'DB Lying Triceps Extension', 'Diamond Push-up', 'Knee Diamond Push-up', 'EZ-bar Preacher Curl',
    'DB Preacher Curl', 'Machine Preacher Curl', 'Chin-up', 'Reverse Curl EZ-bar'],
  lombar: BACK,
  spate: BACK,
  'incheietura-dreapta': ['Cable Wrist Curl', 'Reverse Wrist Curl Cable', 'Wrist Curl DB Seated Palms-Up', 'Wrist Roller', 'Front Squat',
    'Barbell Curl Standing', 'EZ-bar Curl Standing', 'EZ-bar Preacher Curl', 'Reverse Curl EZ-bar', 'Push-up', 'Knee Push-up',
    'Decline Push-up', 'Diamond Push-up', 'Knee Diamond Push-up', 'Pike Push-up', 'Bench Dip Knees-Bent'],
  sold: [...DEEP_SQUATS, ...LUNGES, 'Copenhagen Plank', 'Adduction Machine', 'Glute-Focus Step-up'],
  'genunchi-stang': [...DEEP_SQUATS, ...LUNGES, 'Leg Extension', 'Leg Press', '45-Degree Leg Press'],
  'glezna-dreapta': [...LUNGES, 'Glute-Focus Step-up', 'Standing Calf Raise Machine', 'Smith Standing Calf Raise', 'Standing DB Calf Raise',
    'Donkey Calf Raise', 'Hack Squat Calf Raise', 'Single-Leg Calf Raise Bodyweight', 'Standing Single-Leg Calf Raise', 'Calf Raise Bodyweight'],
  piept: [...BENCHES, ...DIPS, 'DB Fly', 'Cable Fly', 'Pec Deck / Cable Fly', 'Cable Crossover High-to-Low', 'Cable Crossover Standing'],
};

describe('after a pain report no lift is harder on the painful part than before it', () => {
  it('the lists name lifts these people do without pain', async () => {
    const seen = new Set();
    for (const [, p] of PEOPLE) for (const n of names(await weekOf(p))) seen.add(n);
    for (const [region, harder] of Object.entries(HARDER)) expect(harder.filter((n) => seen.has(n)), region).not.toEqual([]);
  }, 60000);

  it.each(Object.keys(HARDER))('%s: not planned, not offered as a swap', async (region) => {
    for (const [who, p] of PEOPLE) {
      const week = await weekOf({ ...p, pain: region });
      expect(names(week).filter((n) => HARDER[region].includes(n)), who).toEqual([]);
      expect(week.every((d) => d.exercises.length > 0), who).toBe(true);
      const day = week.at(-1).exercises.map((e) => e.engineName);
      const offered = day.flatMap((n, i) => [...resolveSwapPickList(n, i, day).rows, ...manualSwapRows(n, i)].map((r) => r.engineName));
      expect(offered.filter((n) => HARDER[region].includes(n)), `${who}, swap`).toEqual([]);
    }
  }, 90000);
});

describe('a sore shoulder or neck', () => {
  it.each(['umar-drept', 'gat'])('%s: the chest stays on machines, triceps on pushdowns, at the weekly minimum', async (pain) => {
    const week = await weekOf({ ...MUSCLE, pain });
    const chest = week.flatMap((d) => d.exercises).filter((e) => groupOf(e) === 'piept').map((e) => e.engineName);
    expect(chest.some((n) => ['Flat Chest Press Machine', 'Converging Chest Press'].includes(n))).toBe(true);
    for (const n of chest) expect(['Flat Chest Press Machine', 'Converging Chest Press', 'Pec Deck / Cable Fly', 'Cable Fly', 'Push-up', 'Incline Push-up']).toContain(n);
    for (const e of week.flatMap((d) => d.exercises).filter((x) => groupOf(x) === 'triceps')) expect(e.engineName).toMatch(/Pushdown|Kickback/);
    for (const g of ['piept', 'spate', 'triceps']) expect(setsOf(week)[g], g).toBeGreaterThanOrEqual(weeklyMinimums()[g]);
  }, 30000);

  it('triceps done lying are not what replaces the overhead ones: pushdowns lead', async () => {
    for (const p of [HER, OLDER, { ...OLDER, days: 4 }]) {
      const did = names(await weekOf({ ...p, pain: 'umar-drept' })).filter((n) => groupOf({ engineName: n }) === 'triceps');
      for (const n of did) expect(n).toMatch(/Pushdown|Kickback/);
    }
  }, 30000);

  it('at home the chest does push-ups', async () => {
    for (const home of ['dumbbells', 'bar']) {
      const week = await weekOf({ ...HIM, home, pain: 'umar-drept' });
      const chest = names(week).filter((n) => groupOf({ engineName: n }) === 'piept');
      expect(chest.length, home).toBeGreaterThan(0);
      for (const n of chest) expect(['Push-up', 'Incline Push-up', 'Knee Push-up'], home).toContain(n);
    }
  }, 30000);

  it('the landmine press comes on one day a week, 10 to 15 reps also for strength, and the other days say the shoulders rest', async () => {
    const week = await weekOf({ ...HIM, home: 'bar', pain: 'umar-drept' });
    const press = week.map((d) => d.exercises.filter((e) => e.engineName === 'Landmine Shoulder Press'));
    expect(press.filter((d) => d.length > 0)).toHaveLength(1);
    const [e] = press.flat();
    for (const reps of [e.targetReps, ...(e.setTargets ?? []).map((s) => s.reps)]) {
      expect(reps).toBeGreaterThanOrEqual(10);
      expect(reps).toBeLessThanOrEqual(15);
    }
    expect(week.some((d) => d.painLeftOut?.includes('umeri'))).toBe(true);
    // Done for this week: the swap sheet does not bring it back on another day.
    expect(resolveSwapPickList('OHP', 0, ['OHP']).rows.map((r) => r.engineName)).not.toContain('Landmine Shoulder Press');
  }, 30000);

  const PRESS = 'Landmine Shoulder Press';
  const repsAsked = (e) => [e.targetReps, ...(e.setTargets ?? []).map((s) => s.reps), ...(e.openKg ? [e.openReps ?? e.targetReps] : [])];
  const kgAsked = (e) => Math.max(e.targetKg, ...(e.setTargets ?? []).map((s) => s.kg));
  it.each(['forta', 'masa'])('somebody who presses 50 to 55 kg for 5 (%s): after the report it is lighter, for 10 to 15 reps, and only the reps climb', async (goal) => {
    await seed({ ...HIM, days: 3, data: { ...HIM.data, goal, equipmentProfile: HOME.bar } });
    for (let w = 0; w < 3; w++) for (const d of [0, 2, 4]) await did(w * 7 + d, [[PRESS, 50 + w * 2.5, 5, 4], ['Barbell Row', 60, 8, 3]]);
    await onMonday(21);
    const before = (await composeOn(21)).exercises.find((e) => e.engineName === PRESS);
    await onMonday(21);
    recordPainReport('umar-drept', 2, Date.now());
    const swapped = buildSwappedExercise(PRESS, 0, '', 3);
    const loads = [];
    for (const w of [3, 4]) {
      await onMonday(w * 7);
      const plan = await composeOn(w * 7);
      const e = plan.exercises.find((x) => x.engineName === PRESS);
      loads.push(kgAsked(e));
      for (const reps of repsAsked(e)) { expect(reps).toBeGreaterThanOrEqual(10); expect(reps).toBeLessThanOrEqual(15); }
      // Heavier than 55 x 5 allows for 10 easy reps would be about 46.
      expect(kgAsked(e)).toBeLessThanOrEqual(46);
      expect(kgAsked(e)).toBeLessThan(kgAsked(before));
      finish(plan);
      await settle();
    }
    expect(loads[1]).toBeLessThanOrEqual(loads[0]);
    for (const reps of repsAsked(swapped)) expect(reps).toBeGreaterThanOrEqual(10);
    expect(kgAsked(swapped)).toBeLessThanOrEqual(46);
  }, 30000);

  it('his heavy first set and lighter last ones do not come back: every set the same, 10 reps or more', async () => {
    await seed({ ...MUSCLE, days: 3, data: { ...MUSCLE.data, equipmentProfile: HOME.bar } });
    for (let w = 0; w < 3; w++) for (const d of [0, 2, 4]) await did(w * 7 + d, [[PRESS, [[45, 6], [40, 10], [40, 9], [35, 12]]]]);
    await onMonday(21);
    recordPainReport('umar-drept', 2, Date.now());
    const e = (await composeOn(21)).exercises.find((x) => x.engineName === PRESS);
    expect(kgAsked(e)).toBeLessThanOrEqual(40);
    for (const reps of repsAsked(e)) expect(reps).toBeGreaterThanOrEqual(10);
  }, 30000);

  it.each([[8, false], [12, true]])('the empty bar for %i reps before the report: the press stays only from ten on (%s)', async (reps, stays) => {
    await seed({ ...HER, data: { ...HER.data, equipmentProfile: HOME.bar } });
    for (const d of [0, 2, 4]) await did(d, [[PRESS, 20, reps, 3]]);
    await onMonday(7);
    recordPainReport('umar-drept', 2, Date.now());
    const plan = await composeOn(7);
    expect(names([plan]).includes(PRESS)).toBe(stays);
    expect(Boolean(plan.painLeftOut?.includes('umeri'))).toBe(!stays);
    expect(resolveSwapPickList('OHP', 0, ['OHP']).rows.some((r) => r.engineName === PRESS)).toBe(stays);
  }, 30000);

  it('a first landmine press after weeks of standing press: by what he did there, not by his age and weight', async () => {
    await seed({ ...HIM, days: 3, data: { ...HIM.data, equipmentProfile: HOME.bar } });
    for (const d of [0, 2, 4]) await did(d, [['OHP', 37.5, 3, 3], ['Barbell Row', 60, 8, 3]]);
    await onMonday(7);
    recordPainReport('umar-drept', 2, Date.now());
    const e = (await composeOn(7)).exercises.find((x) => x.engineName === PRESS);
    // 37.5 x 3 with one left is about 42.5 kg for one rep: 10 easy ones are under 30 on any press.
    expect(e.targetReps).toBeGreaterThanOrEqual(10);
    expect(e.targetKg).toBeLessThan(30);
  }, 30000);

  it('the evening half after a morning cut short by the shoulder does not go on at the load of the morning', async () => {
    await seed({ ...HIM, days: 3, data: { ...HIM.data, equipmentProfile: HOME.bar } });
    for (let w = 0; w < 3; w++) for (const d of [0, 2, 4]) await did(w * 7 + d, [[PRESS, 55, 5, 4], ['Barbell Row', 60, 8, 3]]);
    await onMonday(21);
    await did(21, [[PRESS, 55, 10, 1]], 7);
    recordPainReport('umar-drept', 2, Date.now());
    vi.setSystemTime(new Date(2026, 8, 28, 18));
    invalidatePlanCache();
    const e = (await getTodayWorkout({})).exercises.find((x) => x.engineName === PRESS);
    expect(e.sets).toBeLessThan(4);
    expect(e.targetReps).toBeGreaterThanOrEqual(10);
    expect(e.targetKg).toBeLessThanOrEqual(46);
  }, 30000);

  it('with only a bar and Monday missed, Wednesday takes the press; on Monday the week shows it once', async () => {
    const days = [0, 2, 4];
    const bar = { ...MUSCLE, days: 3, data: { ...MUSCLE.data, equipmentProfile: HOME.bar } };
    await seed(bar);
    recordPainReport('umar-drept', 2, Date.now());
    const shown = [];
    for (const d of days) shown.push(names([await getWorkoutForDay(d)]).includes(PRESS));
    expect(shown).toEqual([true, false, false]);
    const late = [];
    for (const d of [2, 4]) { const plan = await composeOn(d); late.push(names([plan]).includes(PRESS)); finish(plan); await settle(); }
    expect(late).toEqual([true, false]);
  }, 30000);

  it('an overhead triceps lift swapped in the workout gives a pushdown, not another extension', async () => {
    await seed({ ...HIM, days: 3 });
    recordPainReport('umar-drept', 2, Date.now());
    for (const n of ['Cable Overhead Triceps Extension EZ-bar', 'Cable Overhead Triceps Extension Rope', 'DB Overhead Triceps Extension Two-Hand']) {
      expect(resolveSwapPickList(n, 0, [n]).rows[0].engineName, n).toMatch(/Pushdown/);
    }
  });
});

describe('a second session on the same day', () => {
  it.each([['dumbbells', 'cot-stang', 'intermediar'], ['bar', 'incheietura-dreapta', 'intermediar'], ['nothing', 'cot-stang', 'intermediar', 3]])(
    '%s at home, %s: the muscles that rest are not all there is in it', async (home, pain, experience, days = 4) => {
      await seed({ sex: 'm', days, data: { experience, goal: 'masa', age: 40, equipmentProfile: HOME[home] } });
      recordPainReport(pain, 2, Date.now());
      finish(await composeOn(0));
      await settle();
      vi.setSystemTime(Date.now() + 4 * 3600000);
      invalidatePlanCache();
      const plan = await getTodayWorkout({});
      expect(plan.exercises.length).toBeGreaterThan(1);
      expect(names([plan]).filter((n) => HARDER[pain].includes(n))).toEqual([]);
    }, 30000);
});

describe('a sore elbow', () => {
  it('in a gym biceps and triceps keep their sets, on the rope and on kind curls', async () => {
    const today = await weekOf({ ...HIM, pain: 'cot-stang', flags: OFF });
    const week = await weekOf({ ...HIM, pain: 'cot-stang' });
    for (const g of ['biceps', 'triceps']) expect(setsOf(week)[g], g).toBeGreaterThanOrEqual(setsOf(today)[g]);
    expect(names(week)).toContain('Cable Triceps Pushdown Rope');
    expect(names(week).some((n) => ['Cable Curl', 'Hammer Curl'].includes(n))).toBe(true);
  }, 30000);

  it('at home with dumbbells the triceps rest and the plan says why', async () => {
    const week = await weekOf({ ...HIM, home: 'dumbbells', pain: 'cot-stang' });
    expect(setsOf(week).triceps ?? 0).toBe(0);
    expect(setsOf(week).biceps).toBeGreaterThanOrEqual(weeklyMinimums().biceps);
    const said = week.map((d) => leftForNextText(d)).filter(Boolean);
    expect(said).toContain('Ai spus ca te doare ceva, asa ca azi raman pe data viitoare: tricepsul.');
    setLocale('en');
    expect(week.map((d) => leftForNextText(d)).filter(Boolean)).toContain('You said something hurts, so these wait for next time: triceps.');
  }, 30000);
});

describe('a sore lower back, or lower-back lifts refused', () => {
  const BOTH = [['pain', { pain: 'lombar' }], ['refused', { data: { ...HIM.data, refusedPatterns: ['lumbar'] } }]];

  it.each(BOTH)('%s: in a gym the row has the chest on a pad, the core holds still', async (_, more) => {
    const week = await weekOf({ ...HIM, ...more });
    expect(names(week)).toContain('Chest-Supported Row');
    expect(names(week)).not.toContain('T-Bar Row Machine');
    for (const e of week.flatMap((d) => d.exercises).filter((x) => groupOf(x) === 'core')) expect(e.engineName).toMatch(/Pallof|Plank|Dead Bug/);
    expect(setsOf(week).spate).toBeGreaterThanOrEqual(weeklyMinimums().spate);
  }, 30000);

  it.each(BOTH)('%s: with only a bar the shoulders do pike push-ups, nothing standing overhead', async (_, more) => {
    const week = await weekOf({ ...HIM, home: 'bar', ...more });
    const press = week.flatMap((d) => d.exercises).filter((e) => groupOf(e) === 'umeri').map((e) => e.engineName);
    expect(press.some((n) => ['Pike Push-up', 'Wall Pike Push-up'].includes(n))).toBe(true);
    expect(names(week)).not.toContain('OHP');
  }, 30000);

  it.each(BOTH)('%s: with dumbbells the leg day has more than one lift, the quads their minimum and the core planks', async (_, more) => {
    const week = await weekOf({ ...HIM, home: 'dumbbells', ...more });
    const legs = week.map((d) => d.exercises.filter((e) => /picioare|fese|gambe/.test(groupOf(e)))).filter((d) => d.length > 0);
    for (const d of legs) expect(new Set(d.map((e) => e.engineName)).size).toBeGreaterThan(1);
    expect(setsOf(week)['picioare-quads']).toBeGreaterThanOrEqual(weeklyMinimums()['picioare-quads']);
    expect(names(week)).toContain('Plank');
  }, 30000);
});

describe('a sore wrist, hip, ankle or chest', () => {
  it.each([
    ['sold', 'picioare-quads', undefined], ['sold', 'fese', 'dumbbells'], ['glezna-dreapta', 'gambe', undefined], ['glezna-dreapta', 'gambe', 'dumbbells'],
    ['incheietura-dreapta', 'biceps', 'dumbbells'], ['incheietura-dreapta', 'piept', 'nothing'], ['piept', 'piept', undefined], ['piept', 'piept', 'bar'],
  ])('%s: %s keeps its weekly minimum on a kinder lift (%s)', async (pain, group, home) => {
    const week = await weekOf({ ...HIM, home, pain });
    expect(setsOf(week)[group] ?? 0).toBeGreaterThanOrEqual(weeklyMinimums()[group]);
  }, 30000);

  it('with dumbbells and a sore ankle the calves are done sitting', async () => {
    expect(names(await weekOf({ ...HIM, home: 'dumbbells', pain: 'glezna-dreapta' }))).toContain('Seated DB Calf Raise');
  }, 30000);

  it('a stand-in replaces what the pain took out, it does not bring in a muscle he did not train', async () => {
    const p = { ...HER, days: 4, home: 'bar' };
    const calves = (week) => setsOf(week).gambe ?? 0;
    expect(calves(await weekOf({ ...p, pain: 'glezna-dreapta' }))).toBeLessThanOrEqual(calves(await weekOf(p)));
  }, 30000);
});

describe('one check for every lift the coach brings in from outside the plan', () => {
  it('status, band, level, own-pick list, pain and what he did before', () => {
    const who = { profileTier: 'T0', logged: [] };
    expect(mayGetLift('Seated Leg Curl', who)).toBe(true);
    expect(mayGetLift('Nordic Hamstring Curl', who)).toBe(false); // level
    expect(mayGetLift('Nordic Hamstring Curl', { ...who, logged: ['Nordic Hamstring Curl'] })).toBe(true);
    expect(mayGetLift('Band Leg Curl', { ...who, barred: (n) => n === 'Band Leg Curl' })).toBe(false);
    expect(mayGetLift('T-Bar Row', who)).toBe(false); // not on the coach's list
    expect(mayGetLift('Not A Lift', who)).toBe(false);
    expect(mayGetLift('Seated Leg Curl', { ...who, equipment: { available: ['dumbbell'] } })).toBe(false);
  });

  it('a painful lift stores a substitute he may get, and an older stored one is not planned', async () => {
    await seed(HER);
    pinPain('Glute-Ham Raise', { region: 'genunchi-stang', intensity: 2, nowMs: Date.now() });
    pinPain('T-Bar Row Machine', { region: 'lombar', intensity: 2, nowMs: Date.now() });
    const subs = Object.values(painSwapMap());
    for (const n of ['Nordic Hamstring Curl', 'T-Bar Row', 'Landmine T-Bar Row']) expect(subs).not.toContain(n);
    // One an older version stored, that is only ever his own pick.
    const [key] = Object.keys(localStorage).filter((k) => (localStorage.getItem(k) ?? '').includes('Glute-Ham Raise'));
    DB.set(key, { 'Cable Lateral Raise': { region: 'cot-stang', intensity: 2, pinnedTs: Date.now(), substitute: 'Egyptian Lateral Raise' } });
    expect(painSwapMap()).toEqual({ 'Cable Lateral Raise': 'Egyptian Lateral Raise' });
    const day = names([await composeOn(0)]);
    expect(day).not.toContain('Egyptian Lateral Raise');
    expect(day).not.toContain('Cable Lateral Raise');
  }, 30000);

  it('an intermediate with a bar at home is not handed the weighted pull-up as the first row of a swap', async () => {
    await seed({ ...MUSCLE, data: { ...MUSCLE.data, equipmentProfile: HOME.bar } });
    const rows = resolveSwapPickList('Pull-up', 0, ['Pull-up']).rows.map((r) => r.engineName);
    expect(rows).toContain('Weighted Pull-up'); // his own pick, lower in the list
    expect(rows[0]).toBe('Barbell Row'); // he has no band
    expect(bringInGate()('Weighted Pull-up')).toBe(false);
  });

  it('his whole log is read once for a list, not once for every lift in it', async () => {
    await seed(MUSCLE);
    const plan = await composeOn(0);
    finish(plan);
    await settle();
    const day = plan.exercises.map((e) => e.engineName);
    const reads = (on, ask) => {
      localStorage.setItem('_devFlags', JSON.stringify(on ? {} : OFF));
      const spy = vi.spyOn(DB, 'getShared');
      ask();
      const n = spy.mock.calls.filter(([key]) => key === 'logs').length;
      spy.mockRestore();
      return n;
    };
    looked.up = 0;
    hardLiftsDone();
    expect(looked.up).toBeGreaterThan(0);
    expect(looked.up).toBeLessThanOrEqual(day.length); // each name once, not each set
    const swap = () => resolveSwapPickList(day[0], 0, day);
    expect(swap().rows.length).toBeGreaterThan(3);
    expect(reads(true, swap) - reads(false, swap)).toBeLessThanOrEqual(2);
    const busy = () => recomposeWithBusyTypes(plan.exercises, ['machine']);
    expect(busy().filter((e, i) => e.engineName !== day[i]).length).toBeGreaterThan(1);
    expect(reads(true, busy) - reads(false, busy)).toBeLessThanOrEqual(2);
  }, 30000);

  it('nor once for every lift a plan could propose', async () => {
    const reads = [];
    for (const flags of [undefined, OFF]) {
      await seed({ ...MUSCLE, days: 3 }, flags);
      for (let w = 0; w < 8; w++) for (const d of [0, 2, 4]) await did(w * 7 + d, [['Flat Chest Press Machine', 60, 10, 3], ['Cable Curl', 15, 10, 3], ['Lat Pulldown', 50, 10, 3], ['Leg Press', 120, 10, 3]]);
      await onMonday(56);
      const spy = vi.spyOn(DB, 'getShared');
      const plan = await composeOn(56);
      reads.push(spy.mock.calls.filter(([key]) => key === 'logs').length);
      spy.mockRestore();
      expect(plan.liftProposal).toBeTruthy();
    }
    expect(reads[0] - reads[1]).toBeLessThanOrEqual(3); // over 20 when asked for each lift
  }, 30000);

  it('a stalled cable row is not proposed as the one-arm row over his level', async () => {
    await seed(HIM);
    const nowMs = Date.now();
    const asked = (allowed) => findProposal(['V-Bar Cable Row'], {
      nowMs, firstMs: nowMs - 100 * 86400000, state: { swaps: [], refused: [], refusals: 0, lastAt: 0 },
      regular: new Map([['V-Bar Cable Row', 9]]), lastDone: new Map(), advanced: false, stalledWeeks: () => 5, allowed,
    })?.to;
    expect(asked(() => true)).toBe('Single-Arm Cable Row');
    expect(asked(bringInGate())).toBeUndefined();
  });
});

describe('nobody else notices', () => {
  it.each(PEOPLE)('%s, no pain: the same week with the flag off', async (_, p) => {
    const week = (plans) => plans.map((d) => d.exercises.map((e) => [e.engineName, e.sets, e.targetReps, e.targetKg]));
    expect(week(await weekOf(p))).toEqual(week(await weekOf({ ...p, flags: OFF })));
  }, 30000);
});
