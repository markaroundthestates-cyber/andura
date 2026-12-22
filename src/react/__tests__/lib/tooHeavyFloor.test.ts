// dp_bottom_rung_swap_v1 (founder 2026-12-22) — a lift whose lightest load beat him two sessions
// in a row gives its slot to an easier lift of the same movement. Real plan path.

import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { onEasierLifts, stuckAtBottom } from '../../../engine/dp/tooHeavyFloor.js';

const DAY = 86400000;
const NOW = new Date('2026-12-21T10:00:00');
type Set = { ex: string; w: number; reps: string; rpe?: number; rk?: number; ts: number; session: number; dl?: boolean };

/** Sessions newest first, `days` ago; each a list of reps at one load. */
function log(ex: string, w: number, sessions: Array<{ days: number; reps: number[]; rpe?: number; rk?: number; dl?: boolean }>): Set[] {
  return sessions.flatMap(({ days, reps, rpe = 9.5, ...rest }) => {
    const session = NOW.getTime() - days * DAY;
    return reps.map((r, i) => ({ ex, w, reps: String(r), rpe, session, ts: session + i * 180000, ...rest })).reverse();
  });
}
const swap = (rows: Set[], name: string, allowed: (n: string) => boolean = () => true, also: string[] = []) => {
  localStorage.setItem('logs', JSON.stringify(rows));
  return onEasierLifts([name, ...also].map((n) => ({ name: n, sets: 3 })), { now: NOW.getTime(), minReps: () => 8, allowed });
};

describe('stuckAtBottom', () => {
  const o = { now: NOW.getTime(), minReps: 8, prev: (kg: number) => (kg > 20 ? kg - 5 : 20) };
  const two = [{ days: 3, reps: [5, 4, 3] }, { days: 7, reps: [5, 4, 4] }];

  it('two sessions in a row short of the reps on the lightest load', () => {
    expect(stuckAtBottom(log('OHP', 20, two), o)).toBeCloseTo(20 * (1 + 5 / 30));
  });
  it('not on one session, a reached set, a lighter pin left, an easy stop, a deload or an old log', () => {
    expect(stuckAtBottom(log('OHP', 20, two.slice(0, 1)), o)).toBe(0);
    expect(stuckAtBottom(log('OHP', 20, [{ days: 3, reps: [8, 6, 5] }, two[1]!]), o)).toBe(0);
    expect(stuckAtBottom(log('OHP', 25, two), o)).toBe(0);
    expect(stuckAtBottom(log('OHP', 20, two.map((s) => ({ ...s, rpe: 7 }))), o)).toBe(0);
    expect(stuckAtBottom(log('OHP', 20, two.map((s) => ({ ...s, dl: true }))), o)).toBe(0);
    expect(stuckAtBottom(log('OHP', 20, two.map((s) => ({ ...s, days: s.days + 60 }))), o)).toBe(0);
  });
  it('a lighter load offered and passed on three sessions in a row counts as the bottom', () => {
    const passed = [3, 7, 10].map((days) => ({ days, reps: [5, 4], rk: 20 }));
    expect(stuckAtBottom(log('OHP', 25, passed), o)).toBeGreaterThan(0);
    expect(stuckAtBottom(log('OHP', 25, passed.slice(0, 2)), o)).toBe(0);
  });
});

describe('onEasierLifts', () => {
  beforeEach(() => localStorage.clear());
  const bar = log('OHP', 20, [{ days: 3, reps: [5, 4, 3] }, { days: 7, reps: [5, 4, 4] }]);

  it('the empty bar overhead x5 → the machine press, same sets', () => {
    const [e] = swap(bar, 'OHP');
    expect(e).toEqual({ name: 'Machine Shoulder Press', sets: 3, easierOf: 'OHP' });
  });
  it('the empty Smith bar on squats → the goblet squat, not another 20 kg machine', () => {
    const smith = log('Smith Machine Squat', 20, [{ days: 3, reps: [6, 5] }, { days: 7, reps: [6, 5] }]);
    expect(swap(smith, 'Smith Machine Squat')[0]!.name).toBe('Goblet Squat');
  });
  it('skips a lift already in the session, refused or without equipment; none left → unchanged', () => {
    const first = swap(bar, 'OHP')[0]!.name;
    expect(swap(bar, 'OHP', () => true, [first])[0]!.name).not.toBe(first);
    expect(swap(bar, 'OHP', (n) => n !== first)[0]!.name).not.toBe(first);
    const rows = [{ name: 'OHP', sets: 3 }];
    expect(onEasierLifts(rows, { now: NOW.getTime(), minReps: () => 8, allowed: () => false })).toBe(rows);
  });
});

describe('the plan', () => {
  async function plan(on: boolean, rows: Set[]) {
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_bottom_rung_swap_v1: on }));
    if (rows.length) localStorage.setItem('logs', JSON.stringify(rows));
    useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null });
    useOnboardingStore.setState({
      data: { age: 26, sex: 'f', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 52, height: 160,
        trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
      completed: true, completedAt: NOW.getTime() - 60 * DAY,
    });
    return (await composePlannedWorkoutToday(NOW))!.exercises.map((e) => ({ name: e.engineName!, sets: e.sets, reason: e.swapReason }));
  }

  it('names the easier lift with its reason; everything else stays', async () => {
    // Her lightest pin on the row machine (10 kg) moved 5 and 4 times, twice in a row.
    const rows = log('Chest-Supported Row', 10, [{ days: 3, reps: [5, 4] }, { days: 7, reps: [5, 4] }]);
    const off = await plan(false, rows);
    const on = await plan(true, rows);
    const at = off.findIndex((e) => e.name === 'Chest-Supported Row');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(on.length).toBe(off.length);
    expect(on[at]).toMatchObject({ name: 'Cable Row', sets: off[at]!.sets });
    expect(on[at]!.reason).toMatch(/cea mai mica greutate|lightest load/);
    expect(on.filter((_, i) => i !== at).map((e) => e.name)).toEqual(off.filter((_, i) => i !== at).map((e) => e.name));
  });

  it('nobody stuck at a lightest load → identical', async () => {
    expect(await plan(true, [])).toEqual(await plan(false, []));
    const fine = log('Lat Pulldown', 35, [{ days: 3, reps: [10, 9, 8] }, { days: 7, reps: [10, 9, 9] }]);
    expect(await plan(true, fine)).toEqual(await plan(false, fine));
  });
});
