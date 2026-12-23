// Presses from behind the neck are never the coach's idea (founder 2026-12-23: the shoulder at
// the end of its range, under load). Two of the three had no D rank, one logged set brought any of
// them back, and a painful press could be replaced by one.
import { describe, it, expect, beforeEach } from 'vitest';
import { poolForGroup } from '../sessionBuilder.js';
import { EXERCISE_METADATA } from '../exerciseLibrary.js';
import { EXERCISE_TIER_RANK } from '../exerciseTierRank.js';
import { resolveSubstitute } from '../dp/painMemory.js';
import { buildSwapPickList, findRefusalPool, getFallbackCascade } from '../alternativeFinder.js';

const NECK = ['Behind-the-Neck Press', 'Behind-the-Neck Push Press', 'Smith Behind-Neck Press'];
const TYPES = ['barbell', 'dumbbell', 'machine', 'cable', 'band', 'bodyweight'];
const GYMS = Array.from({ length: 64 }, (_, k) => TYPES.filter((_t, i) => (k >> i) & 1));
const pool = (gym, { logged = [], pins = null } = {}) => [1, 2, 3].flatMap((tier) =>
  poolForGroup('umeri', new Set(gym), tier, 3, new Set(logged), 7, null, pins, null, true).map((e) => e.name));

beforeEach(() => localStorage.clear());

describe('presses from behind the neck', () => {
  it('are in the library, for experienced lifters, on the blocklist', () => {
    for (const n of NECK) {
      expect(EXERCISE_METADATA[n].skill_level, n).toBe('advanced');
      expect(EXERCISE_TIER_RANK[n], n).toBe('D');
    }
  });

  it.each([['nobody logged them', []], ['he logged all three', NECK]])('no gym, however empty, gets one: %s', (_n, logged) => {
    for (const gym of GYMS) expect(pool(gym, { logged }).filter((n) => NECK.includes(n)), gym.join()).toEqual([]);
  });

  it('a bar and nothing else still gives a press he can do', () => {
    expect(pool(['barbell'], { logged: NECK })).toContain('OHP');
  });

  it('never stands in for a painful lift, a stored choice included', () => {
    for (const ex of Object.keys(EXERCISE_METADATA)) for (const region of [undefined, 'umeri', 'gat']) {
      expect(NECK, ex).not.toContain(resolveSubstitute(ex, region));
    }
    expect(resolveSubstitute('Smith Behind-Neck Press', undefined)).toBe('Smith OHP');
    const pins = { 'Klokov Press': 'Behind-the-Neck Press' };
    for (const gym of GYMS) expect(pool(gym, { logged: ['Klokov Press'], pins }).filter((n) => NECK.includes(n))).toEqual([]);
  });

  it('is offered by no swap, refusal or busy machine', () => {
    for (const ex of Object.keys(EXERCISE_METADATA).filter((n) => EXERCISE_METADATA[n].muscle_target_primary === 'umeri' && !NECK.includes(n))) {
      const offers = [...buildSwapPickList(ex).items, ...findRefusalPool(ex).candidates].map((x) => x.name);
      for (const gym of GYMS) { const r = getFallbackCascade(ex, gym); offers.push(r.exercise, ...(r.exercises ?? [])); }
      expect(offers.filter((n) => NECK.includes(n)), ex).toEqual([]);
    }
  });
});
