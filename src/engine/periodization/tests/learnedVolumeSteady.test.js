// dp_learned_volume_steady_v1 (audit R4-025) — his first weekend (3 chest sets) and the week
// still running taught that chest needs almost nothing: 8 -> 6 sets a week, for good.
import { afterEach, describe, expect, it } from 'vitest';
import { learnVolumeLandmarks } from '../learnedVolume.js';
import { computeMuscleVolumeTarget } from '../volumeLandmarks.js';

const DAY = 86400000;
const MON = new Date('2026-09-07T18:00:00').getTime();
const OLD = { fixInversions: true };
const STEADY = { ...OLD, steady: true };
/** [week, day, sets, kg, extra] → chest rows; the load is held all along. */
const rows = (list) => list.flatMap(([w, d, n, kg = 50, extra = {}]) => Array.from({ length: n }, (_, i) => ({
  ex: 'Flat Chest Press Machine', w: kg, reps: 10, rpe: 7.5, ts: MON + (w * 7 + d) * DAY + i * 150000, ...extra,
})));
const full = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [[from + i, 0, 6], [from + i, 3, 6]]).flat();
const target = (learned, extra = {}) => computeMuscleVolumeTarget({
  muscleGroup: 'chest', personaId: 'gigica', goalId: 'hipertrofie', blockScaling: 1, phaseVolumeMul: 1, experienceId: 'intermediar', learned, ...extra,
}).sets;
afterEach(() => localStorage.clear());

describe('weeks that teach', () => {
  it('a first weekend of 3 sets changes nothing', () => {
    const clean = learnVolumeLandmarks(rows(full(1, 8)), undefined, STEADY).chest;
    const withWeekend = rows([[0, 5, 3], ...full(1, 8)]);
    expect(learnVolumeLandmarks(withWeekend, undefined, STEADY).chest.mav).toBe(clean.mav);
    expect(learnVolumeLandmarks(withWeekend, undefined, OLD).chest.mav).toBeLessThan(clean.mav - 2);
  });

  it('neither the week still running, a light week, nor a week of holiday', () => {
    const base = learnVolumeLandmarks(rows([...full(0, 9), [10, 0, 6]]), undefined, STEADY).chest.mav;
    const mav = (list) => learnVolumeLandmarks(rows(list), undefined, STEADY).chest.mav;
    expect(mav([...full(0, 9), [10, 0, 2]])).toBe(base);
    expect(mav([...full(0, 4), [5, 0, 5, 50, { dl: true }], [5, 3, 5, 50, { dl: true }], ...full(6, 9), [10, 0, 6]])).toBe(base);
    expect(mav([...full(0, 4), [5, 2, 3], ...full(6, 9), [10, 0, 6]])).toBe(base);
  });

  it('a band learned wrong goes back when the good weeks say nothing', () => {
    const climbing = rows(Array.from({ length: 8 }, (_, w) => [w, 0, 10, 50 + w * 2.5]));
    const prior = { chest: { mev: 4.8, mav: 8.4, n: 12 } };
    expect(learnVolumeLandmarks(climbing, prior, STEADY).chest).toMatchObject({ mev: 8, mav: 14 });
  });
});

describe('the weekly minimum', () => {
  const low = { chest: { mev: 4.8, mav: 8.4 } };
  it('a learned dose never plans chest under 8 sets', () => {
    expect(target(low)).toBe(8);
    expect(target(low, { experienceId: 'avansat', goalId: 'slabire' })).toBeGreaterThanOrEqual(8);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_learned_volume_steady_v1: false }));
    expect(target(low)).toBeLessThan(8);
  });

  it('a light week still goes under, and nothing learned leaves the table as it was', () => {
    expect(target(low, { phaseVolumeMul: 0.55 })).toBe(4);
    const on = target(undefined);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_learned_volume_steady_v1: false }));
    expect(target(undefined)).toBe(on);
  });
});
