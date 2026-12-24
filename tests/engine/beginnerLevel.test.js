// What a beginner is given (skill_level in exercises.json + dp_beginner_level_v1): in the plan, in the
// swap list and when a station is busy, on whole weeks composed the way the app does it.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { composeOn, finish, firstWeek, seed, weekSets } from './plan-check/person.js';
import { EXERCISE_METADATA } from '../../src/engine/exerciseLibrary.js';
import { movementKey, poolForGroup } from '../../src/engine/sessionBuilder.js';
import { DP } from '../../src/engine/dp.js';
import { OWN_BODY, onReadyBars } from '../../src/engine/dp/barReady.js';
import { isRung } from '../../src/engine/dp/bodyweightLadder.js';
import { pinPain } from '../../src/engine/dp/painMemory.js';
import { recomposeWithBusyTypes, resolveSwapPickList } from '../../src/react/lib/substitution';
import { buildUserStateForPipeline } from '../../src/react/lib/scheduleAdapterAggregate';
import { DB } from '../../src/db.js';

afterAll(() => { vi.useRealTimers(); localStorage.clear(); });

const HOMES = { gym: undefined, dumbbells: ['dumbbell', 'bodyweight'], 'no equipment': ['bodyweight'],
  'a bar': ['barbell', 'bodyweight'], 'a bar and dumbbells': ['barbell', 'dumbbell', 'bodyweight'] };
const levelOf = (n) => EXERCISE_METADATA[n].skill_level;
/** What he was given before, by name: the check must not lean on the tags alone. */
const GIVEN_BEFORE = ['Bulgarian Split Squat', 'Kroc Row', 'Hanging Leg Raise', 'Front Squat', 'Ab Wheel Rollout', 'Weighted Pull-up'];
/** Above a beginner; the one-leg bridge and calf raise of the home ladder are not. */
const tooHard = (n) => n in OWN_BODY || GIVEN_BEFORE.includes(n) || (levelOf(n) !== 'beginner' && !(levelOf(n) === 'advanced' && isRung(n)));
const names = (w) => w.exercises.map((e) => e.engineName);
const OFF = { dp_beginner_level_v1: false };
const beginner = (days, equipmentProfile, more = {}) =>
  ({ days, sex: 'm', data: { experience: 'incepator', age: 28, ...(equipmentProfile ? { equipmentProfile } : {}), ...more } });

describe('a beginner', () => {
  it.each(Object.entries(HOMES))('%s, 3 / 4 / 5 days: nothing above his level in the plan or for a busy station', async (home, profile) => {
    const wrong = [];
    for (const days of [3, 4, 5]) for (const focusPreset of ['balanced', 'arms', 'back']) {
      for (const w of await firstWeek(beginner(days, profile, { focusPreset }))) {
        wrong.push(...names(w).filter(tooHard));
        if (home === 'no equipment') continue;
        for (const type of ['dumbbell', 'cable', 'machine', 'barbell']) {
          wrong.push(...recomposeWithBusyTypes(w.exercises, [type]).map((e) => e.engineName).filter(tooHard).map((n) => `${type} busy: ${n}`));
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it('the pull-up gives its slot and nothing else moves: the same sets for every muscle', async () => {
    for (const [profile, focusPreset] of [[HOMES['a bar'], 'back'], [HOMES['a bar'], 'arms'], [HOMES['a bar and dumbbells'], 'back']]) {
      const before = await firstWeek(beginner(4, profile, { focusPreset }), OFF);
      const after = await firstWeek(beginner(4, profile, { focusPreset }));
      expect(before.flatMap(names).some((n) => n in OWN_BODY), focusPreset).toBe(true);
      expect(weekSets(after)).toEqual(weekSets(before));
      for (const w of after) expect(new Set(names(w)).size).toBe(w.exercises.length);
    }
  }, 30000);

  it('the swap list of a gym leaves the harder lifts out; somebody past the first months has them', async () => {
    const rows = async (experience) => {
      await firstWeek(beginner(3, undefined, { experience }));
      return ['Flat Barbell Bench', 'Barbell Back Squat (High Bar)', 'Romanian Deadlift', 'Lat Pulldown', 'Cable Triceps Pushdown Rope']
        .flatMap((n) => resolveSwapPickList(n, 0, [n]).rows.map((r) => r.engineName));
    };
    const his = await rows('incepator');
    expect(his.filter(tooHard)).toEqual([]);
    expect(his.length).toBeGreaterThanOrEqual(20);
    expect(await rows('intermediar')).toEqual(expect.arrayContaining(['Dip', 'Front Squat', 'DB Single-Leg RDL']));
  }, 30000);

  it('a pull-up becomes a pulldown; with a bar too heavy and the easier one taken, the bar at its lightest', async () => {
    await firstWeek(beginner(3));
    const swap = (list, home) => onReadyBars(DP, list.map((name) => ({ name, sets: 3 })), {
      profile: { experience: 'beginner', bodyweight: 50, sex: 'f' }, repsOf: () => 8,
      allowed: (n) => !home || home.includes(EXERCISE_METADATA[n].equipment_type),
    }).map((e) => `${e.name} ${e.sets}`);
    expect(swap(['Pull-up'])).toEqual(['Neutral-Grip Lat Pulldown 3']);
    expect(swap(['Pull-up'], HOMES['a bar'])).toEqual(['Inverted Row Bar 3']);
    expect(swap(['Pull-up', 'Inverted Row Bar'], HOMES['a bar'])).toEqual(['Landmine T-Bar Row 3', 'Inverted Row Bar 3']);
  }, 30000);

  it('nothing else for the muscle: the list is not empty', async () => {
    await firstWeek(beginner(3, HOMES.dumbbells));
    expect(resolveSwapPickList('DB Romanian Deadlift', 0, ['DB Romanian Deadlift']).rows.length).toBeGreaterThan(0);
  }, 30000);
});

describe('a lift he has done stays his', () => {
  const PRO = ['barbell', 'dumbbell', 'bodyweight'];
  /** The lifts up to next Monday, after a Monday on which a beginner did `ex`. */
  const after = async (ex, kg, more = {}, home = PRO) => {
    await seed(beginner(3, home, more));
    const plan = await composeOn(0);
    finish({ ...plan, exercises: [{ ...plan.exercises[0], id: 'x', name: ex, engineName: ex, sets: 3, targetKg: kg, targetReps: 8 }] });
    await new Promise((r) => setTimeout(r, 50));
    const state = buildUserStateForPipeline();
    const next = [];
    for (const d of [2, 4, 7]) next.push(...names(await composeOn(d)));
    return { state, next };
  };
  const pool = (state, group, more = {}) => poolForGroup(group, new Set(PRO), 2, 0, new Set(state.prNames), 1, null, null,
    more.excluded ?? null, true).map((e) => e.name);

  it('with weight: the composer still has it, and only the one he did', async () => {
    const { state } = await after('Bulgarian Split Squat', 10);
    const quads = pool(state, 'picioare-quads');
    expect(quads).toContain('Bulgarian Split Squat');
    expect(quads).not.toContain('Front Squat');
  }, 30000);

  it('at 0 kg: a hanging leg raise and a chin-up, in the plan and in the swap list', async () => {
    const { state } = await after('Hanging Leg Raise', 0);
    expect(pool(state, 'core')).toContain('Hanging Leg Raise');
    const pull = await after('Chin-up', 0, { focusPreset: 'back' }, HOMES['a bar']);
    expect(pull.next).toContain('Chin-up');
    expect(pull.next).not.toContain('Pull-up');
    expect(resolveSwapPickList('Pull-up', 0, ['Pull-up']).rows.map((r) => r.engineName)).toContain('Chin-up');
  }, 30000);

  it('a baseline is not a set he did', async () => {
    await seed(beginner(3, PRO));
    DB.set('logs', [{ ex: 'Hanging Leg Raise', w: 0, reps: '8', ts: Date.now() - 86400000, baseline: true }]);
    expect(buildUserStateForPipeline().prNames).toEqual([]);
  }, 30000);

  it('pain and a refusal are stronger than having done it', async () => {
    const { state } = await after('Bulgarian Split Squat', 10);
    pinPain('Bulgarian Split Squat', { region: 'genunchi-stang' });
    expect(names(await composeOn(2))).not.toContain('Bulgarian Split Squat');
    expect(resolveSwapPickList('Goblet Squat', 0, ['Goblet Squat']).rows.map((r) => r.engineName)).not.toContain('Bulgarian Split Squat');
    const pressed = { ...state, prNames: ['Push Press', 'OHP'] };
    expect(pool(pressed, 'umeri')).toContain('Push Press');
    expect(pool(pressed, 'umeri', { excluded: { tokens: new Set([movementKey('Push Press', EXERCISE_METADATA['Push Press']).split('::')[1]]), pressAllow: [] } })).not.toContain('Push Press');
  }, 30000);
});

describe('the criteria behind skill_level', () => {
  const at = (re, except = []) => Object.keys(EXERCISE_METADATA).filter((n) => re.test(n) && !except.includes(n) && levelOf(n) === 'beginner');
  it.each([
    ['Olympic and explosive', /\b(clean|jerk|snatch|push press|kettlebell swing|plyometric|clap)\b/i, []],
    ['behind the neck, overhead squat', /behind-?(the-)?neck|klokov|overhead squat|bradford/i, []],
    ['hinge with the bar on the back', /good morning/i, ['Banded Good Morning']],
    ['Zercher, Jefferson, sissy, deficit, front rack', /zercher|jefferson|sissy|deficit|^front squat|front rack|z press/i, []],
    // The glute-ham machine keeps its tag: a beginner's leg day never picks it (sessionBuilder BEGINNER_HARD_MACHINE_RE).
    ['one leg or one arm with his body', /pistol|cossack|single-leg rdl|bulgarian|nordic|handstand|archer|one-arm|natural glute-ham|razor|muscle-up/i, []],
    // The four of OWN_BODY are held back in dp/barReady.js; the rest is assisted, partial or the way there.
    ['pull-ups and dips', /pull-up|chin-up|\bdips?\b/i, [...Object.keys(OWN_BODY), 'Assisted Dip Machine', 'Band-Assisted Dip', 'Triceps Dip Machine', 'Band-Assisted Pull-up',
      'Chin-Up Assisted Band', 'Chin-Up Assisted Machine', 'Chin-Up Negatives Eccentric Only', 'Scapular Pull-up', 'Bench Dip', 'Bench Dip Feet-on-Floor', 'Bench Dip Knees-Bent', 'Side Plank Dip']],
    ['long-lever core', /l-sit|windshield|dragon flag|toes-to-bar|ab wheel|barbell rollout|hanging leg raise/i, []],
  ])('%s: none is for a beginner', (_what, re, except) => {
    expect(at(re, except)).toEqual([]);
  });
  it('the lifts everybody starts with are', () => {
    for (const n of ['Goblet Squat', 'Barbell Back Squat (High Bar)', 'Flat Barbell Bench', 'Flat DB Press', 'Romanian Deadlift', 'DB Romanian Deadlift', 'Barbell Row', 'DB Row',
      'Lat Pulldown', 'Cable Row', 'Hip Thrust', 'DB Lunge', 'Walking Lunge', 'Leg Press', 'Push-up', 'OHP', 'Trap Bar Deadlift']) expect(levelOf(n), n).toBe('beginner');
  });
});
