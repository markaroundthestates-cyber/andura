// Training at home, through the real compose path: nobody gets a lift for a bar he does not have
// (dp_no_bar_no_bar_lifts_v1), and the variants fit the person (dp_bodyweight_ladder_v1).
import { afterAll, describe, expect, it, vi } from 'vitest';
import { firstWeek, weekSets } from '../../../../tests/engine/plan-check/person.js';
import { getTodayWorkout } from '../../lib/engineWrappers';
import { invalidatePlanCache } from '../../lib/planCache';
import { canDoExercise, nothingToLoad, resolveBusySwap, resolveSwapPickList } from '../../lib/substitution';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { DB } from '../../../db.js';
import { getExerciseCueKey } from '../../lib/exerciseCues';
import { t } from '../../../i18n/index.js';

type Week = Array<{ exercises: Array<{ engineName: string; sets: number; targetReps: number; targetKg: number }> }>;
const BAR = /pull-?up|chin-?up|^dip\b|parallel bars|inverted row bar|hanging|hyperextension|glute-ham|nordic/i;
const week = (data: Record<string, unknown>, flags?: Record<string, boolean>, sex = 'm') =>
  firstWeek({ days: 4, sex, data: { experience: 'incepator', ...data } }, flags) as Promise<Week>;
const names = (w: Week) => w.flatMap((d) => d.exercises.map((e) => e.engineName));

afterAll(() => { vi.useRealTimers(); localStorage.clear(); });

describe('no equipment', () => {
  it('a beginner starts on versions he can do, with a pull on every upper day', async () => {
    const w = await week({ equipmentProfile: ['bodyweight'] });
    expect(names(w).filter((n) => BAR.test(n))).toEqual([]);
    expect(w[0]!.exercises.slice(0, 1).map((e) => [e.engineName, e.sets, e.targetReps])).toEqual([['Knee Push-up', 4, 8]]);
    for (const d of [w[0]!, w[2]!]) expect(d.exercises.map((e) => e.engineName)).toContain('Door Towel Row');
    expect(w[1]!.exercises.map((e) => e.engineName)).toContain('Bodyweight Squat');
    expect(w.flatMap((d) => d.exercises).every((e) => !(e.targetKg > 0))).toBe(true);
  }, 30000);

  it('flags off: the pull-ups and dips he cannot do (what this fixes)', async () => {
    const w = await week({ equipmentProfile: ['bodyweight'] }, { dp_no_bar_no_bar_lifts_v1: false, dp_bodyweight_ladder_v1: false, dp_beginner_level_v1: false });
    expect(names(w)).toEqual(expect.arrayContaining(['Pull-up', 'Dip', 'Diamond Push-up']));
  }, 30000);

  it('a squat logged with his body stays without added weight', async () => {
    await week({ equipmentProfile: ['bodyweight'] });
    const tue = new Date(2026, 8, 15, 18).getTime();
    const ts = tue - 4 * 86400000;
    DB.set('logs', [20, 20, 20, 20].map((reps, i) => ({ ex: 'Bodyweight Squat', w: 49.2, reps, rpe: 6.5, ts: ts + i * 120000, session: ts, set: i })));
    vi.setSystemTime(tue);
    invalidatePlanCache();
    const plan = await getTodayWorkout({});
    const squat = plan?.exercises.find((e) => e.engineName === 'Bodyweight Squat');
    expect([squat?.targetKg, squat?.targetReps]).toEqual([0, 21]);
  }, 30000);

  // dp_pike_careful_v1 — the ladder does not take him head down either.
  it('from 60 on, or a beginner after sets of 20 on the wall: no press head down', async () => {
    const home = { equipmentProfile: ['bodyweight'] };
    expect(names(await week({ ...home, age: 62, experience: 'avansat' }))).not.toContain('Pike Push-up');
    await week({ ...home, age: 72 });
    const thu = new Date(2026, 8, 17, 18).getTime();
    const ts = thu - 4 * 86400000;
    DB.set('logs', [20, 20, 20].map((reps, i) => ({ ex: 'Wall Pike Push-up', w: 0, reps, rpe: 6.5, ts: ts + i * 120000, session: ts, set: i })));
    vi.setSystemTime(thu);
    invalidatePlanCache();
    const plan = (await getTodayWorkout({}))!.exercises.map((e) => e.engineName);
    expect(plan).toContain('Wall Pike Push-up');
    expect(plan).not.toContain('Pike Push-up');
  }, 30000);

  it('a swap stays at home: the easier version first, no bar and no machine', async () => {
    await week({ equipmentProfile: ['bodyweight'] });
    expect(nothingToLoad()).toBe(true);
    const push = resolveSwapPickList('Knee Push-up', 0, ['Knee Push-up']).rows.map((r) => r.engineName);
    expect(push.slice(0, 2)).toEqual(['Incline Push-up', 'Push-up']);
    const back = resolveSwapPickList('Door Towel Row', 0, ['Door Towel Row']).rows.map((r) => r.engineName);
    expect(back[0]).toBe('Inverted Row Table Low');
    for (const n of [...push, ...back]) expect(canDoExercise(n), n).toBe(true);
    for (const n of ['Pull-up', 'Lat Pulldown', 'Dip', 'Band-Assisted Pull-up']) expect(canDoExercise(n), n).toBe(false);
    expect(buildSwappedExercise('Push-up', 0, 'x', 3)).toMatchObject({ targetKg: 0, targetReps: 5 });
  }, 30000);
});

describe('dumbbells at home', () => {
  it('no bar lifts; a second row keeps the back at its sets', async () => {
    const w = await week({ equipmentProfile: ['dumbbell', 'bodyweight'] });
    expect(names(w).filter((n) => BAR.test(n))).toEqual([]);
    expect((weekSets(w) as Record<string, number>).spate).toBeGreaterThanOrEqual(10);
    expect(nothingToLoad()).toBe(false);
    const alt = resolveBusySwap('DB Row', 0, ['DB Row']).alternativeName;
    expect(alt).not.toMatch(BAR);
  }, 30000);

  it('pull-ups he has logged stay his', async () => {
    await week({ equipmentProfile: ['dumbbell'] });
    expect(canDoExercise('Pull-up')).toBe(false);
    const ts = Date.now() - 3 * 86400000;
    DB.set('logs', [8, 8, 7].map((reps, i) => ({ ex: 'Pull-up', w: 82, reps, rpe: 7.5, ts: ts + i * 120000, session: ts, set: i })));
    expect(canDoExercise('Pull-up')).toBe(true);
  }, 30000);
});

it('gym equipment: the same week with the flags on and off, bodyweight ticked or not', async () => {
  const off = { dp_no_bar_no_bar_lifts_v1: false, dp_bodyweight_ladder_v1: false };
  for (const equipmentProfile of [[], ['barbell', 'dumbbell', 'bodyweight'], ['machine', 'cable', 'bodyweight']]) {
    const on = await week({ equipmentProfile });
    expect(on).toEqual(await week({ equipmentProfile }, off));
  }
}, 60000);

it('a version that needs a table, a chair, a wall or a towel says so', () => {
  for (const [name, thing] of [['Incline Push-up', /table/], ['Decline Push-up', /chair/], ['Wall Push-up', /wall/], ['Wall Pike Push-up', /wall/],
    ['Bench Dip Knees-Bent', /chair/], ['Inverted Row Table Low', /table/], ['Door Towel Row', /towel.*door/], ['Slider Hamstring Curl', /towel/]] as const) {
    const key = getExerciseCueKey(name);
    expect(t(String(key)), name).toMatch(thing);
  }
});
