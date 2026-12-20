// The kg / warm-up / per-set numbers every screen shows for an adapted day.
import { describe, it, expect, beforeEach } from 'vitest';
import { scaledTargetKg, exercisesUnderLoad, warmupUnderLoad, plannedSet } from '../../lib/sessionLoad';
import type { PlannedExercise } from '../../lib/engineWrappers';
import { warmupRampFor } from '../../../engine/warmupRamp.js';
import { DB } from '../../../db.js';

const DELOAD = { energyAdjustment: null, deloadPctDecrement: 12.5 };
const ex = (over: Partial<PlannedExercise> = {}): PlannedExercise =>
  ({ id: 'a', name: 'Impins', engineName: 'Flat Barbell Bench', sets: 4, targetReps: 8, targetKg: 100, restSec: 120, ...over }) as PlannedExercise;

beforeEach(() => localStorage.clear());

describe('sessionLoad', () => {
  it('normal day and bodyweight rows are untouched', () => {
    expect(scaledTargetKg(ex(), 'normal', DELOAD)).toBe(100);
    expect(scaledTargetKg(ex({ isBodyweight: true, targetKg: 10 }), 'minus', DELOAD)).toBe(10);
  });

  it('deload: never more than one rung under the last logged weight', () => {
    expect(scaledTargetKg(ex(), 'minus', DELOAD)).toBeLessThanOrEqual(87.5);
    DB.set('logs', [{ ex: 'Flat Barbell Bench', w: 100, kg: 100, reps: 8, set: 1, rpe: 7.5, ts: Date.now(), session: 1, date: '2026-12-01' }]);
    const kg = scaledTargetKg(ex(), 'minus', DELOAD);
    expect(kg).toBeGreaterThan(90);
    expect(kg).toBeLessThan(100);
  });

  it('an adapted day drops the opener / back-off shape', () => {
    const [row] = exercisesUnderLoad([ex({ openKg: 60, openReps: 10, setTargets: [{ kg: 60, reps: 10 }, { kg: 100, reps: 8 }] })], 'minus', DELOAD);
    expect(row).not.toHaveProperty('setTargets');
    expect(row).not.toHaveProperty('openKg');
    expect(row!.targetKg).toBeLessThan(100);
  });

  it('the warm-up never reaches the lighter working set', () => {
    const plan = warmupRampFor(100, { exerciseName: 'Flat Barbell Bench' });
    const working = scaledTargetKg(ex(), 'minus', DELOAD);
    // The plan's own ramp does reach it: 90 kg primer before an 87.5 kg set.
    expect(Math.max(...plan.map((s) => s.kg))).toBeGreaterThanOrEqual(working);
    const steps = warmupUnderLoad(plan, ex(), 'minus', DELOAD);
    expect(steps.length).toBeGreaterThan(0);
    expect(Math.max(...steps.map((s) => s.kg))).toBeLessThan(working);
  });

  it('plannedSet: opener first, then the target; a full shape per set', () => {
    expect(plannedSet(ex({ openKg: 60, openReps: 10 }), 0)).toEqual({ kg: 60, reps: 10 });
    expect(plannedSet(ex({ openKg: 60, openReps: 10 }), 1)).toEqual({ kg: 100, reps: 8 });
    const shaped = ex({ sets: 3, setTargets: [{ kg: 60, reps: 10 }, { kg: 100, reps: 8 }, { kg: 80, reps: 10 }] });
    expect([0, 1, 2].map((k) => plannedSet(shaped, k).kg)).toEqual([60, 100, 80]);
  });
});
