// dp_machine_start_v1 (2026-12-23) — two women in three opened the chest press machine too heavy.
// Numbers to hold: published one-rep maxes, middle woman 37 kg on the chest machine, middle man 86.
import { beforeEach, describe, expect, it } from 'vitest';
import { DP } from '../../dp.js';

const HER = { bodyweightKg: 66, sex: 'f', experience: 'intermediate', age: 30 };
const HIM = { bodyweightKg: 78, sex: 'm', experience: 'intermediate', age: 30 };
const NEW_HER = { ...HER, experience: 'beginner' };
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_machine_start_v1: false }));
/** @param {string} ex @param {any} who @param {number} [reps] */
const start = (ex, who, reps = 8) => DP.coldStartPopulationSeed(ex, reps, who)?.kg ?? NaN;
/** What the middle lifter does for 8 with two in reserve. @param {number} max */
const works = (max) => max / (1 + 10 / 30);
/** @param {string} ex @param {number} w */
const did = (ex, w) => localStorage.setItem('logs', JSON.stringify([2, 1, 0].map((s) => {
  const ts = Date.now() - 3 * 86400000;
  return { ex, w, kg: w, reps: '10', rpe: 7.5, set: s + 1, ts: ts + s * 180000, session: ts };
})));

describe('first load on the press machines', () => {
  beforeEach(() => localStorage.clear());

  it('nothing logged: the middle woman and the middle man can do it', () => {
    expect(start('Flat Chest Press Machine', HER)).toBeLessThanOrEqual(works(37));
    expect(start('Flat Chest Press Machine', HIM)).toBeLessThanOrEqual(works(86));
    expect(start('Machine Shoulder Press', HER)).toBeLessThanOrEqual(works(31));
    expect(start('Smith Machine Bench', HER)).toBeLessThanOrEqual(works(46));
    expect(start('Horizontal Leg Press', HIM)).toBeLessThanOrEqual(works(168));
    expect(start('Flat Chest Press Machine', HER)).toBeGreaterThanOrEqual(works(37) * 0.65); // not a token load
    off();
    expect(start('Flat Chest Press Machine', HER)).toBeGreaterThan(works(37) * 1.25);
  });

  it('an incline machine opens under the flat one', () => {
    for (const who of [HER, HIM]) expect(start('Incline Chest Press Machine', who)).toBeLessThan(start('Hammer Press Machine', who));
  });

  it('from a logged bench or dumbbell press: under what that machine carries', () => {
    did('Flat Barbell Bench', 37.5); // about the middle woman's 51
    expect(DP.coldStartTransfer('Flat Chest Press Machine', 8, 'f')?.kg).toBeLessThanOrEqual(works(37));
    expect(DP.coldStartTransfer('Flat Chest Press Machine', 8, 'm')?.kg).toBeGreaterThan(DP.coldStartTransfer('Flat Chest Press Machine', 8, 'f')?.kg ?? NaN);
    did('Flat DB Press', 14); // about her 20 per hand
    expect(DP.coldStartTransfer('Flat Chest Press Machine', 8, 'f')?.kg).toBeLessThanOrEqual(works(37));
  });

  it('a wide pin does not put back what the table took off', () => {
    const seed = DP.coldStartPopulationSeed('Incline Chest Press Machine', 5, NEW_HER);
    expect(seed?.kg).toBeLessThanOrEqual((seed?.raw ?? NaN) * 1.1);
  });

  it('bars, dumbbells, pulls and the sled leg press keep their start', () => {
    const all = ['Flat Barbell Bench', 'OHP', 'Flat DB Press', 'Lat Pulldown', 'Leg Press', 'Hack Squat Machine', 'Pec Deck / Cable Fly'];
    const on = all.map((ex) => start(ex, HER));
    const man = start('Smith Machine Bench', HIM);
    off();
    expect(all.map((ex) => start(ex, HER))).toEqual(on);
    expect(start('Smith Machine Bench', HIM)).toBe(man);
  });
});
