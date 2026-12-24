// Smith Inverted Row and Glute-Ham Raise counted as machines until the body became their load: an older
// row of 20 kg read as less than the body and the plate restarted at 0 (2026-12-24).
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { effectiveLoadKg } from '../../../engine/bodyweightLoad.js';

const DAY = 86400000;
const OCTOBER = Date.UTC(2026, 9, 1);
/** Sessions of 3 sets, oldest first, three days apart, the last one at `last`. */
function logRows(ex: string, sessions: Array<{ w: number; rk?: number; reps?: number }>, last = Date.now() - 3 * DAY) {
  localStorage.setItem('logs', JSON.stringify(sessions.flatMap(({ w, rk, reps = 7 }, i) => {
    const session = last - (sessions.length - 1 - i) * 3 * DAY;
    return [0, 1, 2].map((k) => ({ ex, w, kg: w, reps: String(reps), rpe: 7.5, set: k + 1, ts: session + k * 180000, session, ...(rk ? { rk } : {}) }));
  }).reverse()));
}
const today = (ex: string) => {
  const { targetKg, targetReps } = buildSwappedExercise(ex, 0, 'x', 3);
  return { kg: targetKg, reps: targetReps };
};
function person(data: Record<string, unknown> = {}) {
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 80, height: 178, trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null, ...data } as never,
    completed: true, completedAt: Date.now() - 90 * DAY,
  });
}

beforeEach(() => {
  localStorage.clear();
  person();
});

describe('logged as a machine before', () => {
  // The machine refused 0 kg: with the body alone the offered kg stayed in the field.
  it.each([
    ['a man', 44, {}], ['an advanced man', 55, { experience: 'avansat' }], ['a beginner woman', 17.5, { sex: 'f', weight: 62, experience: 'incepator' }], ['a woman of 67', 10, { sex: 'f', weight: 66, age: 67 }],
  ])('the app\'s own offer is no plate: %s, %d kg', (_who, kg, data) => {
    person(data);
    logRows('Smith Inverted Row', [{ w: kg, rk: kg }, { w: kg, rk: kg }]);
    expect(today('Smith Inverted Row')).toMatchObject({ kg: 0, reps: 8 });
  });

  it('those sets were done with the body: two at the top of the range bring the first plate', () => {
    logRows('Smith Inverted Row', [{ w: 44, rk: 44, reps: 10 }, { w: 44, rk: 44, reps: 10 }]);
    expect(today('Smith Inverted Row')).toMatchObject({ kg: 2.5, reps: 6 });
  });

  it('a plate he set himself goes on, his own weight typed there does not', () => {
    logRows('Smith Inverted Row', [{ w: 20, rk: 44 }, { w: 20, rk: 20 }]);
    expect(today('Smith Inverted Row')).toMatchObject({ kg: 20, reps: 8 });
    logRows('Smith Inverted Row', [{ w: 80, rk: 44 }, { w: 80, rk: 80 }]);
    expect(today('Smith Inverted Row').kg).toBe(0);
  });

  it.each([['Glute-Ham Raise', 100, OCTOBER], ['Glute-Ham Raise', 40, OCTOBER], ['Smith Inverted Row', 90, OCTOBER + 40 * DAY]])('%s at %d kg from before the offer was saved with the set: the body alone', (ex, w, before) => {
    logRows(ex, [{ w }, { w }], before - DAY);
    expect(today(ex).kg).toBe(0);
  });

  it('a set with the body in it is read as it is', () => {
    const w = effectiveLoadKg('Smith Inverted Row', 20, 80);
    logRows('Smith Inverted Row', [{ w }, { w }]);
    expect(today('Smith Inverted Row')).toMatchObject({ kg: 20, reps: 8 });
  });
});
