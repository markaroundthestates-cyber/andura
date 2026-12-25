// A beginner with pain, a refusal or an old log keeps the lifts of his level (dp_beginner_level_v1), on
// whole weeks composed the way the app does it, with the sets logged as the workout screen logs them.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { composeOn, finish, firstWeek, seed, weekSets } from './plan-check/person.js';
import { EXERCISE_METADATA } from '../../src/engine/exerciseLibrary.js';
import { DP } from '../../src/engine/dp.js';
import { OWN_BODY, onReadyBars } from '../../src/engine/dp/barReady.js';
import { bodyShareKg } from '../../src/engine/dp/bodyAdded.js';
import { isBodyweightExercise } from '../../src/engine/bodyweightLoad.js';
import { pinPain } from '../../src/engine/dp/painMemory.js';
import { recordPainReport } from '../../src/engine/injuredDayCap.js';
import { addMissingEquipmentExercise } from '../../src/engine/schedule/scheduleAdapter/equipmentMemoryStorage.js';
import { weeklyMinimums } from '../../src/engine/schedule/weeklyMevFloor.js';
import { manualSwapRows, resolveSwapPickList } from '../../src/react/lib/substitution';
import { buildUserStateForPipeline, profileTierNow } from '../../src/react/lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../src/react/stores/onboardingStore';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';
import { useScheduleStore, weekStartIso } from '../../src/react/stores/scheduleStore';
import { DB } from '../../src/db.js';

afterAll(() => { vi.useRealTimers(); localStorage.clear(); });

const BAR = ['barbell', 'bodyweight'];
const DAYS = { 3: [0, 2, 4], 4: [0, 1, 3, 4] };
const names = (w) => w.exercises.map((e) => e.engineName);
const person = (days, equipmentProfile, more = {}, sex = 'm') =>
  ({ days, sex, data: { experience: 'incepator', age: 28, ...(equipmentProfile ? { equipmentProfile } : {}), ...more } });
const settle = () => new Promise((r) => setTimeout(r, 50));
/** The workout screen logs the body's part of the load with the plate. */
const kgOf = (e) => (isBodyweightExercise(e.engineName) ? bodyShareKg(e.engineName) : 0) + e.targetKg;
const done = async (plan) => { finish({ ...plan, exercises: plan.exercises.map((e) => ({ ...e, targetKg: kgOf(e) })) }); await settle(); };
/** The plans of `weeks` weeks, each day done as planned; `change` runs after a day. */
async function train(p, weeks, change = async () => {}, before = () => {}) {
  await seed(p);
  before();
  const out = [];
  for (let w = 0; w < weeks; w++) {
    for (const d of DAYS[p.days]) {
      vi.setSystemTime(new Date(2026, 8, 7 + w * 7 + d, 8));
      useScheduleStore.setState({ weekStartISO: weekStartIso(), days: Array.from({ length: 7 }, (_, i) => (DAYS[p.days].includes(i) ? 'training' : 'rest')) });
      await settle();
      const plan = await composeOn(w * 7 + d);
      out.push({ plan, tier: profileTierNow() });
      await done(plan);
      await change(plan);
    }
  }
  return out;
}
/** Rows older than the plan, newest first. */
const logged = (ex, w, reps, sessions, more = {}) => Array.from({ length: sessions }, (_, s) => Array.from({ length: 3 }, (_, i) => {
  const session = Date.now() - (s + 1) * 3 * 86400000;
  return { ex, w, reps: String(reps), rpe: 7.5, session, ts: session + i * 150000, ...more };
})).flat();
const history = (n) => Array.from({ length: n }, (_, i) => ({ ts: Date.now() - (i + 1) * 3 * 86400000, title: 'Sesiune', sets: 9, durationMin: 50, volumeKg: 2000, exercises: [] }));

describe('with only a bar, the back squat out', () => {
  it.each([[3, 'sold'], [4, 'glezna-stanga']])('%s days, it hurts (%s): it does not come back, a squat without load takes it', async (days, region) => {
    let hurts = false;
    const later = [];
    await train(person(days, BAR), 2, async (plan) => {
      if (hurts) later.push(...plan.exercises);
      const squat = names(plan).find((n) => /back squat/i.test(n));
      if (hurts || !squat) return;
      hurts = true;
      recordPainReport(region, 2, Date.now());
      pinPain(squat, { region, intensity: 2, nowMs: Date.now() });
    });
    expect(hurts).toBe(true);
    expect(later.map((e) => e.engineName).filter((n) => /back squat/i.test(n))).toEqual([]);
    expect(later.map((e) => e.engineName)).toContain('Bodyweight Squat');
  }, 60000);

  it.each([3, 4])('%s days, he cannot do it: quads keep their weekly minimum', async (days) => {
    const p = person(days, BAR);
    await seed(p);
    addMissingEquipmentExercise('Barbell Back Squat (High Bar)', 'cannot-do');
    const week = [];
    for (const d of DAYS[days]) week.push(await composeOn(d));
    expect(week.flatMap(names).filter((n) => /back squat/i.test(n))).toEqual([]);
    expect(weekSets(week)['picioare-quads'] ?? 0).toBeGreaterThanOrEqual(weeklyMinimums()['picioare-quads']);
  }, 30000);

  it('a painful knee or a refused squat: no squat at all, also without load', async () => {
    for (const [more, region] of [[{}, 'genunchi-stang'], [{ refusedPatterns: ['squat'] }, null]]) {
      const p = person(3, BAR, more);
      await seed(p);
      if (region) { recordPainReport(region, 2, Date.now()); pinPain('Barbell Back Squat (High Bar)', { region, intensity: 2, nowMs: Date.now() }); }
      const week = [];
      for (const d of DAYS[3]) week.push(...names(await composeOn(d)));
      expect(week.filter((n) => /squat/i.test(n))).toEqual([]);
    }
  }, 30000);
});

describe('a sore back or a refused hinge', () => {
  const BENT_OVER = ['Landmine T-Bar Row', 'Barbell Row', 'Pendlay Row', 'Meadows Row', 'DB Row', 'Kroc Row'];
  const OFF = { dp_beginner_level_v1: false };
  const PAIN = () => recordPainReport('lombar', 2, Date.now());
  const REFUSED = { refusedPatterns: ['deadlift', 'squat', 'hip-thrust'] };
  const LUMBAR = { refusedPatterns: ['lumbar'] };
  const week = async (p, flags, before = () => {}) => {
    await seed(p, flags);
    before();
    const out = [];
    for (const d of DAYS[p.days]) out.push(await composeOn(d));
    return out;
  };
  const bent = (w) => names(w).filter((n) => BENT_OVER.includes(n));

  it.each([
    ['pain, 3 days', 3, {}, PAIN], ['pain, 4 days', 4, {}, PAIN], ['pain, 4 days, back focus', 4, { focusPreset: 'back' }, PAIN],
    ['deadlift refused, 3 days', 3, REFUSED], ['deadlift refused, 4 days, back focus', 4, { ...REFUSED, focusPreset: 'back' }],
    ['lower back refused, 4 days, back focus', 4, { ...LUMBAR, focusPreset: 'back' }],
  ])('%s: a pull-up never becomes a row bent over a bar, nor stays', async (_what, days, more, before) => {
    const old = await week(person(days, BAR, more), OFF, before);
    const now = await week(person(days, BAR, more), undefined, before);
    expect(old.flatMap(names).some((n) => n in OWN_BODY)).toBe(true);
    // Refused: the rows his plan had are his. Pain: none.
    now.forEach((w, i) => expect(bent(w)).toEqual(before ? [] : bent(old[i])));
    expect(now.flatMap(names)).toContain('Inverted Row Bar');
    expect(now.flatMap(names).filter((n) => n in OWN_BODY)).toEqual([]);
    for (const w of now) expect(new Set(names(w)).size).toBe(w.exercises.length);
    // The pull-up gives its slot and nothing else moves.
    expect(weekSets(now)).toEqual(weekSets(old));
  }, 30000);

  it('the row under the bar is in the day already: the pull-up becomes the same row palms up, with its own sets', async () => {
    await seed(person(3, BAR));
    const swap = (list, noHinge, not = []) => onReadyBars(DP, list.map(([name, sets]) => ({ name, sets })), {
      profile: { experience: 'beginner', bodyweightKg: 82, sex: 'm', age: 28 }, repsOf: () => 8, noHinge,
      allowed: (n) => BAR.includes(EXERCISE_METADATA[n].equipment_type) && !not.includes(n),
    }).map((e) => `${e.name} ${e.sets}`);
    expect(swap([['Pull-up', 4], ['OHP', 3], ['Inverted Row Bar', 3]], true)).toEqual(['Inverted Row Bar Underhand 4', 'OHP 3', 'Inverted Row Bar 3']);
    // A row under the bar he cannot do is not offered palms up either.
    expect(swap([['Pull-up', 4], ['OHP', 3]], true, ['Inverted Row Bar']).filter((n) => /inverted/i.test(n))).toEqual([]);
    expect(swap([['Pull-up', 3], ['Inverted Row Bar', 3]], false)).toEqual(['Landmine T-Bar Row 3', 'Inverted Row Bar 3']);
  }, 30000);

  it.each([['pain', {}, PAIN], ['lower back refused', LUMBAR]])('%s: a row bent over the bar he has done does not come back, without it he keeps it', async (_what, more, before = () => {}) => {
    const p = (extra) => person(4, BAR, { focusPreset: 'back', ...extra });
    const did = () => DB.set('logs', logged('Meadows Row', 25, 8, 3));
    expect((await week(p(), undefined, did)).flatMap(names)).toContain('Meadows Row');
    const now = await week(p(more), undefined, () => { did(); before(); });
    expect(now.flatMap(bent)).toEqual([]);
    expect(weekSets(now).spate).toBeGreaterThanOrEqual(weeklyMinimums().spate);
  }, 30000);

  it('pain: the swap list of a dumbbell row has no row bent over a bar either, and its first row is the pre-pick', async () => {
    const days = await week(person(3, ['barbell', 'dumbbell', 'bodyweight']), undefined, PAIN);
    expect(days.flatMap(names)).toContain('DB Row');
    const { rows } = resolveSwapPickList('DB Row', 0, ['DB Row']);
    const all = [...rows, ...manualSwapRows('DB Row', 0)].map((r) => r.engineName);
    expect(all.filter((n) => BENT_OVER.includes(n) && EXERCISE_METADATA[n].equipment_type === 'barbell')).toEqual([]);
    // A bar, dumbbells and the floor: no cable or machine he does not have, no shrug for a sore back.
    expect(rows.map((r) => r.engineName).sort()).toEqual(['Chest-Supported DB Row', 'Inverted Row Bar']);
    expect(rows.map((r) => r.prePick)).toEqual(rows.map((_, i) => i === 0));
  }, 30000);

  it('pain: it lasts until the pain is over, also when his lifts say he is past beginner', async () => {
    const strong = () => {
      useWorkoutStore.setState({ sessionsHistory: history(20) });
      DB.set('logs', [...logged('Flat Barbell Bench', 80, 8, 4), ...logged('Barbell Back Squat (High Bar)', 100, 8, 4), ...logged('Barbell Row', 75, 8, 4)]);
    };
    const p = person(4, BAR, { focusPreset: 'back' });
    expect((await week(p, undefined, strong)).flatMap(bent)).not.toEqual([]);
    const now = await week(p, undefined, () => { strong(); PAIN(); });
    expect(profileTierNow()).toBe('T1');
    expect(now.flatMap(bent)).toEqual([]);
    expect(weekSets(now).spate).toBeGreaterThanOrEqual(weeklyMinimums().spate);
    expect(resolveSwapPickList('Pull-up', 0, ['Pull-up']).rows.map((r) => r.engineName).filter((n) => /barbell row|pendlay|landmine|meadows/i.test(n))).toEqual([]);
  }, 30000);

  it.each([['pain', {}, PAIN], ['deadlift refused', REFUSED]])('%s: the swap list of a pull-up or a row under the bar has no row bent over', async (_what, more, before) => {
    await week(person(3, BAR, more), undefined, before);
    for (const n of ['Pull-up', 'Chin-up', 'Inverted Row Bar']) {
      const rows = resolveSwapPickList(n, 0, [n]).rows.map((r) => r.engineName);
      // A bar and the floor leave a beginner one or two.
      expect(rows.length, n).toBeGreaterThan(0);
      expect(rows.filter((r) => !BAR.includes(EXERCISE_METADATA[r].equipment_type)), n).toEqual([]);
      expect(rows.filter((r) => BENT_OVER.includes(r)), n).toEqual([]);
    }
  }, 30000);

  it('somebody past beginner keeps his plan', async () => {
    const p = person(4, BAR, { experience: 'intermediar', focusPreset: 'back' });
    expect((await week(p, undefined, PAIN)).map(names)).toEqual((await week(p, OFF, PAIN)).map(names));
  }, 30000);
});

describe('a lift done at 0 kg in a gym', () => {
  it.each([[['bodyweight']], [['dumbbell', 'bodyweight']]])('at home with %s, without a bar, a hanging leg raise is not planned', async (home) => {
    const hung = async (equipmentProfile) => {
      await seed(person(4));
      const plan = await composeOn(0);
      finish({ ...plan, exercises: [...plan.exercises.slice(0, 3), { ...plan.exercises[0], id: 'h', name: 'Hanging Leg Raise', engineName: 'Hanging Leg Raise', sets: 3, targetKg: 0, targetReps: 8 }] });
      await settle();
      useOnboardingStore.getState().setField('equipmentProfile', equipmentProfile);
      await settle();
      return buildUserStateForPipeline().prNames;
    };
    expect(await hung(home)).not.toContain('Hanging Leg Raise');
    const week = [];
    for (const d of [1, 3, 4]) week.push(...names(await composeOn(d)));
    expect(week.filter((n) => /hanging/i.test(n))).toEqual([]);
    expect(await hung(BAR)).toContain('Hanging Leg Raise');
  }, 30000);
});

describe('a lift stored under its old Romanian name', () => {
  it('stays his, in the plan and in the swap list', async () => {
    await seed(person(3, ['barbell', 'dumbbell', 'bodyweight']));
    DB.set('logs', logged('Genuflexiuni bulgaresti', 10, 10, 3));
    expect(buildUserStateForPipeline().prNames).toContain('Bulgarian Split Squat');
    expect(resolveSwapPickList('Goblet Squat', 0, ['Goblet Squat']).rows.map((r) => r.engineName)).toContain('Bulgarian Split Squat');
  }, 30000);
});

it('a heavy one-arm row bent over the bar is not for a beginner', async () => {
  expect(EXERCISE_METADATA['Meadows Row'].skill_level).toBe('intermediate');
  const p = person(4, BAR, { focusPreset: 'back' });
  const week = await firstWeek(p);
  expect(week.flatMap(names)).not.toContain('Meadows Row');
  expect(weekSets(week).spate).toBeGreaterThanOrEqual(weeklyMinimums().spate);
}, 30000);

describe('sets with his own body say nothing about his level', () => {
  const hard = (n) => n in OWN_BODY || (EXERCISE_METADATA[n].skill_level !== 'beginner' && n !== 'Single-Leg Glute Bridge');
  it.each([[30, 62], [65, 66]])('a beginner woman of %s (%s kg) who does rows under the bar and push-ups stays a beginner', async (age, weight) => {
    const days = await train(person(4, BAR, { age, weight }, 'f'), 2);
    expect(days.some(({ plan }) => plan.exercises.some((e) => isBodyweightExercise(e.engineName) && kgOf(e) > 30))).toBe(true);
    expect(days.map((d) => d.tier)).toEqual(days.map(() => 'T0'));
    expect(days.flatMap(({ plan }) => names(plan)).filter(hard)).toEqual([]);
    expect(resolveSwapPickList('Landmine T-Bar Row', 0, ['Landmine T-Bar Row']).rows.map((r) => r.engineName).filter(hard)).toEqual([]);
  }, 60000);

  const level = async (p, rows, sessions = 5) => {
    await seed(p);
    useWorkoutStore.setState({ sessionsHistory: history(sessions) });
    DB.set('logs', rows());
    return profileTierNow();
  };
  const LIGHT = () => [...logged('Flat DB Press', 8, 10, 2), ...logged('Cable Row', 25, 10, 2)];
  const HER = { weight: 62, age: 30 };

  it('rows from when the lift was a machine change nobody\'s level on the day of the update', async () => {
    const machine = (ex) => () => [...LIGHT(), ...logged(ex, 20, 10, 2, { rk: 20 })];
    expect(await level(person(3, undefined, HER, 'f'), machine('Glute-Ham Raise'))).toBe('T0');
    expect(await level(person(3, undefined, HER, 'f'), machine('Smith Inverted Row'))).toBe('T0');
    expect(await level(person(3, undefined, { weight: 80 }), machine('Smith Inverted Row'))).toBe('T0');
    const HERS = () => [...logged('Flat Barbell Bench', 40, 10, 2), ...logged('Barbell Back Squat (High Bar)', 50, 10, 2)];
    const intermediate = person(3, undefined, { ...HER, experience: 'intermediar' }, 'f');
    expect(await level(intermediate, HERS)).toBe('T1');
    expect(await level(intermediate, () => [...HERS(), ...logged('Smith Inverted Row', 20, 10, 2, { rk: 20 })])).toBe('T1');
  }, 30000);

  it('ten push-ups do not make her intermediate; a real bench press does', async () => {
    expect(await level(person(3, undefined, HER, 'f'), () => [...LIGHT(), ...logged('Push-up', 40.5, 10, 2)])).toBe('T0');
    expect(await level(person(3, undefined, HER, 'f'), () => [...LIGHT(), ...logged('Flat Barbell Bench', 40, 10, 2)])).toBe('T1');
  }, 30000);

  it('a level stamped from push-ups by an older version is not held; one from real lifts is', async () => {
    const stamped = async (rows, sessions) => {
      await seed(person(4, BAR, HER, 'f'));
      useWorkoutStore.setState({ sessionsHistory: history(sessions) });
      DB.set('logs', rows());
      DB.set('profileTier_lastChange_ts', Date.now() - 86400000);
      DB.set('profileTier_lastChange_tier', 'T1');
      return { tier: profileTierNow(), plans: [names(await composeOn(0)), names(await composeOn(1)), names(await composeOn(3)), names(await composeOn(4))].flat() };
    };
    for (const sessions of [3, 6]) {
      const now = await stamped(() => [...LIGHT(), ...logged('Push-up', 40.5, 10, 2)], sessions);
      expect(now.tier).toBe('T0');
      expect(now.plans.filter((n) => n in OWN_BODY)).toEqual([]);
      expect((await stamped(() => [...LIGHT(), ...logged('Flat Barbell Bench', 40, 10, 2)], sessions)).tier).toBe('T1');
    }
  }, 30000);

  it('somebody whose lifts say he is past beginner keeps his pull-up, also when only the time of the change was stored', async () => {
    await seed(person(4, BAR, { focusPreset: 'back' }));
    useWorkoutStore.setState({ sessionsHistory: history(20) });
    DB.set('logs', [...logged('Flat Barbell Bench', 80, 8, 4), ...logged('Barbell Back Squat (High Bar)', 100, 8, 4), ...logged('Barbell Row', 75, 8, 4)]);
    DB.set('profileTier_lastChange_ts', Date.now() - 100 * 86400000);
    expect(profileTierNow()).toBe('T1');
    const week = [];
    for (const d of DAYS[4]) week.push(...names(await composeOn(d)));
    expect(week.filter((n) => /^(pull|chin)-up$/i.test(n)).length).toBeGreaterThan(0);
  }, 30000);
});
