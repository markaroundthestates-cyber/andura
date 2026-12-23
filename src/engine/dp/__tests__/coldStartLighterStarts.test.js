// dp_coldstart_lighter_starts_v1 — cable starts that opened too heavy with nothing logged:
// a one-arm lateral raise at a face pull's multiplier, a one-arm curl at the two-arm curl's load,
// an overhead extension at the pushdown's.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../../dp.js';
import { populationPriorE1RM } from '../populationPrior.js';

const LATERAL = 'Cable Lateral Raise';
const EGYPTIAN = 'Egyptian Lateral Raise';
const REAR = 'Cable Rear Delt Fly';
const CURL = 'Bayesian Curl';
const OVERHEAD = 'Cable Overhead Triceps Extension Rope';
const OVERHEAD_EZ = 'Cable Overhead Triceps Extension EZ-bar';
const BEHIND = 'Behind-the-Back Cable Lateral';
const who = (sex, experience, bodyweightKg = sex === 'm' ? 78 : 66) => ({ bodyweightKg, sex, experience, age: 30 });
const flag = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_coldstart_lighter_starts_v1: on }));
const both = (fn) => [false, true].map((on) => { flag(on); return fn(); });
const LEVELS = ['beginner', 'intermediate', 'advanced'];

beforeEach(() => localStorage.clear());

describe('lighter first loads', () => {
  it.each([
    [LATERAL, 12, who('m', 'beginner'), 7.5, 5],
    [LATERAL, 12, who('m', 'intermediate'), 12.5, 8.75],
    [LATERAL, 12, who('f', 'intermediate'), 8.75, 5],
    [EGYPTIAN, 12, who('m', 'intermediate'), 12.5, 8.75],
    [EGYPTIAN, 12, who('f', 'beginner'), 5, 3.75],
    [REAR, 12, who('m', 'beginner'), 7.5, 5],
    [REAR, 12, who('f', 'beginner'), 5, 3.75],
    [CURL, 10, who('m', 'beginner'), 9, 5],
    [CURL, 10, who('f', 'intermediate'), 9, 5],
    [OVERHEAD, 10, who('m', 'beginner'), 14, 9],
    [OVERHEAD, 10, who('f', 'beginner'), 9, 5],
    [OVERHEAD, 10, who('f', 'intermediate'), 14, 9],
    [OVERHEAD_EZ, 10, who('m', 'beginner'), 14, 9],
    [OVERHEAD_EZ, 10, who('f', 'intermediate', 60), 14, 9],
    [BEHIND, 12, who('m', 'beginner'), 9, 5],
    [BEHIND, 12, who('f', 'intermediate'), 9, 5],
  ])('%s x %i, %o: %d -> %d kg', (ex, reps, profile, was, is) => {
    const kg = () => DP.coldStartPopulationSeed(ex, reps, profile)?.kg;
    expect(both(kg)).toEqual([was, is]);
    localStorage.removeItem('_devFlags');
    expect(kg()).toBe(is); // on by default
  });

  it('a trained man keeps his curl and overhead start', () => {
    for (const ex of [CURL, OVERHEAD, OVERHEAD_EZ]) for (const level of LEVELS.slice(1)) {
      const [was, is] = both(() => populationPriorE1RM(ex, who('m', level)).e1rm);
      expect(is, `${ex} ${level}`).toBe(was);
    }
  });

  it('past the beginner level the rear delt fly keeps its start', () => {
    for (const sex of ['m', 'f']) for (const level of LEVELS.slice(1)) {
      const [was, is] = both(() => populationPriorE1RM(REAR, who(sex, level)).e1rm);
      expect(is, `${sex} ${level}`).toBe(was);
    }
  });

  it('nothing opens heavier, whatever the body weight, and no neighbour moves', () => {
    for (const sex of ['m', 'f']) for (const level of LEVELS) for (const bw of [48, 60, 75, 95, 125]) {
      for (const ex of [LATERAL, EGYPTIAN, BEHIND, REAR, CURL, OVERHEAD, OVERHEAD_EZ]) {
        const [was, is] = both(() => DP.coldStartPopulationSeed(ex, 10, who(sex, level, bw)).kg);
        expect(is, `${ex} ${sex} ${level} ${bw}`).toBeLessThanOrEqual(was);
        expect(is).toBeGreaterThan(0);
      }
      for (const ex of ['Face Pull', 'DB Lateral Raise', 'Cable Curl', 'Cable Triceps Pushdown Rope', 'Cable Single-Arm Overhead Triceps Extension']) {
        const [was, is] = both(() => populationPriorE1RM(ex, who(sex, level, bw)).e1rm);
        expect(is, ex).toBe(was);
      }
    }
  });

  it('a logged relative still decides, with the same load', () => {
    const ts = Date.now() - 2 * 86400000;
    for (const [src, w, ex] of [['DB Lateral Raise', 8, LATERAL], ['Cable Curl', 23, CURL], ['Cable Triceps Pushdown Rope', 27, OVERHEAD]]) {
      localStorage.setItem('logs', JSON.stringify([0, 1, 2].map((i) => ({ ex: src, w, reps: 12, rpe: 7.5, ts: ts + i * 180000, session: ts }))));
      const [was, is] = both(() => DP.coldStartTransfer(ex, 10)?.kg);
      expect(was, ex).toBeGreaterThan(0);
      expect(is, ex).toBe(was);
    }
  });
});
