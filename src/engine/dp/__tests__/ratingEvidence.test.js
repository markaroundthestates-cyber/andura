// dp_rating_evidence_v1 (audit R5-141/142/145/146/150): a set done exactly as asked was
// learned as a misjudged rating, by both learners, added up and re-counted every session.
import { describe, it, expect, beforeEach } from 'vitest';
import { distillRatingOffset, distillAndPersistBehaviorTuning, behaviorRirOffset, BEHAVIOR_TUNING_KEY } from '../behaviorDistill.js';
import { temperamentBias, saveTemperament, TEMPERAMENT_KEY, GLOBAL_KEY } from '../temperament.js';
import { DP } from '../../dp.js';
import { DB } from '../../../db.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 17);
const LIFT = 'Lat Pulldown';
const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_rating_evidence_v1: on }));
const six = (p) => Array.from({ length: 6 }, () => p);
beforeEach(() => localStorage.clear());

/** `n` sets of 55 kg x 10 as shown, rated `rpe`. */
const rows = (n, over = {}) => Array.from({ length: n }, (_, i) => ({
  ex: LIFT, w: 55, rk: 55, reps: '10', rpe: 6.5, ts: T0 + Math.floor(i / 3) * 3 * DAY + (i % 3) * 180_000, session: T0 + Math.floor(i / 3) * 3 * DAY, ...over,
})).reverse();
const learnFrom = (list) => { DB.set('logs', list); DP.learnTemperament(false); };
const pair = (over = {}) => ({ rating: 'usor', prescribedKg: 55, enteredKg: 55, reps: 10, repTarget: 10, ...over });
const events = (n) => Array.from({ length: n }, (_, i) => ({
  id: `l${i}`, t: T0 + i, kind: 'log', session: T0, exEngine: LIFT,
  payload: { rating: 'greu', prescribedKg: 55, prescribedReps: 10, enteredKg: 59, reps: 12 },
}));

describe('a set done as asked says nothing about the rating', () => {
  it('six easy sets of 55 x 10 as shown: neither learner corrects "usor"', () => {
    expect(distillRatingOffset(six(pair()))).toBeNull();
    learnFrom(rows(12));
    expect(temperamentBias(LIFT)).toBe(0);
    expect(DP._rirFromRpe(6.5, LIFT)).toBe(3);
  });

  it('off (the bug): the same sets are learned as effort he hides', () => {
    flags(false);
    expect(distillRatingOffset(six(pair())).offset).toBe(-1.5);
    learnFrom(rows(12));
    expect(temperamentBias(LIFT)).toBeLessThan(-0.9);
    expect(DP._rirFromRpe(6.5, LIFT)).toBeLessThan(2.1);
  });

  it('one rep more than asked, still easy, agrees with "usor"', () => {
    expect(distillRatingOffset(six(pair({ reps: 11 }))).offset).toBeCloseTo(0);
  });

  it('kg up 25% with half the reps, or half the kg with four reps more: no verdict', () => {
    expect(distillRatingOffset(six(pair({ rating: 'greu', prescribedKg: 40, enteredKg: 50, reps: 5 })))).toBeNull();
    expect(distillRatingOffset(six(pair({ rating: 'greu', enteredKg: 27.5, reps: 14 })))).toBeNull();
  });

  it('five heavy reps above his working load are not a missed target', () => {
    const work = rows(9).map((r) => ({ ...r, rpe: 7.5, ts: r.ts + 20 * DAY, session: r.session + 20 * DAY }));
    learnFrom([...work, ...rows(9, { w: 64, rk: 64, reps: '5', rpe: 6.5 })]);
    expect(temperamentBias(LIFT)).toBe(0);
  });
});

describe('what does say something is still learned', () => {
  it('greu, but more kg and more reps than asked: hidden reserve', () => {
    expect(distillRatingOffset(six(pair({ rating: 'greu', enteredKg: 62.5, reps: 14 }))).offset).toBeGreaterThan(0.3);
    learnFrom(rows(9, { reps: '20', rpe: 8.5 }));
    expect(temperamentBias(LIFT)).toBeGreaterThan(0.3);
  });

  it('usor, but reps short of the range at the load shown: the rating promises too much', () => {
    expect(distillRatingOffset(six(pair({ reps: 6 }))).offset).toBeLessThan(-0.9);
    learnFrom([...rows(6, { reps: '5' }), { ex: LIFT, w: 55, rk: 55, reps: '10', rpe: 7.5, ts: T0 - 5 * DAY, session: T0 - 5 * DAY }]);
    expect(temperamentBias(LIFT)).toBeLessThan(-0.9);
  });
});

describe('one correction, counted once', () => {
  it('both learned +1: the reserve rises by 1, not 2', () => {
    saveTemperament(LIFT, { bias: 1, n: 12 });
    DB.set(BEHAVIOR_TUNING_KEY, { ratingRirOffset: { offset: 1, n: 12 }, v: 2 });
    expect(DP._rirFromRpe(8.5, LIFT)).toBe(1);
    flags(false);
    expect(DP._rirFromRpe(8.5, LIFT)).toBe(2);
  });

  it('a session that adds no pair changes nothing', async () => {
    await distillAndPersistBehaviorTuning(async () => events(6));
    const once = DB.get(BEHAVIOR_TUNING_KEY);
    expect(once.ratingRirOffset.n).toBe(6);
    await distillAndPersistBehaviorTuning(async () => events(6));
    expect(DB.get(BEHAVIOR_TUNING_KEY)).toEqual(once);
  });
});

describe('the correction for all lifts together (audit R5-147)', () => {
  it('is the same whichever lift was logged first', () => {
    // Cable Row: "greu" with many reps left. Lat Pulldown: "usor", short of the range.
    const row = rows(9, { ex: 'Cable Row', reps: '20', rpe: 8.5 }).reverse();
    const pull = [...rows(1, { rpe: 7.5 }), ...rows(9, { reps: '5' })].map((r) => ({ ...r, ts: r.ts + 60_000 })).reverse();
    const learned = (list) => { localStorage.removeItem(TEMPERAMENT_KEY); learnFrom(list); return DB.get(TEMPERAMENT_KEY)[GLOBAL_KEY].bias; };
    expect(learned([...row, ...pull])).toBe(learned([...pull, ...row]));
    flags(false);
    expect(Math.abs(learned([...row, ...pull]) - learned([...pull, ...row]))).toBeGreaterThan(0.3);
  });
});

describe('values learned the old way', () => {
  it('are not read, and the next session drops them', () => {
    DB.set(TEMPERAMENT_KEY, { [LIFT]: { bias: -1.5, n: 40 }, 'Leg Press': { bias: -1.2, n: 30 }, [GLOBAL_KEY]: { bias: -1.4, n: 300 } });
    DB.set(BEHAVIOR_TUNING_KEY, { ratingRirOffset: { offset: -1.5, n: 900 } });
    expect(temperamentBias(LIFT)).toBe(0);
    expect(temperamentBias('Cable Row')).toBe(0);
    expect(behaviorRirOffset()).toBe(0);
    expect(DP._rirFromRpe(6.5, LIFT)).toBe(3);
    learnFrom(rows(9, { reps: '20', rpe: 8.5 }));
    expect(Object.keys(DB.get(TEMPERAMENT_KEY)).sort()).toEqual([LIFT, GLOBAL_KEY].sort());
  });
});
