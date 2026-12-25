// dp_session_back_load_v1 (safety review 2026-12-24): how the lifts of one session are combined, ordered
// and dosed. Real planner, invented people with realistic loads.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeOn, finish, firstWeek, groupOf, seed, weekSets } from './plan-check/person.js';
import { DB } from '../../src/db.js';
import { getTodayWorkout } from '../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../src/react/lib/planCache';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';
import { getExerciseMetadata } from '../../src/engine/exerciseLibrary.js';
import { isUnsupportedRow } from '../../src/engine/movementExclusion.js';
import { isBarBench, isBarSquat, isHeavyHinge } from '../../src/engine/dp/backLoad.js';
import { weeklyMinimums } from '../../src/engine/schedule/weeklyMevFloor.js';
import { saveReadiness } from '../../src/engine/readiness.js';
import { incrementRefusal } from '../../src/engine/schedule/scheduleAdapter/refusalFlowStorage.js';

const OFF = { dp_session_back_load_v1: false };
const DAY = 86400000;
const MONDAY = new Date(2026, 8, 7, 8).getTime();
const WEEKDAYS = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5] };
const SQUAT = 'Barbell Back Squat (High Bar)';
const PULL_DAY = [['Romanian Deadlift', 80], ['OHP', 40], [SQUAT, 90]];
const PUSH_DAY = [['Flat Barbell Bench', 70], ['Barbell Row', 60], [SQUAT, 90]];
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

/** Three bar sessions a week for seven weeks, the last one `gap` days before Monday. */
const barHistory = (gap = 2, reps = 8) => Array.from({ length: 21 }, (_, i) =>
  [gap + Math.round(i * 7 / 3), (i % 2 ? PUSH_DAY : PULL_DAY).map(([n, w]) => [n, w, reps])]);

/** @param {Array<[number, Array<[string, number, number]>]>} history days before Monday, lifts @param {number[]} [sets] */
function train(history, sets = [0, 1, 2]) {
  const logs = [];
  const sessions = history.map(([ago, lifts]) => {
    const ts = MONDAY - ago * DAY;
    return { title: 'x', meta: '', ts, sessionStart: ts, rating: 'normala',
      exercises: lifts.map(([ex, w, reps], j) => {
        const done = sets.map((i) => ({ kg: w, reps, rating: 'potrivit', timestamp: ts + (j * 3 + i) * 180000 }));
        for (const s of done) logs.push({ ex, w, reps, rpe: 8, ts: s.timestamp, session: ts, set: 1 });
        return { exerciseId: ex, exerciseName: ex, engineName: ex, sets: done, totalVolume: w * reps * 3, peakOneRM: w * (1 + reps / 30) };
      }) };
  });
  DB.set('logs', logs.sort((a, b) => b.ts - a.ts));
  useWorkoutStore.setState({ sessionsHistory: sessions });
}

const person = (days, data) => ({ days, sex: 'm', data: { experience: 'intermediar', age: 35, goal: 'masa', focusPreset: 'balanced', ...data } });
/** The week of somebody with a history, trained as planned. */
async function week(p, { history = barHistory(), sets, flags, before = () => {}, on = WEEKDAYS[p.days] } = {}) {
  await seed(p, flags);
  train(history, sets);
  const out = [];
  for (const d of on) {
    vi.setSystemTime(MONDAY + d * DAY + 10 * 3600000);
    before();
    const plan = await composeOn(d);
    out.push(plan);
    finish(plan);
    await new Promise((r) => setTimeout(r, 20));
  }
  return out;
}
const names = (plan) => plan.exercises.map((e) => e.engineName);
const kinds = (plan) => [isBarSquat, isHeavyHinge, isUnsupportedRow].filter((is) => names(plan).some(is)).length;

const HOMES = [['a full gym', {}], ['a bar at home', { equipmentProfile: ['barbell'] }], ['a bar and dumbbells', { equipmentProfile: ['barbell', 'dumbbell'] }]];

describe('S1 - at most two of bar squat, heavy hinge and unsupported row', () => {
  it.each(HOMES)('%s: the third is supported, with the same sets, and he keeps his lifts', async (_n, data) => {
    const off = await week(person(3, data), { flags: OFF });
    expect(off.some((p) => kinds(p) === 3)).toBe(true);
    const on = await week(person(3, data));
    expect(Math.max(...on.map(kinds))).toBe(2);
    expect(weekSets(on).spate).toBeGreaterThanOrEqual(weekSets(off).spate);
    const his = [...PULL_DAY, ...PUSH_DAY].map(([lift]) => lift).filter((lift) => off.flatMap(names).includes(lift));
    expect(his).toContain('Barbell Row');
    for (const lift of his) expect(on.flatMap(names)).toContain(lift);
  }, 60000);

  it('two leg-focused days: his row and his deadlift each keep one', async () => {
    const on = await week(person(2, { goal: 'forta', focusPreset: 'lower' }));
    expect(Math.max(...on.map(kinds))).toBe(2);
    for (const lift of ['Barbell Row', 'Romanian Deadlift']) expect(on.flatMap(names)).toContain(lift);
  }, 60000);

  it.each([[30, 3], [45, 2], [60, 2]])('%s minutes, %s days: his row is swapped only in a session that holds all three in the end', async (min, days) => {
    let rows = 0;
    for (const [, data] of HOMES) {
      const p = person(days, { ...data, goal: 'forta' });
      const before = () => useWorkoutStore.getState().setSessionTimeBudgetMin(min);
      const off = await week(p, { before, flags: OFF });
      const on = await week(p, { before });
      expect(Math.max(...on.map(kinds))).toBeLessThanOrEqual(2);
      off.forEach((plan, i) => {
        if (kinds(plan) === 3 || !names(plan).includes('Barbell Row')) return;
        rows++;
        expect(names(on[i])).toContain('Barbell Row');
      });
    }
    expect(rows).toBeGreaterThan(0);
  }, 90000);
});

describe('a lift he refused does not come back as the replacement', () => {
  it.each([
    ['S1', {}, 'Chest-Supported Row'],
    ['S3', { equipmentProfile: ['barbell'] }, 'Slider Hamstring Curl'],
    ['S4', { focusPreset: 'v-taper' }, 'Converging Chest Press'],
  ])('%s %o: %s', async (_n, data, lift) => {
    expect((await week(person(3, data))).flatMap(names)).toContain(lift);
    expect((await week(person(3, data), { before: () => incrementRefusal(lift) })).flatMap(names)).not.toContain(lift);
  }, 60000);
});

it('the evening does not bring the third heavy lift of the day', async () => {
  const day = async (flags) => {
    await seed(person(3, { goal: 'forta' }), flags);
    train(barHistory());
    for (const d of [0, 2]) { finish(await composeOn(d)); await new Promise((r) => setTimeout(r, 20)); }
    const whole = await composeOn(4);
    const morning = { ...whole, exercises: whole.exercises.slice(0, 3) };
    finish(morning);
    await new Promise((r) => setTimeout(r, 20));
    vi.setSystemTime(MONDAY + 4 * DAY + 14 * 3600000);
    invalidatePlanCache();
    return { exercises: [...morning.exercises, ...(await getTodayWorkout({})).exercises] };
  };
  expect(kinds(await day(OFF))).toBe(3);
  expect(kinds(await day())).toBe(2);
}, 60000);

it('the evening half of a day started in the morning gets the same swap and no extra sets', async () => {
  const p = person(3, { equipmentProfile: ['barbell'] });
  const sets = (xs) => xs.reduce((s, e) => s + e.sets, 0);
  const evening = async (flags) => {
    await seed(p, flags);
    train(barHistory());
    for (const d of [0, 2]) { finish(await composeOn(d)); await new Promise((r) => setTimeout(r, 20)); }
    const whole = await composeOn(4);
    finish({ ...whole, exercises: whole.exercises.slice(0, 2) });
    await new Promise((r) => setTimeout(r, 20));
    vi.setSystemTime(MONDAY + 4 * DAY + 14 * 3600000);
    invalidatePlanCache();
    const rest = await getTodayWorkout({});
    // What the morning left, whichever two lifts it opened with.
    expect(sets(rest.exercises)).toBe(sets(whole.exercises.slice(2)));
    return rest;
  };
  const off = await evening(OFF);
  expect(off.coachAdaptations).toContainEqual({ kind: 'second-session', cause: 'finish' });
  expect(names(off).some(isHeavyHinge)).toBe(true);
  const rest = await evening();
  expect(names(rest).some(isHeavyHinge)).toBe(false);
  expect(kinds(rest)).toBeLessThanOrEqual(2);
}, 60000);

it.each([['masa', 'piept'], ['masa', 'umeri'], ['forta', 'umeri']])('three full-body days with a bar, %s: %s gets the slot of a group on its day off', async (goal, short) => {
  // Triceps and hamstrings had 9 sets of their 6, and this group 6 or 3 of its 8.
  const sets = weekSets(await week(person(3, { goal, equipmentProfile: ['barbell'] })));
  for (const g of [short, 'triceps', 'picioare-hamstrings']) expect(sets[g], g).toBeGreaterThanOrEqual(weeklyMinimums()[g]);
}, 60000);

/** Weeks of three full-body days from the first Monday on, each day done as planned: the sets of week `n`. */
const setsOfWeek = async (n, data) => {
  await seed(person(3, data));
  const days = [];
  for (const d of Array.from({ length: n }, (_, w) => WEEKDAYS[3].map((x) => w * 7 + x)).flat()) {
    days.push(await composeOn(d));
    finish(days.at(-1));
    await new Promise((r) => setTimeout(r, 20));
  }
  return weekSets(days.slice(-3));
};

it('at 68, with a cap on the sets of a day, nobody gives a slot for it: triceps and hamstrings keep six sets', async () => {
  const him = { age: 68, weight: 80 };
  expect((await setsOfWeek(4, him))['picioare-hamstrings']).toBe(6);
  expect((await setsOfWeek(5, him)).triceps).toBe(6);
}, 60000);

it.each([['dumbbells', 'picioare-quads', ['dumbbell']], ['a bar and dumbbells', 'biceps', ['barbell', 'dumbbell']]])('the lighter fourth week with %s: %s are not left without a slot', async (_n, g, equipmentProfile) => {
  // One of the three days had none: 6 sets of 8. Nobody is seated later in a deload, and a loaded walk kept its slot.
  const sets = await setsOfWeek(4, { experience: 'avansat', age: 44, goal: 'slabire', weight: 82, equipmentProfile: [...equipmentProfile, 'bodyweight'] });
  for (const m of [g, 'triceps', 'picioare-hamstrings']) expect(sets[m], m).toBeGreaterThanOrEqual(weeklyMinimums()[m]);
}, 60000);

describe('S2 - the squat, then the hinge, then the unsupported row', () => {
  const inOrder = (plan) => {
    const at = names(plan);
    const heavy = at.filter((n) => isBarSquat(n) || isHeavyHinge(n) || isUnsupportedRow(n));
    const rank = heavy.map((n) => (isBarSquat(n) ? 0 : isHeavyHinge(n) ? 1 : 2));
    return !heavy.some(isBarSquat) || rank.every((r, i) => i === 0 || rank[i - 1] <= r);
  };
  it.each(HOMES)('%s', async (_n, data) => {
    expect((await week(person(3, data), { flags: OFF })).every(inOrder)).toBe(false);
    expect((await week(person(3, data))).every(inOrder)).toBe(true);
  }, 60000);
});

describe('S3 - one heavy hinge a week without a leg curl', () => {
  it.each([
    ['a bar', ['barbell']],
    ['dumbbells', ['dumbbell']],
  ])('%s: the other days train the hamstrings with the slider, as many sets', async (_n, equipmentProfile) => {
    const p = person(3, { equipmentProfile });
    const hinges = (w) => w.filter((x) => names(x).some(isHeavyHinge)).length;
    const off = await firstWeek(p, OFF, { log: true });
    expect(hinges(off)).toBeGreaterThan(1);
    const on = await firstWeek(p, undefined, { log: true });
    expect(hinges(on)).toBe(1);
    expect(on.flatMap(names)).toContain('Slider Hamstring Curl');
    expect(weekSets(on)['picioare-hamstrings']).toBeGreaterThanOrEqual(Math.min(6, weekSets(off)['picioare-hamstrings']));
  }, 60000);
});

describe('S4 - the bar bench before what tires it', () => {
  const tires = (n) => !isBarBench(n) && (/\bdips?\b/i.test(n) || getExerciseMetadata(n).muscle_target_primary === 'triceps'
    || (getExerciseMetadata(n).muscle_target_primary === 'umeri' && /press|ohp/i.test(n)));
  const late = (plan, from = 0) => {
    const list = names(plan).slice(from);
    const bench = list.findLastIndex(isBarBench);
    return list.slice(0, Math.max(0, bench)).some(tires);
  };
  it.each(HOMES)('%s', async (_n, data) => {
    expect((await week(person(4, data), { flags: OFF })).some((p) => late(p))).toBe(true);
    expect((await week(person(4, data))).some((p) => late(p))).toBe(false);
  }, 60000);

  it('v-taper: one bench day, then his overhead press opens and the chest press is not under a bar', async () => {
    const [mon, ...rest] = await week(person(3, { focusPreset: 'v-taper' }));
    expect(names(mon)[0]).toBe('Flat Barbell Bench');
    for (const plan of rest) {
      expect(names(plan)[0]).toBe('OHP');
      expect(names(plan).some(isBarBench)).toBe(false);
    }
    expect(rest.some((p) => p.exercises.some((e) => groupOf(e) === 'piept'))).toBe(true);
  }, 60000);

  it('v-taper with only a bar: the bench stays, right after the first lift', async () => {
    const plans = await week(person(3, { focusPreset: 'v-taper', equipmentProfile: ['barbell'] }));
    expect(plans.slice(1).some((p) => names(p).some(isBarBench))).toBe(true);
    for (const plan of plans) expect(late(plan, 1)).toBe(false);
  }, 60000);
});

describe('S5 - no all-out test set under a bar or on the back', () => {
  const tests = (plans) => plans.flatMap((p) => p.exercises).filter((e) => e.activeProbe).map((e) => e.engineName);
  const risky = (n) => isBarBench(n) || isBarSquat(n) || isHeavyHinge(n);
  it.each([
    ['a bar at home', { equipmentProfile: ['barbell'] }],
    ['a full gym, strength', { goal: 'forta' }],
  ])('%s: two logged sets of each lift, full of energy', async (_n, data) => {
    const history = [[3, [['Flat Barbell Bench', 42.5, 8], [SQUAT, 45, 8], ['Romanian Deadlift', 50, 8]]],
      [5, [['Conventional Deadlift', 60, 8], ['Barbell Row', 40, 8], ['OHP', 25, 8], ['Incline Barbell Bench', 35, 8]]]];
    const run = (flags) => week(person(3, data), { history, sets: [0, 1], flags, before: () => saveReadiness(5) });
    expect(tests(await run(OFF)).filter(risky).length).toBeGreaterThan(0);
    const on = tests(await run());
    expect(on.filter(risky)).toEqual([]);
    if (data.goal) expect(on.length).toBeGreaterThan(0); // the machines keep it
  }, 60000);
});

describe('S6 - sets under five only where he is used to them', () => {
  const strong = (data) => person(3, { goal: 'forta', ...data });
  const loaded = (plans) => plans.flatMap((p) => p.exercises).filter((e) => !e.isBodyweight && e.targetReps > 0);
  const reps = (plans, is) => loaded(plans).filter((e) => is(e.engineName)).map((e) => e.targetReps);
  const own = (n) => [...PULL_DAY, ...PUSH_DAY].some(([l]) => l === n);

  it('his own bar lifts keep the low reps; a lift he has not done gets five or more', async () => {
    const plans = await week(strong());
    expect(Math.min(...reps(plans, (n) => own(n) && !isUnsupportedRow(n)))).toBeLessThan(5);
    expect(Math.min(...reps(plans, (n) => !own(n)))).toBeGreaterThanOrEqual(5);
    expect(Math.min(...reps(plans, isUnsupportedRow))).toBeGreaterThanOrEqual(6);
  }, 60000);

  it.each([
    ['the lowest energy', { before: () => saveReadiness(1) }],
    ['a sore knee', { before: () => DB.set('pain-cdl', [{ type: 'pain', region: 'genunchi', intensity: 1, ts: MONDAY - DAY }]) }],
    ['back after a month', { history: barHistory(32) }],
  ])('%s: five reps or more, at a load that is not heavier', async (_n, o) => {
    const off = await week(strong(), { ...o, flags: OFF });
    expect(Math.min(...reps(off, () => true))).toBe(3);
    const on = await week(strong(), o);
    expect(Math.min(...reps(on, () => true))).toBeGreaterThanOrEqual(5);
    const kg = (plans, n) => loaded(plans).find((e) => e.engineName === n)?.targetKg;
    for (const n of [SQUAT, 'Romanian Deadlift']) expect(kg(on, n)).toBeLessThanOrEqual(kg(off, n));
  }, 60000);

  it.each([
    ['a normal day', () => {}],
    ['the lowest energy', () => saveReadiness(1)],
    ['a sore knee', () => DB.set('pain-cdl', [{ type: 'pain', region: 'genunchi', intensity: 1, ts: MONDAY - DAY }])],
  ])('%s: the bent-over row gets six reps and no more load for them', async (_n, before) => {
    const row = async (flags) => loaded(await week({ ...strong(), days: 4 }, { before, flags })).find((e) => e.engineName === 'Barbell Row');
    const off = await row(OFF);
    const on = await row();
    expect(off.targetReps).toBe(3);
    expect(on.targetReps).toBeGreaterThanOrEqual(6);
    expect(on.targetKg).toBeLessThanOrEqual(off.targetKg);
  }, 60000);

  // The same strength shown with other reps: his log may hold fewer reps than the plan now asks for.
  const shown = (reps) => barHistory().map(([ago, lifts]) => [ago, lifts.map(([n, w]) =>
    [n, Math.round(w * (1 + 8 / 30) / (1 + reps / 30) / 2.5) * 2.5, reps])]);
  it.each([3, 6, 7].flatMap((r) => [
    [r, 'a normal day', () => {}],
    [r, 'the lowest energy', () => saveReadiness(1)],
    [r, 'a sore knee', () => DB.set('pain-cdl', [{ type: 'pain', region: 'genunchi', intensity: 1, ts: MONDAY - DAY }])],
  ]))('sets of %s in the log, %s: more reps never come with more load', async (r, _n, before) => {
    const run = async (flags) => loaded(await week({ ...strong(), days: 4 }, { history: shown(r), before, flags }));
    const off = await run(OFF);
    const on = await run();
    let more = 0;
    for (const e of on.filter((x, i) => on.findIndex((y) => y.engineName === x.engineName) === i)) {
      const was = off.find((x) => x.engineName === e.engineName);
      if (!was || e.targetReps <= was.targetReps) continue;
      more++;
      expect(`${e.engineName} ${e.targetKg <= was.targetKg}`).toBe(`${e.engineName} true`);
    }
    expect(more).toBeGreaterThan(0);
  }, 60000);

  it('one day on the lowest energy: the next days go on from the last normal one', async () => {
    const tiredDay = MONDAY + 7 * DAY;
    const plans = await week(strong(), { on: [0, 2, 4, 7, 9], before: () => saveReadiness(Date.now() > tiredDay && Date.now() < tiredDay + DAY ? 1 : 3) });
    const [usual, tired, after] = plans.slice(2).map((plan) => { const e = plan.exercises.find((x) => x.engineName === SQUAT); return [e.targetReps, e.targetKg]; });
    expect(tired[0]).toBeGreaterThan(usual[0]);
    expect(tired[1]).toBeLessThan(usual[1]);
    expect(after).toEqual(usual);
  }, 60000);

  it('the load follows the reps: after triples, five reps are lighter', async () => {
    const history = barHistory(2, 3);
    const tired = { history, before: () => saveReadiness(1) };
    const squat = (plans) => loaded(plans).find((e) => e.engineName === SQUAT);
    const off = squat(await week(strong(), { ...tired, flags: OFF }));
    const on = squat(await week(strong(), tired));
    expect([off.targetReps, on.targetReps]).toEqual([3, 5]);
    expect(on.targetKg).toBeLessThan(off.targetKg);
    expect(on.targetKg).toBeGreaterThan(off.targetKg * 0.85);
  }, 60000);

  it.each([
    ['dumbbells', { equipmentProfile: ['dumbbell'] }],
    ['a full gym', {}],
  ])('first weeks with %s: six on dumbbells and one leg, eight on triceps and curls', async (_n, data) => {
    const plans = await firstWeek(strong(data), undefined, { log: true });
    const free = (n) => getExerciseMetadata(n).equipment_type === 'dumbbell' || /single|split squat|lunge/i.test(n);
    const small = (n) => /curl/i.test(n) || (getExerciseMetadata(n).muscle_target_primary === 'triceps' && !/bench/i.test(n));
    expect(Math.min(...loaded(plans).map((e) => e.targetReps))).toBeGreaterThanOrEqual(5);
    expect(Math.min(99, ...reps(plans, free))).toBeGreaterThanOrEqual(6);
    expect(Math.min(99, ...reps(plans, small))).toBeGreaterThanOrEqual(8);
  }, 60000);

  /** Three weeks of a new person who does every set as asked: [reps, kg] of each lift, day by day. */
  const threeWeeks = async (data) => {
    const plans = await week(person(4, { goal: 'forta', ...data }), { history: [], on: [0, 1, 3, 4, 7, 8, 10, 11, 14, 15, 17, 18] });
    const lifts = {};
    for (const e of loaded(plans)) if (e.targetKg > 0) (lifts[e.engineName] ??= []).push([e.targetReps, e.targetKg]);
    return lifts;
  };

  it('a beginner with dumbbells who does everything as asked never gets lighter loads', async () => {
    const lifts = await threeWeeks({ experience: 'incepator', equipmentProfile: ['dumbbell'] });
    expect(lifts['Goblet Squat'].map(([, kg]) => kg)).toEqual([17.5, 17.5, 17.5, 17.5, 17.5, 17.5]);
    const often = Object.entries(lifts).filter(([, days]) => days.length >= 3);
    expect(often.length).toBeGreaterThan(4);
    for (const [lift, days] of often) expect(`${lift} ${days.at(-1)[1] >= days[0][1]}`).toBe(`${lift} true`);
  }, 60000);

  it('a tired day takes a lighter load, the next normal day is back at the usual one', async () => {
    const lifts = await threeWeeks({ experience: 'incepator', focusPreset: 'upper' });
    expect(lifts['Machine Shoulder Press']).toEqual([[5, 30], [5, 30], [5, 25], [5, 30], [5, 25], [5, 30]]);
  }, 60000);

  it('fives stay fives until they cover the next pin', async () => {
    const lifts = await threeWeeks({ experience: 'intermediar', focusPreset: 'upper' });
    const press = lifts['Flat Chest Press Machine'];
    expect(press.length).toBeGreaterThan(4);
    for (const [reps] of press) expect(reps).toBeGreaterThanOrEqual(5);
    expect(press.filter(([, kg]) => kg === 55).length).toBeGreaterThan(3);
  }, 60000);
});

it('a full day: the only glute lift makes room when back, shoulders and hamstrings are short of their week', async () => {
  const sets = weekSets(await firstWeek({ days: 3, sex: 'f', data: { experience: 'incepator', age: 75 } }, undefined, { log: true }));
  expect(sets).toMatchObject({ spate: 10, umeri: 8, 'picioare-hamstrings': 6 });
}, 60000);

describe('S7 - without equipment the back gets the sets the push-ups do not need', () => {
  it.each([['intermediar', 25], ['avansat', 40]])('%s, four days', async (experience, age) => {
    const p = person(4, { experience, age, equipmentProfile: ['bodyweight'] });
    const count = (plans) => {
      const up = plans.filter((x) => x.sessionType === 'UPPER').flatMap((x) => x.exercises);
      const sets = (is) => up.filter(is).reduce((s, e) => s + e.sets, 0);
      return { push: sets((e) => /push-up/i.test(e.engineName)), pull: sets((e) => groupOf(e) === 'spate') };
    };
    const off = await firstWeek(p, OFF);
    const on = await firstWeek(p);
    const tooMuch = (plans) => count(plans).push - count(plans).pull;
    expect(tooMuch(off)).toBeGreaterThanOrEqual(10);
    expect(tooMuch(on)).toBeLessThanOrEqual(tooMuch(off) - 4);
    const total = (plan) => plan.exercises.reduce((s, e) => s + e.sets, 0);
    expect(on.map(total)).toEqual(off.map(total));
    expect(weekSets(on).piept).toBeGreaterThanOrEqual(8);
    expect(weekSets(on).triceps).toBeGreaterThanOrEqual(6);
  }, 60000);
});
