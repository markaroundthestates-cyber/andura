// dp_bodyweight_hard_holds_v1 (beginner month 2026-12-23) - all the reps done but every set rated
// hard: 12, 11, 10, 9 as the workout itself asked, and the next session read ten. Eight sessions
// later a Reverse Crunch of 12 was asked for 3.
import { describe, it, expect, beforeEach } from 'vitest';
import { bodyweightNextSession, bodyweightNextSet } from '../bodyweightNextSet.js';

/** Sets in the order done, [reps, rpe]; newest-first rows. */
const day = (n, ...sets) => sets.map(([reps, rpe], k) => ({ ex: 'Reverse Crunch', w: 0, reps: String(reps), rpe, ts: n * 86_400_000 + k * 120_000, session: n * 86_400_000 })).reverse();
const next = (...sets) => bodyweightNextSession(day(1, ...sets), 15)?.reps;
const t = (/** @type {string} */ k) => k;

beforeEach(() => localStorage.clear());

describe('hard, every rep done', () => {
  it('the target holds', () => {
    expect(next([12, 8.5], [11, 8.5], [10, 8.5], [9, 8.5])).toBe(12);
  });
  it('for eight sessions in a row too', () => {
    let target = 12;
    for (let s = 1; s <= 8; s++) {
      const sets = [];
      let reps = target;
      for (let k = 0; k < 3; k++) {
        sets.push([reps, 8.5]);
        reps = bodyweightNextSet({ reps, recReps: reps, rpe: 8.5, addedKg: 0, maxReps: 15 }, t)?.newReps ?? reps;
      }
      target = bodyweightNextSession(day(s, ...sets), 15).reps;
    }
    expect(target).toBe(12);
  });
});

describe('falling short', () => {
  it('twelve asked, eight and fewer done: down to what he does', () => {
    expect(next([8, 8.5], [7, 8.5], [6, 8.5])).toBe(8);
  });
  it('never under five while his best set shows more', () => {
    expect(next([9, 7.5], [3, 9.5], [2, 9.5])).toBeGreaterThanOrEqual(5);
    expect(next([4, 9.5], [2, 9.5], [1, 9.5])).toBe(4);
  });
});

it('sets that were not hard are read as before', () => {
  const sets = [[12, 6.5], [12, 6.5], [13, 7.5]];
  const on = next(...sets);
  localStorage.setItem('_devFlags', JSON.stringify({ dp_bodyweight_hard_holds_v1: false }));
  expect(next(...sets)).toBe(on);
  expect(next([12, 8.5], [11, 8.5], [10, 8.5], [9, 8.5])).toBe(10);
});
