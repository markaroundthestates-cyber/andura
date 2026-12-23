// A barbell lift waits until its empty bar is a load he can train with (founder 2026-12-23): a
// beginner woman's overhead press was planned at the 20 kg bar, her load for 8 reps about 14.
import { beforeEach, describe, expect, it } from 'vitest';
import { DP } from '../../../engine/dp.js';
import { barFits, onReadyBars } from '../../../engine/dp/barReady.js';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { answerProposal } from '../../../engine/liftProposalStorage.js';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { composePlannedWorkoutToday, mayPickBar } from '../../lib/scheduleAdapterAggregate';
import { resolveSwapPickList } from '../../lib/substitution';

const NOW = new Date(2026, 11, 21, 10);
const DAY = 86400000;
const HER = { bodyweightKg: 60, sex: 'f', experience: 'beginner', age: 30 };
const HIM = { bodyweightKg: 80, sex: 'm', experience: 'intermediate', age: 30 };
const O = { profile: HER, repsOf: () => 8, allowed: (_n: string) => true, chosen: new Set<string>() };
const ONLY_BAR = ['gantere', 'aparat-cablu', 'leg-press', 'aparat-extensii', 'aparat-tractiuni', 'banda-elastica'];

const did = (ex: string, w: number, reps = 10) => [3, 7].flatMap((d) => [2, 1, 0].map((s) => {
  const ts = NOW.getTime() - d * DAY + s * 180000;
  return { ex, w, kg: w, reps: String(reps), rpe: 7.5, ts, session: NOW.getTime() - d * DAY };
}));
const logs = (...rows: ReturnType<typeof did>[]) => localStorage.setItem('logs', JSON.stringify(rows.flat()));
const swap = (name: string, o = O) => onReadyBars(DP, [{ name, sets: 3 }], o)[0];

function person(experience: string, extra: Record<string, unknown> = {}) {
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null } as never);
  useOnboardingStore.setState({
    data: { age: 30, sex: 'f', goal: 'masa', frequency: '4', experience, weight: 60, height: 165,
      trainingType: 'gym', focusPreset: 'shoulders', focusPresetPickedAt: null, ...extra } as never,
    completed: true, completedAt: NOW.getTime() - 60 * DAY,
  });
}

beforeEach(() => localStorage.clear());

describe('an empty bar over her load', () => {
  it('the overhead press waits; the machine takes the slot with the same sets and muscle', () => {
    expect(barFits(DP, 'OHP', 8, HER)).toBe(false);
    const to = swap('OHP')!;
    expect(to).toEqual({ name: 'Machine Shoulder Press', sets: 3 });
    expect(getExerciseMetadata(to.name).muscle_target_primary).toBe('umeri');
  });
  it('no machine → Smith or dumbbells; never a lift already there or not allowed', () => {
    const noMachine = swap('OHP', { ...O, allowed: (n) => getExerciseMetadata(n).equipment_type === 'dumbbell' })!;
    expect(getExerciseMetadata(noMachine.name).equipment_type).toBe('dumbbell');
    const both = onReadyBars(DP, [{ name: 'OHP', sets: 3 }, { name: 'Machine Shoulder Press', sets: 3 }], O);
    expect(new Set(both.map((e) => e.name)).size).toBe(2);
    expect(both[0]!.name).not.toBe('OHP');
  });
  it('an intermediate man presses the bar from day one', () => {
    for (const ex of ['OHP', 'Flat Barbell Bench', 'Incline Barbell Bench', 'Barbell Back Squat (High Bar)']) expect(barFits(DP, ex, 8, HIM), ex).toBe(true);
    const rows = [{ name: 'OHP', sets: 3 }];
    expect(onReadyBars(DP, rows, { ...O, profile: HIM })).toBe(rows);
  });
  it('the machine says when the bar opens', () => {
    logs(did('Machine Shoulder Press', 24));
    expect(barFits(DP, 'OHP', 8, HER)).toBe(false);
    logs(did('Machine Shoulder Press', 36));
    expect(barFits(DP, 'OHP', 8, HER)).toBe(true);
  });
  it('a bar she lifted, or said yes to, stays hers', () => {
    logs(did('OHP', 20, 5));
    expect(swap('OHP')!.name).toBe('OHP');
    localStorage.clear();
    expect(swap('OHP', { ...O, chosen: new Set(['OHP']) })!.name).toBe('OHP');
  });
  it('no lift of the movement fits: another dumbbell lift of the muscle before a push-up', () => {
    const barAndDumbbells = { ...O, allowed: (n: string) => ['barbell', 'dumbbell', 'bodyweight'].includes(getExerciseMetadata(n).equipment_type) };
    const to = getExerciseMetadata(swap('Close-Grip Bench Press', barAndDumbbells)!.name);
    expect([to.equipment_type, to.muscle_target_primary]).toEqual(['dumbbell', 'triceps']);
  });
  it('only a bar: a lift without load for the press, the bar itself for a row', () => {
    const onlyBar = { ...O, allowed: (n: string) => ['barbell', 'bodyweight'].includes(getExerciseMetadata(n).equipment_type) };
    expect(swap('OHP', onlyBar)!.name).toBe('Pike Push-up');
    expect(swap('Barbell Row', onlyBar)!.name).toBe('Barbell Row');
  });
});

describe('the plan and the swap sheet', () => {
  const plan = async (on: boolean) => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_bar_ready_v1: on }));
    localStorage.setItem('wv2-missing-equipment', JSON.stringify(ONLY_BAR));
    return (await composePlannedWorkoutToday(NOW))!.exercises.map((e) => ({ name: e.engineName!, sets: e.sets }));
  };
  it('a beginner with only a bar: no overhead press, the shoulders keep their sets', async () => {
    person('incepator');
    const off = await plan(false);
    const on = await plan(true);
    const at = off.findIndex((e) => e.name === 'OHP');
    expect(at).toBeGreaterThanOrEqual(0);
    // The day's top-up stops at 5 sets on a main lift, at 4 on any other (mevTopUp).
    const sets = Math.min(4, off[at]!.sets);
    expect(on[at]).toEqual({ name: 'Pike Push-up', sets });
    const perMuscle = (p: typeof off) => p.reduce<Record<string, number>>((m, e) => {
      const g = getExerciseMetadata(e.name).muscle_target_primary; m[g] = (m[g] ?? 0) + e.sets; return m;
    }, {});
    const same = off.map((e, i) => (i === at ? { ...e, sets } : e));
    expect(perMuscle(on)).toEqual(perMuscle(same));
  });
  it('a swap still lists the bar, never first', () => {
    person('incepator');
    const { rows } = resolveSwapPickList('Barbell Curl Standing', 0);
    expect(rows.filter((r) => r.prePick)).toEqual([rows[0]]);
    expect(getExerciseMetadata(rows[0]!.engineName).equipment_type).toBe('dumbbell');
    const press = resolveSwapPickList('Seated DB Press', 0).rows.map((r) => r.engineName);
    expect(press.slice(-2)).toEqual(['OHP', 'Landmine Shoulder Press']);
    expect(press.map(mayPickBar)).toEqual([true, true, true, false, false]);
  });
  it('an accepted swap to the bar is her choice', async () => {
    person('incepator');
    answerProposal({ from: 'Seated DB Press', to: 'OHP', reason: 'better' }, 'yes', NOW.getTime() - DAY);
    expect((await plan(true)).map((e) => e.name)).toContain('OHP');
  });
});
