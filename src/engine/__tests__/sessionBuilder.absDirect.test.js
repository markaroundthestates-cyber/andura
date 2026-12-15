// dp_abs_direct_v1 (founder 2026-12-14) — one ab slot by a count-neutral swap, never an add.
import { describe, it, expect } from 'vitest';
import { buildSession } from '../sessionBuilder.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { buildExclusionTokens } from '../movementExclusion.js';

const CTX = {
  profileTier: 'T2',
  prNames: [],
  seed: 'abs-direct-seed',
  equipment: { available: ['bailib_stack', 'matrix_cable', 'machine_plates', 'dumbbell', 'barbell_plates', 'leg_machine', 'pec_deck', 'barbell_heavy', 'leg_machine_heavy', 'leg_press_plates', 'calf_machine', 'light_iso_db', 'light_iso_cable'] },
};
const group = (name) => getExerciseMetadata(name)?.muscle_target_primary;
const SPINE_NEUTRAL = ['Pallof Press Cable Standing', 'Dead Bug', 'Side Plank', 'Plank'];

describe('sessionBuilder — abs off (Codex audit 12-15)', () => {
  it('noDirectCore: no leg / lower / full day seats an ab lift, whatever the seed', () => {
    for (const cluster of ['legs', 'lower', 'full']) {
      for (let i = 0; i < 40; i++) {
        const ex = buildSession(cluster, { ...CTX, seed: `abs-off-${i}`, noDirectCore: true }).exercises;
        expect(ex.filter((e) => group(e.name) === 'core').map((e) => e.name), `${cluster} #${i}`).toEqual([]);
        expect(ex.length).toBeGreaterThan(3);
      }
    }
  });
});

describe('sessionBuilder — ABS DIRECT swap', () => {
  it('seats one ab exercise LAST with the decided sets, the session keeps its length', () => {
    const base = buildSession('pull', CTX).exercises;
    const withAbs = buildSession('pull', { ...CTX, absDirect: { sets: 3 } }).exercises;
    expect(withAbs.length).toBe(base.length);
    const last = withAbs[withAbs.length - 1];
    expect(group(last.name)).toBe('core');
    expect(last.sets).toBe(3);
    expect(getExerciseMetadata(last.name).metric_type).not.toBe('time');
  });

  it('the swapped-out slot is an isolation of a group that still trains today', () => {
    const base = buildSession('pull', CTX).exercises.map((e) => e.name);
    const withAbs = buildSession('pull', { ...CTX, absDirect: { sets: 3 } }).exercises.map((e) => e.name);
    const removed = base.filter((n) => !withAbs.includes(n));
    expect(removed).toHaveLength(1);
    expect(getExerciseMetadata(removed[0]).tier ?? 2).toBeGreaterThan(1);
    expect(withAbs.some((n) => group(n) === group(removed[0]))).toBe(true);
  });

  it('funded by the freed sets: the total never grows, every other exercise keeps its dose (Codex)', () => {
    const vt = { back: 18, biceps: 14, shoulders: 16, forearms: 0, chest: 14, triceps: 12 };
    const sum = (xs) => xs.reduce((n, e) => n + e.sets, 0);
    for (const cluster of ['pull', 'push']) {
      const base = buildSession(cluster, { ...CTX, volumeTargets: vt }).exercises;
      const on = buildSession(cluster, { ...CTX, volumeTargets: vt, absDirect: { sets: 3 } }).exercises;
      expect(on.some((e) => group(e.name) === 'core'), cluster).toBe(true);
      expect(sum(on), cluster).toBeLessThanOrEqual(sum(base));
      for (const e of on.filter((x) => group(x.name) !== 'core')) {
        expect(base.find((b) => b.name === e.name)?.sets, `${cluster} ${e.name}`).toBe(e.sets);
      }
    }
  });

  it('the slack must cover every ab day of the week, not just today (Codex)', () => {
    // biceps 11/wk (MEV 8): one 3-set curl fits the slack once, not on two ab days.
    const vt = { back: 10, biceps: 11, shoulders: 8, forearms: 0, chest: 8, triceps: 6 };
    const perGroup = { spate: 2, biceps: 2, umeri: 2, antebrate: 2 };
    const once = buildSession('pull', { ...CTX, volumeTargets: vt, weeklySessionsPerGroup: perGroup, absDirect: { sets: 3, days: 1 } }).exercises;
    const twice = buildSession('pull', { ...CTX, volumeTargets: vt, weeklySessionsPerGroup: perGroup, absDirect: { sets: 3, days: 2 } }).exercises;
    expect(once.some((e) => group(e.name) === 'core')).toBe(true);
    expect(twice.some((e) => group(e.name) === 'core')).toBe(false);
  });

  it('every group at its weekly minimum → no victim → no abs today (never an add)', () => {
    const atMev = { back: 10, biceps: 8, shoulders: 8, forearms: 0, chest: 8, triceps: 6 };
    const base = buildSession('pull', { ...CTX, volumeTargets: atMev }).exercises;
    const withAbs = buildSession('pull', { ...CTX, volumeTargets: atMev, absDirect: { sets: 3 } }).exercises;
    expect(withAbs.map((e) => e.name)).toEqual(base.map((e) => e.name));
  });

  it('a refused deadlift (L5-S1) keeps the ab pick spine-neutral', () => {
    const excludedMovements = buildExclusionTokens([], ['squat', 'deadlift', 'hip-thrust']);
    const ex = buildSession('pull', { ...CTX, excludedMovements, absDirect: { sets: 2 } }).exercises;
    const abs = ex.filter((e) => group(e.name) === 'core');
    expect(abs).toHaveLength(1);
    expect(SPINE_NEUTRAL).toContain(abs[0].name);
  });

  it('no absDirect → byte-identical session', () => {
    expect(buildSession('pull', { ...CTX, absDirect: null })).toEqual(buildSession('pull', CTX));
  });
});
