// A plate on a body lift (2026-12-24): 20 easy sit-ups every session and never a plate to hold; a
// pull-up at 10 clean reps stood at its own body weight.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';
import { effectiveLoadKg } from '../../../engine/bodyweightLoad.js';

const DAY = 86400000;
type Session = { kg?: number | number[]; reps: number[]; rpe?: number; bw?: number };

function person(data: Record<string, unknown> = {}) {
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 80, height: 178, trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null, ...data } as never,
    completed: true, completedAt: Date.now() - 90 * DAY,
  });
}
/** Sessions oldest first, three days apart, the last one three days ago. */
function log(ex: string, sessions: Session[]) {
  const rows = sessions.flatMap(({ kg = 0, reps, rpe = 7.5, bw = 80 }, i) => {
    const session = Date.now() - (sessions.length - i) * 3 * DAY;
    return reps.map((r, k) => {
      const added = Array.isArray(kg) ? kg[k]! : kg;
      const w = effectiveLoadKg(ex, added, bw);
      return { ex, w, kg: w, reps: String(r), rpe, set: k + 1, ts: session + k * 180000, session };
    });
  });
  localStorage.setItem('logs', JSON.stringify(rows.reverse()));
}
const today = (ex: string) => {
  const { targetKg, targetReps, recReason } = buildSwappedExercise(ex, 0, 'x', 3);
  return { kg: targetKg, reps: targetReps, status: recReason?.status };
};
const top = (n: number, hi: number, rpe = 7.5): Session[] => Array.from({ length: n }, () => ({ reps: [hi, hi, hi], rpe }));

beforeEach(() => {
  localStorage.clear();
  useProgresStore.setState({ weightLog: [] });
  person();
});

describe('the first plate', () => {
  it.each([['Decline Sit-up', 12, 20], ['45° Hyperextension', 12, 15], ['Pull-up', 6, 10], ['Dip', 6, 10], ['Smith Inverted Row', 6, 10], ['Glute-Ham Raise', 6, 10]])(
    '%s: two sessions at the top bring 2.5 kg, one does not', (ex, lo, hi) => {
      log(ex, top(1, hi, 6.5));
      expect(today(ex)).toMatchObject({ kg: 0, reps: hi });
      log(ex, top(2, hi));
      expect(today(ex)).toMatchObject({ kg: 2.5, reps: lo, status: 'INCREASE' });
    });

  it('not after hard sets, nor while one set is still under the top', () => {
    log('Decline Sit-up', top(2, 20, 8.5));
    expect(today('Decline Sit-up').kg).toBe(0);
    log('Decline Sit-up', [{ reps: [20, 20, 20] }, { reps: [20, 20, 17] }]);
    expect(today('Decline Sit-up').kg).toBe(0);
  });

  it.each([['a beginner', { experience: 'incepator' }], ['at 65', { age: 65 }]])('%s waits for the third session', (_who, data) => {
    person(data);
    log('Decline Sit-up', top(2, 20));
    expect(today('Decline Sit-up').kg).toBe(0);
    log('Decline Sit-up', top(3, 20));
    expect(today('Decline Sit-up')).toMatchObject({ kg: 2.5, reps: 12 });
  });

  it('only with something to hold: no weights at home stay at 0, dumbbells start at 5', () => {
    log('Hyperextension Bodyweight', top(2, 20));
    person({ equipmentProfile: ['bodyweight'] });
    expect(today('Hyperextension Bodyweight').kg).toBe(0);
    person({ equipmentProfile: ['dumbbell', 'bodyweight'] });
    expect(today('Hyperextension Bodyweight').kg).toBe(5);
  });

  it('a gym whose plates go up by 10 kg has nothing under 5', () => {
    localStorage.setItem('dp-gyms', JSON.stringify({ activeId: 'g', gyms: { g: { id: 'g', name: 'G', stacks: { machine_plates: [10, 20, 30, 40] } } } }));
    log('Decline Sit-up', top(2, 20));
    expect(today('Decline Sit-up').kg).toBe(5);
  });

  it('never with pain there', () => {
    log('Decline Sit-up', top(2, 20));
    localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region: 'lombar', intensity: 1, ts: Date.now() - DAY }]));
    expect(today('Decline Sit-up').kg).toBe(0);
    log('Pull-up', top(2, 10));
    localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region: 'cot-stang', intensity: 1, ts: Date.now() - DAY }]));
    expect(today('Pull-up').kg).toBe(0);
  });

  it('a leg raise and a push-up are left alone', () => {
    log('Hanging Leg Raise', top(3, 20));
    expect(today('Hanging Leg Raise').kg).toBe(0);
  });

  it('two kilos lost are not two kilos on the belt', () => {
    useProgresStore.setState({ weightLog: [new Date(Date.now() - 40 * DAY), new Date()].map((d, i) => ({ date: d.toISOString().slice(0, 10), kg: i ? 78 : 80, ts: d.getTime() })) as never });
    log('Pull-up', [{ reps: [8, 8, 8] }]);
    expect(today('Pull-up')).toMatchObject({ kg: 0, reps: 9 });
  });
});

describe('after the first plate', () => {
  it('goes on from it', () => {
    log('Decline Sit-up', [...top(2, 20), { kg: 2.5, reps: [13, 13, 13] }]);
    expect(today('Decline Sit-up')).toMatchObject({ kg: 2.5, reps: 14 });
    log('Decline Sit-up', [...top(2, 20), { kg: 2.5, reps: [20, 20, 20] }]);
    expect(today('Decline Sit-up')).toMatchObject({ kg: 5, reps: 12 });
  });

  it.each([['Pull-up', 5, 7.5], ['Dip', 10, 12.5], ['Glute-Ham Raise', 5, 7.5]])('%s at the top with %d kg gets the next plate', (ex, kg, next) => {
    log(ex, [{ kg, reps: [10, 10, 10] }]);
    expect(today(ex)).toMatchObject({ kg: next, reps: 6 });
  });

  it('a step smaller than a plate keeps the plate and adds a rep', () => {
    log('Glute-Ham Raise', [{ kg: 10, reps: [7, 7, 7] }, { kg: 10, reps: [8, 8, 8] }]);
    expect(today('Glute-Ham Raise')).toMatchObject({ kg: 10, reps: 9 });
  });

  it.each([['Decline Sit-up', 12, 20], ['Pull-up', 6, 10]])('%s too heavy: back to the body, and the next try takes four sessions', (ex, lo, hi) => {
    const failed: Session = { kg: 2.5, reps: [lo - 2, lo - 2, lo - 3], rpe: 8.5 };
    log(ex, [...top(2, hi), failed]);
    expect(today(ex)).toMatchObject({ kg: 0, reps: hi });
    // Taken off after the first hard set, as the workout screen asks.
    log(ex, [...top(2, hi), { kg: [2.5, 0, 0], reps: [lo - 2, lo, lo], rpe: 8.5 }]);
    expect(today(ex)).toMatchObject({ kg: 0, reps: hi });
    log(ex, [...top(2, hi), failed, ...top(3, hi)]);
    expect(today(ex).kg).toBe(0);
    log(ex, [...top(2, hi), failed, ...top(4, hi)]);
    expect(today(ex)).toMatchObject({ kg: 2.5, reps: lo });
  });
});
