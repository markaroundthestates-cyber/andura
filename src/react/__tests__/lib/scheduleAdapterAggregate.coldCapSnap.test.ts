// Codex audit 12-15 (weight #10): the cold-start seed was clamped to the exercise MAX_KG
// and THEN snapped to the nearest rung, which can sit above the cap (cable 40 -> 41).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate.compose';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';
import { resolveMaxKg } from '../../../engine/dp/loadModel.js';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { isEnabled } from '../../../util/featureFlags.js';
import { DP } from '../../../engine/dp.js';

const OFFENDERS = ['Cable Pull-Through', 'Cable Single-Arm Overhead Triceps Extension', 'Cable Glute Kickback'];

function capOf(name: string): number {
  return resolveMaxKg({
    curated: (DP.MAX_KG as Record<string, number>)[name],
    meta: getExerciseMetadata(name),
    flagOn: isEnabled('dp_load_model_v1'),
  }) as number;
}

describe('cold-start load stays under the cap after the rung snap', () => {
  beforeEach(() => {
    localStorage.clear();
    useOnboardingStore.setState({
      data: { age: 35, sex: 'm', goal: 'masa', frequency: '4', experience: 'avansat', weight: 86, height: 180 },
      completed: true,
      completedAt: Date.now(),
    });
    useProgresStore.setState({ weightLog: [{ date: '2026-12-10', kg: 86, ts: 1 }] });
  });
  afterEach(() => {
    localStorage.clear();
    useProgresStore.setState({ weightLog: [] });
  });

  it('no first prescription lands above the exercise cap', () => {
    for (const name of OFFENDERS) {
      const cap = capOf(name);
      expect(cap).toBeGreaterThan(0);
      expect(buildSwappedExercise(name, 0, 'test').targetKg).toBeLessThanOrEqual(cap);
    }
  });

  it('flag OFF: the snap pushes at least one lift over its cap', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_cold_cap_after_snap_v1: false }));
    const over = OFFENDERS.filter((name) => buildSwappedExercise(name, 0, 'test').targetKg > capOf(name));
    expect(over.length).toBeGreaterThan(0);
  });
});
