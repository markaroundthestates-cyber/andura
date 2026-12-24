// Smith Inverted Row and Glute-Ham Raise counted as machines until the body became their load: an older
// row of 20 kg read as less than the body and the plate restarted at 0 (2026-12-24).
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { effectiveLoadKg } from '../../../engine/bodyweightLoad.js';

const DAY = 86400000;
/** Two sessions of 3 x 7 with `kg` on the lift, 80 kg of body. */
function log(ex: string, kg: number, asMachine = false) {
  const w = asMachine ? kg : effectiveLoadKg(ex, kg, 80);
  localStorage.setItem('logs', JSON.stringify([3, 6].flatMap((d) => [2, 1, 0].map((k) => ({
    ex, w, kg: w, reps: '7', rpe: 7.5, set: k + 1, ts: Date.now() - d * DAY + k * 180000, session: Date.now() - d * DAY, ...(asMachine ? { rk: kg } : {}),
  })))));
}
const today = (ex: string) => {
  const { targetKg, targetReps } = buildSwappedExercise(ex, 0, 'x', 3);
  return { kg: targetKg, reps: targetReps };
};

beforeEach(() => {
  localStorage.clear();
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 80, height: 178, trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: Date.now() - 90 * DAY,
  });
});

describe('logged as a machine before', () => {
  it.each([['Smith Inverted Row', 20], ['Smith Inverted Row', 45], ['Glute-Ham Raise', 20]])('%s goes on from %d kg', (ex, kg) => {
    log(ex, kg, true);
    expect(today(ex)).toMatchObject({ kg, reps: 8 });
  });

  it('a set with the body in it is read as it is', () => {
    log('Smith Inverted Row', 20);
    expect(today('Smith Inverted Row')).toMatchObject({ kg: 20, reps: 8 });
  });
});
