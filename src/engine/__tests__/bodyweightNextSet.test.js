// dp_bodyweight_next_set_v1 (2026-12-22, probe follow1222) — Glute-Ham Raise asked for 8
// again after sets of 4 and 3: a bodyweight move got no adjustment between sets.
import { describe, it, expect } from 'vitest';
import { bodyweightNextSet } from '../dp/bodyweightNextSet.js';

const t = (/** @type {string} */ key) => key;
const HARD = 10, FINE = 7.5, EASY = 6.5;
const after = (reps, recReps, rpe, addedKg = 0) => bodyweightNextSet({ reps, recReps, rpe, addedKg, maxReps: 10 }, t);

describe('bodyweightNextSet', () => {
  it('goes down with him: 4 of 8, hard, then 3 of 3, hard', () => {
    expect(after(4, 8, HARD)).toMatchObject({ adjust: true, dir: 'down', newReps: 3 });
    expect(after(3, 3, HARD)).toMatchObject({ dir: 'down', newReps: 2 });
    expect(after(1, 1, HARD).adjust).toBe(false);
  });

  it('a hard set on the target still asks for less', () => {
    expect(after(8, 8, HARD)).toMatchObject({ dir: 'down', newReps: 7 });
  });

  it('12 of 8, hard: 11 next is announced as a climb, not a drop (audit R5-081)', () => {
    expect(after(12, 8, HARD)).toMatchObject({ dir: 'up', newReps: 11, msg: 'workout.adjust.overPerformReps' });
  });

  it('goes up with him: easy adds a rep, more than asked becomes the target', () => {
    expect(after(8, 8, EASY)).toMatchObject({ dir: 'up', newReps: 9 });
    expect(after(10, 8, FINE)).toMatchObject({ dir: 'up', newReps: 10 });
    expect(after(14, 8, EASY)).toMatchObject({ dir: 'up', newReps: 14 });
  });

  it('holds on target, at the top of the range, and when he stopped early with reps left', () => {
    expect(after(8, 8, FINE).adjust).toBe(false);
    expect(after(10, 10, EASY).adjust).toBe(false);
    expect(after(5, 8, EASY).adjust).toBe(false);
  });

  it('short but fine: the reps he did', () => {
    expect(after(6, 8, FINE)).toMatchObject({ dir: 'down', newReps: 6 });
  });

  it('added weight comes off first after a hard set', () => {
    expect(after(8, 8, HARD, 10)).toMatchObject({ dir: 'down', newKg: 7.5, newReps: 8 });
    expect(after(4, 8, HARD, 10)).toMatchObject({ newKg: 5, newReps: 5 });
    expect(after(8, 8, HARD, 2.5)).toMatchObject({ newKg: 0, msg: 'workout.adjust.greuNoAdded' });
  });
});
