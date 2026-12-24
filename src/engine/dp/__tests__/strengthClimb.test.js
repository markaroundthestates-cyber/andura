// dp_strength_climb_v1 (beginner month 2026-12-23) - strength goal: easy sets go up again.
// Loads and reps from the simulated beginners (T-Bar 25 kg twelve sessions in a row, Chest Press
// 40 down to 30, every set easy) and an intermediate (T-Bar 45 down to 25).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DP } from '../../dp.js';
import { DB } from '../../../db.js';
import { failRisk } from '../failRisk.js';
import { __resetClockForTest, __setClockForTest } from '../../clock.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 23, 18, 0).getTime();
const FORTA = { repRangeModifier: [5, 8], intensityCorridor: { floor: 0.78, ceiling: 0.9 }, sex: 'm' };
const TRIPLES = { ...FORTA, repRangeModifier: [3, 8] };
/** Sessions oldest first, `days` apart, the last one that long ago: [kg, reps, rpe] per set. */
const every = (days, ex, ...sessions) => DB.set('logs', sessions.flatMap((sets, i) => {
  const at = NOW - (sessions.length - i) * days * DAY;
  return sets.map(([w, reps, rpe], k) => ({ ex, w, kg: w, rk: w, reps: String(reps), rpe, set: k + 1, sets: 1, ts: at + k * 180_000, session: at - 600_000 }));
}).reverse());
const history = (ex, ...sessions) => every(2, ex, ...sessions);
const rec = (ex, opts = FORTA) => DP.getSmartRecommendation(ex, 85, null, NOW, 'normala', [], opts);
const three = (kg, reps, rpe) => [[kg, reps, rpe], [kg, reps, rpe], [kg, reps, rpe]];
const TBAR = 'T-Bar Row Machine';
const RDL = 'Romanian Deadlift';
const BENCH = 'Flat Barbell Bench';

beforeEach(() => {
  localStorage.clear();
  __setClockForTest(NOW);
  DB.set('phase-override', 'BULK');
  localStorage.setItem('wv2-onboarding-store', JSON.stringify({ state: { data: { weight: 80 } } }));
});
afterEach(() => __resetClockForTest());

describe('dp_session_back_load_v1: reps that stay, a load that follows', () => {
  const PRESS = 'Machine Shoulder Press';
  const FIVES = { ...FORTA, repRangeModifier: [5, 6], loadFollowsReps: true };
  it('after a tired day the usual load is back; a lighter one he chose himself stays', () => {
    history(PRESS, three(30, 5, 7.5), three(30, 5, 7.5), three(25, 5, 7.5));
    expect(rec(PRESS, FIVES).kg).toBe(30);
    DB.set('logs', DB.get('logs').map((l) => (l.w === 25 ? { ...l, rk: 30 } : l)));
    expect(rec(PRESS, FIVES).kg).toBe(25);
  });
  it('a hard last day is no tired day', () => {
    history(PRESS, three(30, 5, 7.5), three(30, 5, 7.5), three(25, 5, 8.5));
    expect(rec(PRESS, FIVES).kg).toBeLessThanOrEqual(25);
  });
  it('one lighter clean day after a failed or a hard one does not bring back the load that beat him', () => {
    for (const beaten of [[[30, 4, 8.5], [30, 3, 8.5], [30, 2, 8.5]], three(30, 5, 8.5)]) {
      history(PRESS, three(30, 5, 7.5), three(30, 5, 7.5), beaten, three(25, 5, 7.5));
      expect(rec(PRESS, FIVES).kg).toBe(25);
    }
  });
  it('a press done about every two weeks: after a tired day the usual load is back too', () => {
    every(15, PRESS, three(30, 5, 7.5), three(30, 5, 7.5), three(25, 5, 7.5));
    expect(rec(PRESS, FIVES).kg).toBe(30);
  });
  it.each([[28], [20.9]])('back after %s days away, the second session does not jump to the load of before the break', (gap) => {
    // The other hinge he did on the first day back switches the return ramp off for this one.
    const DEADLIFT = 'Conventional Deadlift';
    const last = 7 + gap;
    const days = [[last + 14, DEADLIFT, 145], [last + 7, DEADLIFT, 145], [last, DEADLIFT, 145], [last, RDL, 100], [7, DEADLIFT, 100], [7, RDL, 70]];
    DB.set('logs', days.flatMap(([ago, ex, w], i) => [2, 1, 0].map((k) => (
      { ex, w, kg: w, rk: w, reps: '5', rpe: 7.5, set: k + 1, sets: 1, ts: NOW - ago * DAY + (i * 5 + k) * 180_000, session: NOW - ago * DAY - 600_000 }
    ))).sort((a, b) => b.ts - a.ts));
    expect(rec(DEADLIFT, FIVES).kg).toBe(110);
  });
  it('on the lowest pin the reps he can do stay; with a pin below, the load comes down for eight', () => {
    const TRICEPS = 'Triceps Press Machine';
    const EIGHTS = { ...FIVES, repRangeModifier: [8, 10] };
    const short = (kg) => [[kg, 6, 8.5], [kg, 5, 8.5], [kg, 5, 8.5]];
    history(TRICEPS, short(10), short(10));
    const lowest = rec(TRICEPS, EIGHTS);
    expect([lowest.kg, lowest.repsTarget]).toEqual([10, 7]);
    history(TRICEPS, short(30), short(30));
    const lower = rec(TRICEPS, EIGHTS);
    expect(lower.kg).toBeLessThan(30);
    expect(lower.repsTarget).toBe(8);
  });
  it('the first threes after fives come with the next pin', () => {
    history('OHP', three(42.5, 5, 7.5), three(42.5, 5, 7.5), three(42.5, 5, 7.5));
    const next = rec('OHP', { ...TRIPLES, lowRepsEarned: true });
    expect([next.kg, next.repsTarget]).toEqual([45, 3]);
  });
});

describe('strength goal, easy sets', () => {
  it('the reps grow at the same load, then the load goes up one pin', () => {
    history(TBAR, three(25, 5, 6.5));
    const first = rec(TBAR);
    expect([first.kg, first.repsTarget]).toEqual([25, 6]);
    history(TBAR, three(25, 5, 6.5), three(25, 7, 6.5), three(25, 8, 6.5));
    const up = rec(TBAR);
    expect(up.kg).toBeGreaterThan(25);
    expect(up.kg).toBeLessThanOrEqual(30);
    expect(up.repsTarget).toBe(5);
  });
  it('easy at 85 kg does not go down, as the cap alone had it', () => {
    history(RDL, three(85, 5, 6.5), three(85, 5, 6.5));
    expect(rec(RDL).kg).toBeGreaterThanOrEqual(85);
    expect(rec(RDL).kg).toBeLessThanOrEqual(90);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_strength_climb_v1: false }));
    expect(rec(RDL).kg).toBeLessThan(85);
  });
  it('the first set on a big step, three reps asked and done, keeps that load', () => {
    history(TBAR, three(25, 8, 6.5), [[30, 3, 6.5], [25, 8, 6.5], [25, 7, 6.5]]);
    const next = rec(TBAR);
    expect([next.kg, next.repsTarget]).toEqual([30, 4]);
  });
  it('rated right, he keeps the load', () => {
    history(TBAR, three(45, 5, 7.5), three(45, 5, 7.5));
    expect(rec(TBAR).kg).toBe(45);
  });
});

describe('where a failed rep traps him', () => {
  it('the button alone does not raise the bench, the reps do', () => {
    expect(failRisk(BENCH)).toBe('trapped');
    history(BENCH, three(60, 5, 6.5), three(60, 5, 6.5));
    const held = rec(BENCH);
    expect([held.kg, held.repsTarget]).toEqual([60, 6]);
    history(BENCH, three(60, 5, 6.5), three(60, 7, 6.5));
    expect(rec(BENCH).kg).toBe(62.5);
  });
  it('triples of a trained lifter climb in small steps too', () => {
    history(BENCH, three(100, 3, 6.5), three(100, 3, 6.5));
    expect(rec(BENCH, TRIPLES).kg).toBe(100);
    history(BENCH, three(100, 3, 6.5), three(100, 5, 6.5));
    const up = rec(BENCH, TRIPLES);
    expect(up.kg).toBeGreaterThan(100);
    expect(up.kg).toBeLessThanOrEqual(105);
  });
});

describe('hard or short', () => {
  it.each([['hard', three(60, 5, 9)], ['short', three(60, 2, 9)]])('%s sets never raise the load', (_, sets) => {
    for (const ex of [TBAR, BENCH]) {
      history(ex, three(60, 5, 7.5), sets);
      expect(rec(ex).kg).toBeLessThanOrEqual(60);
    }
  });
  it('hard with every rep done: one pin down at most', () => {
    history(TBAR, three(45, 5, 7.5), three(45, 6, 9));
    expect(rec(TBAR).kg).toBeGreaterThanOrEqual(40);
  });
});

it('the light week keeps its cap, and other goals are untouched', () => {
  const light = { ...FORTA, intensityCorridor: { floor: 0.68, ceiling: 0.7875 } };
  history(TBAR, three(45, 8, 6.5), three(45, 8, 6.5));
  const both = (opts) => [true, false].map((on) => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_strength_climb_v1: on }));
    return rec(TBAR, opts);
  });
  const [lightOn, lightOff] = both(light);
  expect(lightOn).toEqual(lightOff);
  const [masaOn, masaOff] = both({ repRangeModifier: [8, 12], intensityCorridor: { floor: 0.7, ceiling: 0.85 }, sex: 'm' });
  expect(masaOn).toEqual(masaOff);
});
