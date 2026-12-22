// dp_lift_scores_v1 — the consensus score orders the lifts; under 4 points apart they tie.

import { describe, it, expect } from 'vitest';
import { buildSession, movementKey, poolForGroup } from '../sessionBuilder.js';
import { EXERCISE_METADATA, getExerciseMetadata, isActiveMeta } from '../exerciseLibrary.js';
import { TIER_SELECTABLE_SA } from '../exerciseTierRank.js';
import { CONSENSUS_SCORE, SCORE_TIE, clearlyBetter, consensusScore } from '../exerciseConsensus.js';

const ALL = ['barbell', 'dumbbell', 'machine', 'cable', 'band'];
const PICK = { advanced: false, regular: null };
const pool = (group, { logged = [], seed = 's1', pick = PICK, equipment = ALL } = {}) => poolForGroup(
  group, new Set(equipment), 3, 3, new Set(logged), seed, null, null, null, true,
  null, false, null, null, false, null, pick,
).map((e) => e.name);
const SEEDS = Array.from({ length: 30 }, (_, i) => `u${i}|2026-11-02|0`);

describe('the scores', () => {
  it('cover every lift the coach may propose, under its library name', () => {
    const proposable = Object.keys(EXERCISE_METADATA).filter((n) => isActiveMeta(EXERCISE_METADATA[n]) || TIER_SELECTABLE_SA.has(n));
    expect(proposable.filter((n) => CONSENSUS_SCORE[n] === undefined)).toEqual([]);
    expect(Object.keys(CONSENSUS_SCORE).filter((n) => !EXERCISE_METADATA[n])).toEqual([]);
  });

  it('a gap of 3.9 is a tie, 4 is not', () => {
    expect(clearlyBetter(89.9, 86)).toBe(false);
    expect(clearlyBetter(90, 86)).toBe(true);
    expect(clearlyBetter(86, 90)).toBe(false);
  });

  it('pull-ups, dips and glute-ham raises are worth more to an advanced lifter', () => {
    for (const n of ['Pull-up', 'Weighted Pull-up', 'Chin-up', 'Dip', 'Glute-Ham Raise']) {
      expect(consensusScore(n, true) - consensusScore(n, false), n).toBeCloseTo(5);
    }
    expect(consensusScore('Lat Pulldown', true)).toBe(consensusScore('Lat Pulldown', false));
  });
});

describe('the order', () => {
  it('cable and dumbbell laterals tie: the one he has logged leads, whichever it is', () => {
    const lead = (logged, seed) => pool('umeri', { logged, seed, equipment: ['dumbbell', 'cable'] }).find((n) => /::lateral-raise$/.test(movementKey(n, getExerciseMetadata(n))));
    for (const seed of SEEDS) {
      expect(lead(['DB Lateral Raise'], seed)).toBe('DB Lateral Raise');
      expect(lead(['Cable Lateral Raise'], seed)).toBe('Cable Lateral Raise');
    }
  });

  it('a clearly worse lift stays behind even when logged', () => {
    for (const seed of SEEDS) {
      const names = pool('spate', { logged: ['Band-Assisted Pull-up'], seed });
      expect(names.indexOf('Band-Assisted Pull-up')).toBeGreaterThan(names.indexOf('Lat Pulldown'));
    }
  });

  it('nothing jumps over a lift 4+ points better, and the kept score never rises', () => {
    for (const g of ['piept', 'triceps', 'biceps', 'umeri', 'gambe', 'picioare-hamstrings']) {
      for (const seed of SEEDS) {
        const names = pool(g, { seed });
        names.forEach((n, i) => names.slice(i + 1).forEach((later) => {
          expect(consensusScore(later) - consensusScore(n), `${g}: ${later} after ${n}`).toBeLessThan(SCORE_TIE);
        }));
      }
    }
  });

  it('the back still takes a row and a vertical pull before a second of either', () => {
    for (const seed of SEEDS) {
      const two = pool('spate', { seed }).slice(0, 2).map((n) => getExerciseMetadata(n).movement_pattern ?? n);
      expect(new Set(two).size, two.join()).toBe(2);
    }
  });

  it('the adductors never take a glute slot, nor the shin a calf slot', () => {
    for (const cluster of ['legs', 'lower', 'full']) {
      for (const seed of SEEDS) {
        const names = buildSession(cluster, { equipment: { available: ALL }, weakGroups: [], profileTier: 'T2', prNames: [], seed, danielTierSelect: true, liftPick: PICK })
          .exercises.map((e) => e.name);
        expect(names.length).toBeGreaterThan(3);
        expect(names).not.toContain('Adduction Machine');
        expect(names).not.toContain('Tibialis Raise');
      }
    }
  });

  it('a leg day keeps one hinge and one leg curl', () => {
    for (const seed of SEEDS) {
      const hams = buildSession('legs', { equipment: { available: ALL }, weakGroups: [], profileTier: 'T2', prNames: [], seed, danielTierSelect: true, liftPick: PICK })
        .exercises.map((e) => e.name).filter((n) => getExerciseMetadata(n).muscle_target_primary === 'picioare-hamstrings');
      expect(hams.filter((n) => /Leg Curl/.test(n)), hams.join()).toHaveLength(1);
      expect(hams.filter((n) => !/Leg Curl/.test(n)), hams.join()).toHaveLength(1);
    }
  });

  it('without the flag (no liftPick) the old bands still order the pool', () => {
    const lead = (seed) => pool('umeri', { logged: ['DB Lateral Raise'], seed, pick: null }).find((n) => /::lateral-raise$/.test(movementKey(n, getExerciseMetadata(n))));
    expect(lead(SEEDS[0])).not.toBe('DB Lateral Raise');
  });
});
