// dp_known_lifts_v1 — the lifts he trains regularly now come before any other.

import { describe, it, expect } from 'vitest';
import { isSharedSession, regularLifts } from '../regularLifts.js';
import { buildSession, movementKey, poolForGroup } from '../sessionBuilder.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { buildExclusionTokens } from '../movementExclusion.js';
import { consensusScore } from '../exerciseConsensus.js';

const NOW = new Date('2026-11-30T18:00:00').getTime();
const groupOf = (n) => getExerciseMetadata(n).muscle_target_primary;
/** One finished session `daysAgo`, 3 sets of each lift. */
const session = (daysAgo, names, extra = {}) => ({
  ts: NOW - daysAgo * 86400000,
  exercises: names.map((engineName) => ({ engineName, sets: [{ kg: 62.5, reps: 9 }, { kg: 62.5, reps: 8 }, { kg: 62.5, reps: 8 }] })),
  ...extra,
});
const SQUAT = 'Barbell Back Squat (High Bar)';
const names = (sessions) => [...regularLifts(sessions, NOW, groupOf).keys()].sort();

describe('what counts as regular', () => {
  it('two sessions a week or more apart, on a quarter of the leg days', () => {
    expect(names([session(5, [SQUAT, 'Leg Curl']), session(19, [SQUAT, 'Leg Curl'])])).toEqual([SQUAT, 'Leg Curl'].sort());
  });

  it('not once, not twice in the same week, not long ago', () => {
    expect(names([session(5, [SQUAT])])).toEqual([]);
    expect(names([session(3, [SQUAT]), session(8, [SQUAT])])).toEqual([]);
    expect(names([session(60, [SQUAT]), session(75, [SQUAT])])).toEqual([]);
  });

  it('not the odd one out: 2 of 11 days that muscle was trained', () => {
    const days = Array.from({ length: 11 }, (_, i) => session(3 + i * 4, [i === 2 || i === 7 ? 'Hack Squat Machine' : 'Leg Press']));
    expect(names(days)).toEqual(['Leg Press']);
  });

  it('sessions shared with a friend do not count, however they were shared', () => {
    const own = [session(4, [SQUAT]), session(25, [SQUAT])];
    for (const extra of [{ fromPartner: 'x' }, { liveWith: ['u1'] }, { withFriends: true }]) {
      expect(isSharedSession({ ...extra })).toBe(true);
      expect(names([...own, ...[8, 12, 16, 30].map((d) => session(d, ['Leg Press'], extra))]), JSON.stringify(extra)).toEqual([SQUAT]);
    }
    expect(isSharedSession(session(1, [SQUAT]))).toBe(false);
  });
});

const ALL = ['barbell', 'dumbbell', 'machine', 'cable', 'band'];
const pick = (regular) => ({ advanced: false, regular: new Map(regular) });
const pool = (group, { regular = [], logged = regular.map(([n]) => n), penalties = null, equipment = ALL, seed = 's1' } = {}) => poolForGroup(
  group, new Set(equipment), 3, 3, new Set(logged), seed, penalties, null, null, true,
  null, false, null, null, false, null, pick(regular),
).map((e) => e.name);
const SEEDS = Array.from({ length: 30 }, (_, i) => `u${i}|2026-11-02|0`);

describe('they lead the pool', () => {
  it('over a clearly better lift he does not do', () => {
    const his = 'Overhead Triceps';
    expect(consensusScore('Cable Overhead Triceps Extension Rope') - consensusScore(his)).toBeGreaterThanOrEqual(4);
    for (const seed of SEEDS) expect(pool('triceps', { regular: [[his, 5]], seed })[0]).toBe(his);
    // Only logged, not regular: the better one leads.
    expect(pool('triceps', { logged: [his] })[0]).not.toBe(his);
  });

  it('his squat before the leg press he does as often, the one done most first otherwise', () => {
    expect(pool('picioare-quads', { regular: [['Leg Press', 3], [SQUAT, 3]] }).slice(0, 2)).toEqual([SQUAT, 'Leg Press']);
    expect(pool('biceps', { regular: [['Hammer Curl', 3], ['Incline DB Curl', 6]] }).slice(0, 2)).toEqual(['Incline DB Curl', 'Hammer Curl']);
  });

  it('a second regular pulldown waits for his row', () => {
    expect(pool('spate', { regular: [['Lat Pulldown', 9], ['Wide-Grip Lat Pulldown', 8], ['Cable Row', 4]] }).slice(0, 3))
      .toEqual(['Lat Pulldown', 'Cable Row', 'Wide-Grip Lat Pulldown']);
  });

  it('pain, refusals and missing equipment win over habit', () => {
    expect(pool('biceps', { regular: [['Incline DB Curl', 6]], penalties: { 'Incline DB Curl': 1 } })[0]).not.toBe('Incline DB Curl');
    expect(pool('picioare-quads', { regular: [['Leg Press', 6]], equipment: ['dumbbell'] })).not.toContain('Leg Press');
  });

  it('a lumbar exclusion keeps every hinge out, a regular one too', () => {
    const excludedMovements = buildExclusionTokens(['spate'], ['hinge']);
    const regular = [['Romanian Deadlift', 8], ['Leg Curl', 8]];
    for (const seed of SEEDS) {
      const got = buildSession('legs', {
        equipment: { available: ALL }, weakGroups: [], profileTier: 'T2', prNames: regular.map(([n]) => n), seed,
        danielTierSelect: true, liftPick: pick(regular), excludedMovements,
      }).exercises.map((e) => e.name);
      expect(got.length).toBeGreaterThan(3);
      expect(got.filter((n) => /Deadlift|Good Morning/.test(n))).toEqual([]);
    }
  });
});

describe('Egyptian Lateral Raise (MANUAL)', () => {
  const EGY = 'Egyptian Lateral Raise';
  it('comes back once he has logged it and leads when regular; never for anyone else', () => {
    expect(pool('umeri')).not.toContain(EGY);
    expect(pool('umeri', { logged: [EGY] })).toContain(EGY);
    const laterals = pool('umeri', { regular: [[EGY, 4]] }).filter((n) => movementKey(n, getExerciseMetadata(n)) === 'umeri::lateral-raise');
    expect(laterals[0]).toBe(EGY);
  });
});
