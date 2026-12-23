// dp_first_load_by_risk_v1 — a failed bench puts the bar on his chest, a failed curl ends on the
// floor: with nothing logged, the first kind opens lower.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../../dp.js';
import { failRisk } from '../failRisk.js';
import { EXERCISE_METADATA } from '../../exerciseLibrary.js';

const NOW = new Date('2026-03-16T10:00:00Z').getTime();
const DAY = 86_400_000;
const who = (sex, experience) => ({ bodyweightKg: sex === 'm' ? 78 : 66, sex, experience, age: 30 });
const flag = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_first_load_by_risk_v1: on }));
const both = (fn) => [false, true].map((on) => { flag(on); return fn(); });
const logged = (ex, w, reps, rpe) => [1, 2, 3].map((i) => ({ ex, w, reps, rpe, set: i, ts: NOW - DAY + i * 200_000, session: NOW - DAY }));

beforeEach(() => localStorage.clear());

describe('failRisk', () => {
  it.each([
    ['trapped', ['Flat Barbell Bench', 'Incline Barbell Bench', 'Close-Grip Bench Press', 'Barbell Back Squat (High Bar)', 'Front Squat', 'BB Good Morning', 'OHP', 'Lying Triceps Extension EZ-bar', 'DB Lying Triceps Extension Cross-Body', 'DB Fly', 'Flat DB Press', 'DB Shoulder Press', 'DB Overhead Triceps Extension Two-Hand', 'Kettlebell Single-Arm Press']],
    ['between', ['Leg Press', 'Hack Squat Machine', 'Smith Machine Bench', 'Romanian Deadlift', 'Barbell Row', 'Goblet Squat', 'Dip', 'Weighted Dip']],
    ['drops', ['Barbell Curl Standing', 'Hammer Curl', 'DB Cross-Body Hammer', 'Lateral Raises', 'Lat Pulldown', 'Pec Deck Plate-Loaded', 'Chest-Supported Row', 'Bayesian Curl', 'Leg Curl']],
  ])('%s: %j', (cls, lifts) => {
    expect(lifts.filter((ex) => !(ex in EXERCISE_METADATA))).toEqual([]);
    for (const ex of lifts) expect(failRisk(ex), ex).toBe(cls);
  });

  it('every lift of the library has a described station; an unknown one is careful', () => {
    const types = new Set(['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'band']);
    expect(Object.entries(EXERCISE_METADATA).filter(([, m]) => !types.has(m.equipment_type)).map(([n]) => n)).toEqual([]);
    expect(failRisk('My Own Press')).toBe('trapped');
  });

  it('no free-bar or dumbbell press, and no bar squat, is filed as safe', () => {
    const loose = Object.entries(EXERCISE_METADATA)
      .filter(([n, m]) => ['barbell', 'dumbbell'].includes(m.equipment_type) && /press|bench|squat/i.test(n) && failRisk(n) === 'drops')
      .map(([n]) => n);
    expect(loose.filter((n) => !/row|curl|raise|fly|kickback/i.test(n))).toEqual([]);
  });
});

describe('the first load', () => {
  it.each([
    ['Flat Barbell Bench', who('m', 'intermediate')],
    ['OHP', who('m', 'intermediate')],
    ['Romanian Deadlift', who('f', 'intermediate')],
  ])('%s opens lower with nothing logged', (ex, profile) => {
    const [was, is] = both(() => DP.coldStartPopulationSeed(ex, 8, profile).kg);
    expect(is).toBeLessThan(was);
    expect(is).toBeGreaterThan(was * 0.6);
  });

  it('off a related lift too', () => {
    localStorage.setItem('logs', JSON.stringify(logged('Flat Barbell Bench', 70, 8, 8)));
    const [was, is] = both(() => DP.coldStartTransfer('Incline Barbell Bench', 8));
    expect(is.source).toBe(was.source);
    expect(is.kg).toBeLessThan(was.kg);
  });

  it('a lift he can let go of and the leg press keep their start', () => {
    for (const ex of ['Lat Pulldown', 'Hammer Curl', 'Lateral Raises', 'Leg Press']) {
      const [was, is] = both(() => DP.coldStartPopulationSeed(ex, 10, who('m', 'intermediate')).kg);
      expect(is, ex).toBe(was);
    }
  });

  it('nothing opens heavier, in any class', () => {
    for (const ex of Object.keys(EXERCISE_METADATA)) for (const sex of ['m', 'f']) {
      const [was, is] = both(() => DP.coldStartPopulationSeed(ex, 10, who(sex, 'beginner'))?.kg ?? 0);
      expect(is, `${ex} ${sex}`).toBeLessThanOrEqual(was);
    }
  });
});
