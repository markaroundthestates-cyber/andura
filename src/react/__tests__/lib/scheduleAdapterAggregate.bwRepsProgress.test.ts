// R3-38: a bodyweight core lift logs 0 kg, which the engine's history leaves out, so five
// sessions of 3 x 25 easy still asked for 12 and "getting to know you".
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate.compose';
import { DB } from '../../../db.js';

const DAY = 86_400_000;
const EASY = 6.5, FINE = 7.5, HARD = 8.5;

function log(ex: string, sessions: Array<[number, number[], number]>, extra: object = {}): void {
  const now = Date.now();
  DB.set('logs', sessions.flatMap(([daysAgo, reps, rpe]) => reps.map((r, k) => ({
    ex, w: 0, kg: 0, reps: String(r), rpe, set: k + 1, sets: 1,
    ts: now - daysAgo * DAY + k * 120_000, session: now - daysAgo * DAY - 600_000, ...extra,
  }))).sort((a, b) => b.ts - a.ts));
}
const plan = (ex: string) => buildSwappedExercise(ex, 0, 'test');

describe('dp_bodyweight_reps_progress_v1', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it.each(['Dead Bug', 'Hanging Leg Raise', 'Reverse Crunch', 'Bicycle Crunch', 'Ab Wheel Rollout', '45° Hyperextension'])(
    '%s: five sessions of 25 easy reps ask for 25, not for a first-day number', (ex) => {
      // A back extension holds a plate: with dp_added_plate_v1 it gets one instead (next test).
      if (ex === '45° Hyperextension') localStorage.setItem('_devFlags', JSON.stringify({ dp_added_plate_v1: false }));
      log(ex, [15, 11, 8, 4, 1].map((d) => [d, [25, 25, 25], EASY]));
      const next = plan(ex);
      expect(next.targetReps).toBe(25);
      expect(next.targetKg).toBe(0);
      expect(next.recReason?.status).not.toBe('INIT');
      expect(next.repsBand).toBeUndefined();
    });

  it('45° Hyperextension: after those sessions the first plate, not 25 again', () => {
    log('45° Hyperextension', [15, 11, 8, 4, 1].map((d) => [d, [25, 25, 25], EASY]));
    expect(plan('45° Hyperextension')).toMatchObject({ targetKg: 2.5, targetReps: 12 });
  });

  it('inside the range the reps climb one by one, from the middle set', () => {
    log('Hanging Leg Raise', [[3, [10, 9, 8], FINE]]);
    expect(plan('Hanging Leg Raise').targetReps).toBe(10);
  });

  // 8, 7, 6 all hard: each hard set asks the next for one less, so that was a day of eights.
  it('after hard sets the reps hold', () => {
    log('Hanging Leg Raise', [[3, [8, 7, 6], HARD], [7, [12, 12, 12], EASY]]);
    expect(plan('Hanging Leg Raise').targetReps).toBe(8);
  });

  it('a light week does not set the target, and no history is still a first day', () => {
    log('Dead Bug', [[2, [6, 6], EASY]], { dl: true });
    const cold = plan('Dead Bug');
    expect(cold.recReason?.status).toBe('INIT');
  });

  it('a timed hold keeps its seconds', () => {
    log('Plank', [[3, [0, 0], FINE]]);
    expect(plan('Plank').targetReps).toBe(0);
  });

  it('flag OFF: the first-day number', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_bodyweight_reps_progress_v1: false }));
    log('Dead Bug', [[1, [25, 25, 25], EASY]]);
    expect(plan('Dead Bug').targetReps).toBeLessThan(25);
  });
});
