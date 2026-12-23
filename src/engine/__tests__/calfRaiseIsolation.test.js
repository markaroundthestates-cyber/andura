// dp_calf_raise_isolation_v1 (plan check 2026-12-23): Hack Squat Calf Raise and three siblings are
// tier 1 in the library, so they sorted ahead of the squat and got triples on a strength goal.
import { afterEach, describe, expect, it } from 'vitest';
import { getExerciseMetadata, EXERCISE_METADATA } from '../exerciseLibrary.js';
import { DP } from '../dp.js';

const flag = (on, more = {}) => localStorage.setItem('_devFlags', JSON.stringify({ dp_calf_raise_isolation_v1: on, ...more }));
afterEach(() => localStorage.clear());

describe('calf raises are isolations', () => {
  it('no calf lift reads as a compound; everything else about the entry stays', () => {
    const calves = Object.keys(EXERCISE_METADATA).filter((n) => EXERCISE_METADATA[n].muscle_target_primary === 'gambe');
    expect(calves.filter((n) => getExerciseMetadata(n).tier === 1)).toEqual([]);
    expect(getExerciseMetadata('Hack Squat Calf Raise')).toEqual({
      ...EXERCISE_METADATA['Hack Squat Calf Raise'], tier: 2, force_demand: 'medium',
    });
  });

  it('a strength goal asks for no triples on a logged calf raise', () => {
    const alone = { dp_reps_follow_recent_v1: false }; // his own last reps would hide the goal band
    flag(true, alone);
    const ts = Date.now() - 3 * 86400000;
    localStorage.setItem('logs', JSON.stringify([0, 1, 2].map((k) => ({ ex: 'Donkey Calf Raise', w: 80, reps: 12, rpe: 7.5, ts: ts + k * 180000, set: k + 1 }))));
    const reps = () => DP.getSmartRecommendation('Donkey Calf Raise', 75, null, undefined, null, [], { repRangeModifier: [3, 8] }).repsTarget;
    expect(reps()).toBeGreaterThanOrEqual(DP.getPhaseAwareRepRange('Donkey Calf Raise', false)[0]);
    flag(false, alone);
    expect(reps()).toBeLessThan(6);
  });

  it('OFF: the library tag', () => {
    flag(false);
    expect(getExerciseMetadata('Hack Squat Calf Raise').tier).toBe(1);
  });
});
