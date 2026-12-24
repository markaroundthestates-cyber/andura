// A plate on a body lift (2026-12-24): 20 easy sit-ups every session and never a plate to hold; a
// pull-up at 10 clean reps stood at its own body weight.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { applyHistoryImport } from '../../lib/historyImportStore';
import { askNext } from '../../lib/nextAfterSet';
import { exercisesUnderLoad } from '../../lib/sessionLoad';
import { whyForExercise } from '../../lib/whyReason';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';
import { effectiveLoadKg } from '../../../engine/bodyweightLoad.js';

const DAY = 86400000;
type Session = { kg?: number | number[]; reps: number[]; rpe?: number | number[]; bw?: number };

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
      return { ex, w, kg: w, reps: String(r), rpe: Array.isArray(rpe) ? rpe[k] : rpe, set: k + 1, ts: session + k * 180000, session };
    });
  });
  localStorage.setItem('logs', JSON.stringify(rows.reverse()));
}
const today = (ex: string) => {
  const { targetKg, targetReps, recReason } = buildSwappedExercise(ex, 0, 'x', 3);
  return { kg: targetKg, reps: targetReps, status: recReason?.status };
};
const top = (n: number, hi: number, rpe = 7.5): Session[] => Array.from({ length: n }, () => ({ reps: [hi, hi, hi], rpe }));
const pain = (region: string, cleared = false) => localStorage.setItem('pain-cdl', JSON.stringify([
  ...(cleared ? [{ type: 'pain-cleared', region, ts: Date.now() - DAY / 2 }] : []), { type: 'pain', region, intensity: 1, ts: Date.now() - DAY },
]));
const gym = (stacks: Record<string, number[]>) => localStorage.setItem('dp-gyms', JSON.stringify({ activeId: 'g', gyms: { g: { id: 'g', name: 'G', stacks } } }));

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
    gym({ machine_plates: [10, 20, 30, 40] });
    log('Decline Sit-up', top(2, 20));
    expect(today('Decline Sit-up').kg).toBe(5);
  });

  it.each([['Pull-up', 10, { age: 34 }, [12, 16, 20]], ['Stability Ball Crunch', 20, { age: 65, sex: 'f', weight: 62, experience: 'incepator' }, [20]]])(
    '%s with only heavy dumbbells at home stays on the body', (ex, hi, data, dumbbell) => {
      person({ ...data, equipmentProfile: ['dumbbell', 'bodyweight'] });
      log(ex, top(4, hi));
      gym({ dumbbell });
      expect(today(ex)).toMatchObject({ kg: 0, reps: hi });
      gym({ dumbbell: [4, ...dumbbell] });
      expect(today(ex).kg).toBe(4);
    });

  it.each([['Decline Sit-up', 20, 'lombar'], ['Decline Sit-up', 20, 'gat'], ['Pull-up', 10, 'cot-stang'], ['Pull-up', 10, 'umar-stang'], ['Chin-up', 10, 'umar-drept'],
    ['Dip', 10, 'incheietura-stanga'], ['Hyperextension Bodyweight', 20, 'sold'], ['Glute-Ham Raise', 10, 'sold']])('%s, sets of %d: never with pain (%s)', (ex, hi, region) => {
    log(ex, top(2, hi));
    pain(region);
    expect(today(ex)).toMatchObject({ kg: 0, reps: hi });
    pain(region, true);
    expect(today(ex).kg).toBe(2.5);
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

describe('a weigh-in the app did not have yet when he did the set', () => {
  const HOUR = 3600000;
  const workout = () => Date.now() - 3 * DAY;
  const dayOf = (ts: number) => { const d = new Date(ts); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
  const midnight = (ts: number) => new Date(ts).setHours(0, 0, 0, 0);
  const weighIn = (kg: number, day: number, ts = day, more = {}) => ({ date: dayOf(day), kg, ts, ...more });
  const old = () => weighIn(84, Date.now() - 24 * DAY);
  const weighed = (...rows: unknown[]) => useProgresStore.setState({ weightLog: rows as never });

  it.each([
    ['typed that evening', () => [old(), weighIn(81, workout(), workout() + 9 * HOUR)]],
    ['of that day, brought by Health Connect the next one', () => [old(), weighIn(81, workout(), midnight(workout()) + 12 * HOUR, { editedAt: midnight(workout()) })]],
    ['of an earlier day, typed today', () => [old(), weighIn(81, workout() - 5 * DAY, Date.now())]],
    ['the first one ever', () => [weighIn(81, Date.now())]],
  ])('%s: the body alone, not a plate', (_when, rows) => {
    person({ weight: 84 });
    log('Pull-up', [{ reps: [10, 10, 10], bw: 84 }]);
    weighed(...rows());
    expect(today('Pull-up')).toMatchObject({ kg: 0, reps: 10 });
  });

  it('one saved before the set still counts', () => {
    log('Pull-up', [{ kg: 5, reps: [8, 8, 8], bw: 81 }]);
    weighed(old(), weighIn(81, workout(), workout() - HOUR));
    expect(today('Pull-up')).toMatchObject({ kg: 5, reps: 9 });
  });

  describe('a day written over later: the set keeps the weight it was logged with', () => {
    afterEach(() => vi.useRealTimers());
    /** Typed in the app at that moment, for that day. */
    const type = (kg: number, at: number) => { vi.setSystemTime(at); useProgresStore.getState().addWeightEntry({ kg, date: dayOf(at) }); };
    const month = [28, 25, 22, 19, 16, 13, 10, 7, 4];
    /** His weigh-ins of the month, then the same days brought by a file, 0.2 kg off. */
    function imported(kgOf: (d: number) => number) {
      const now = Date.now();
      vi.useFakeTimers({ toFake: ['Date'] });
      for (const d of month) type(kgOf(d), now - d * DAY);
      vi.setSystemTime(now);
      applyHistoryImport(month.map((d) => ({ date: dayOf(now - d * DAY), kg: kgOf(d) + 0.2 })), []);
    }

    it('on a cut, weights imported: his 5 kg stays', () => {
      person({ weight: 90 });
      log('Pull-up', Array.from({ length: 3 }, () => ({ kg: 5, reps: [8, 8, 8], bw: 82 })));
      imported(() => 82);
      expect(today('Pull-up')).toMatchObject({ kg: 5, reps: 9 });
    });

    it('gaining weight, weights imported: no plate out of nothing', () => {
      person({ weight: 78 });
      log('Pull-up', [{ reps: [10, 10, 10], bw: 82 }]);
      imported(() => 82);
      expect(today('Pull-up')).toMatchObject({ kg: 0, reps: 10 });
    });

    it('typed again that evening', () => {
      person({ weight: 78 });
      const now = Date.now(), at = workout();
      log('Pull-up', [{ reps: [10, 10, 10], bw: 81 }]);
      vi.useFakeTimers({ toFake: ['Date'] });
      type(78, now - 24 * DAY);
      type(81, at - 60000);
      type(81.2, at + 60000);
      vi.setSystemTime(now);
      expect(today('Pull-up')).toMatchObject({ kg: 0, reps: 10 });
    });

    it('a slip corrected before the workout, then typed again after it', () => {
      person({ weight: 82 });
      const now = Date.now(), at = workout();
      log('Pull-up', [{ reps: [10, 10, 10], bw: 82 }]);
      vi.useFakeTimers({ toFake: ['Date'] });
      type(72, at - 120000);
      type(82, at - 60000);
      type(82.3, at + 60000);
      vi.setSystemTime(now);
      expect(today('Pull-up')).toMatchObject({ kg: 0, reps: 10 });
    });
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

  it.each([['Pull-up', 8], ['Dip', 8], ['Glute-Ham Raise', 8], ['Decline Sit-up', 14]])('%s: one hard day does not take away a plate he used for weeks', (ex, usual) => {
    const month: Session[] = Array.from({ length: 8 }, () => ({ kg: 2.5, reps: [usual, usual, usual - 1] }));
    const hard: Session = { kg: 2.5, reps: [usual, usual - 1, usual - 3], rpe: [7.5, 7.5, 8.5] };
    log(ex, [...month, hard]);
    expect(today(ex)).toMatchObject({ kg: 2.5, reps: usual - 1, status: 'CONSOLIDATE' });
    log(ex, [...month, { ...hard, rpe: 8.5 }, { reps: [usual, usual, usual] }]);
    expect(today(ex).kg).toBe(2.5);
    // Taken off after a hard first set, as the workout screen asks.
    log(ex, [...month, { kg: [2.5, 0, 0], reps: [usual, usual, usual], rpe: [8.5, 7.5, 7.5] }]);
    expect(today(ex)).toMatchObject({ kg: 2.5, reps: usual });
    // Too much twice in a row: the body alone.
    log(ex, [...month, hard, hard]);
    expect(today(ex)).toMatchObject({ kg: 0, status: 'EASE BACK' });
    // Left off twice since, or something hurts: not asked again.
    log(ex, [...month, hard, { reps: [usual, usual, usual] }, { reps: [usual, usual, usual] }]);
    expect(today(ex).kg).toBe(0);
    log(ex, [...month, hard]);
    pain('umar-stang');
    expect(today(ex).kg).toBe(0);
  });

  it('the reason names the last session only when it was the hard one', () => {
    const ex = 'Decline Sit-up';
    const why = () => whyForExercise(buildSwappedExercise(ex, 0, 'x', 3));
    const hard: Session = { kg: 2.5, reps: [14, 13, 11], rpe: 8.5 };
    log(ex, [...Array.from({ length: 8 }, () => ({ kg: 2.5, reps: [14, 14, 13] })), hard]);
    expect(why()).toBe('why.reason.hardSession');
    log(ex, [...Array.from({ length: 8 }, () => ({ kg: 2.5, reps: [14, 14, 13] })), hard, { reps: [14, 14, 14] }]);
    expect(today(ex).kg).toBe(2.5);
    expect(why()).toBe('why.reason.fillReps');
  });

  it('a 12 kg dumbbell that was too much, with nothing lighter: the body alone', () => {
    person({ equipmentProfile: ['dumbbell', 'bodyweight'] });
    gym({ dumbbell: [12, 16, 20] });
    log('Pull-up', [...top(2, 10), { kg: 12, reps: [4, 3, 3], rpe: 8.5 }]);
    expect(today('Pull-up')).toMatchObject({ kg: 0, status: 'EASE BACK' });
  });

  it('nor in a gym whose smallest plate is 5 kg', () => {
    gym({ machine_plates: [10, 20, 30, 40] });
    log('Pull-up', [...Array.from({ length: 8 }, () => ({ kg: 5, reps: [8, 8, 7] })), { kg: 5, reps: [8, 7, 5], rpe: [7.5, 7.5, 8.5] }]);
    expect(today('Pull-up')).toMatchObject({ kg: 5, reps: 7 });
  });

  it('hard at the reps asked: what comes off is a plate he has', () => {
    const after = (reps: number, kg = 5) => {
      const slot = { kg, reps: 15 };
      return askNext({ exercise: buildSwappedExercise('Hyperextension Bodyweight', 0, 'x', 3), setIdx: 0, rated: [{ reps, rating: 'greu' }],
        recKg: kg, recReps: 15, kg, effKg: kg, wasManualOverride: false, userConfirmed: false, slotAt: () => slot, shaped: false, plainDay: true, sessionStart: null } as never).next.kg;
    };
    expect(after(15)).toBe(2.5);
    expect(after(15, 10)).toBe(7.5);
    gym({ machine_plates: [10, 20, 30, 40] });
    expect(after(15)).toBe(0);
    expect(after(12)).toBe(0);
    expect(after(15, 10)).toBe(5);
  });

  it.each([['Pull-up', 6, 10], ['Hyperextension Bodyweight', 15, 20]])('%s: the next plate is one he has', (ex, lo, hi) => {
    const next = (kg: number, reps: number) => { log(ex, [{ kg, reps: [reps, reps, reps], rpe: 6.5 }]); return today(ex); };
    gym({ machine_plates: [10, 20, 30, 40] });
    expect(next(5, hi)).toMatchObject({ kg: 10, reps: lo });
    expect(next(5, hi - 2).kg % 5).toBe(0);
    person({ equipmentProfile: ['dumbbell', 'bodyweight'] });
    gym({ dumbbell: [5, 10, 15] });
    expect(next(5, hi)).toMatchObject({ kg: 10, reps: lo });
    // Nothing between 4 and 12 kg: more reps, not three times the load.
    gym({ dumbbell: [4, 12, 16] });
    expect(next(4, hi)).toMatchObject({ kg: 4, reps: hi });
  });
});

describe('with a plate of his own, while something hurts', () => {
  const easy = (kg: number, reps: number): Session[] => [{ kg, reps: [reps, reps, reps], rpe: 6.5 }];
  it.each([['Pull-up', 5, 10, 10, 'umar-stang'], ['Dip', 2.5, 7, 8, 'incheietura-stanga'], ['Glute-Ham Raise', 2.5, 7, 8, 'sold'],
    ['Decline Sit-up', 2.5, 20, 20, 'gat'], ['Hyperextension Bodyweight', 7.5, 20, 20, 'lombar']])('%s with %d kg x %d: the same plate, %d reps (%s)', (ex, kg, did, reps, region) => {
    log(ex, easy(kg, did));
    expect(today(ex).kg).toBeGreaterThan(kg);
    pain(region);
    expect(today(ex)).toMatchObject({ kg, reps });
    pain(region, true);
    expect(today(ex).kg).toBeGreaterThan(kg);
  });

  it.each([['Pull-up', 10], ['Decline Sit-up', 20]])('%s: left off the last time, it does not come back', (ex, hi) => {
    log(ex, [...easy(5, hi - 2), { reps: [hi - 2, hi - 2, hi - 2] }]);
    expect(today(ex).kg).toBeGreaterThan(0);
    pain('umar-stang');
    expect(today(ex)).toMatchObject({ kg: 0, reps: hi - 1 });
  });

  it('a lower back told at onboarding long ago holds a loaded sit-up, not a pull-up', () => {
    localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region: 'lombar', intensity: 2, ts: Date.now() - 200 * DAY, source: 'onboarding' }]));
    log('Decline Sit-up', easy(2.5, 20));
    expect(today('Decline Sit-up')).toMatchObject({ kg: 2.5, reps: 20 });
    log('Pull-up', easy(5, 10));
    expect(today('Pull-up')).toMatchObject({ kg: 7.5, reps: 6 });
  });
});

describe('an easier day picked after the plan was made', () => {
  const easier = (ex: string) => {
    const [row] = exercisesUnderLoad([buildSwappedExercise(ex, 0, 'x', 3)], 'minus', { energyAdjustment: null, deloadPctDecrement: null });
    return { kg: row!.targetKg, reps: row!.targetReps };
  };
  it.each([['Pull-up', 10], ['Decline Sit-up', 20]])('%s: the first plate waits, at the reps he does without it', (ex, hi) => {
    log(ex, top(2, hi));
    expect(today(ex).kg).toBe(2.5);
    expect(easier(ex)).toEqual({ kg: 0, reps: hi });
  });

  it('no heavier plate either, his own stays', () => {
    log('Glute-Ham Raise', [{ kg: 2.5, reps: [7, 7, 7], rpe: 6.5 }]);
    expect(easier('Glute-Ham Raise')).toEqual({ kg: 2.5, reps: 8 });
    log('Pull-up', [{ kg: 10, reps: [7, 7, 7] }, { kg: 10, reps: [8, 8, 8] }]);
    expect(easier('Pull-up')).toEqual({ kg: today('Pull-up').kg, reps: today('Pull-up').reps });
    // The same plate once more after a hard day is for a full day.
    log('Dip', [{ kg: 2.5, reps: [8, 8, 8] }, { kg: 2.5, reps: [5, 4, 4], rpe: 9 }]);
    expect(today('Dip').kg).toBe(2.5);
    expect(easier('Dip').kg).toBe(0);
  });
});
