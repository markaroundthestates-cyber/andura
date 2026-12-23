// dp_first_set_fit_v1 — an easy first set of a lift he never logged only added a rep.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../../dp.js';
import { upsertGym, setActiveGym } from '../gymProfile.js';
import { recordZeroTry } from '../zeroTry.js';
import { getNextWeightGym } from '../../../config/weights.js';

const ROW = 'Lat Pulldown';
const CURL = 'Hammer Curl';
const BENCH = 'Flat Barbell Bench';
const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));
/** One set: kg, asked reps, done reps, effort. */
const set = (ex, kg, plan, did, rpe, ctx = {}, rpes = []) => DP.checkInSessionAdjust(ex, [...rpes, rpe], [...rpes.map(() => plan), did], {
  recKg: kg, recReps: plan, loggedKg: kg, setIdx: rpes.length + 1, planReps: plan, ...ctx,
});
const EASY = 6.5, OK = 7.5, HARD = 10;

beforeEach(() => {
  localStorage.clear();
  upsertGym({ id: 'g', name: 'g', stacks: { bailib_stack: [20, 25, 30, 32.5, 35, 37.5, 40, 45, 50, 60, 80], dumbbell: [4, 6, 8, 10, 12, 14, 16, 20] } });
  setActiveGym('g');
});

describe('first set of a new lift', () => {
  it('easy with reps to spare: up as far as they cover, two pins at most, back to the asked reps', () => {
    expect(set(ROW, 35, 10, 15, EASY)).toMatchObject({ adjust: true, dir: 'up', newKg: 40, newReps: 10 }); // 8 spare = 42 kg
    expect(set(ROW, 35, 10, 25, EASY).newKg).toBe(40);
    expect(set(ROW, 35, 10, 14, OK)).toMatchObject({ dir: 'up', newKg: 37.5 }); // 4 spare = 38.5 kg
  });

  it('the next pin is not covered: more reps, same load', () => {
    const r = set(CURL, 8, 10, 10, EASY); // 10 kg is +25%
    expect(r).toMatchObject({ adjust: true, dir: 'up', newReps: 12, holdKg: 8 });
    expect(r.newKg).toBeUndefined();
  });

  it('clearly short: down, whatever he answered but easy; a rep or two short: today\'s rules', () => {
    expect(set(ROW, 50, 10, 6, OK)).toMatchObject({ adjust: true, dir: 'down', newKg: 45, newReps: 10 });
    expect(set(ROW, 50, 10, 9, OK).newKg).toBeUndefined();
    expect(set(ROW, 50, 10, 6, EASY).newKg).toBeUndefined(); // stopped early, not too heavy
  });

  it('a bench: one step, and only when he said easy', () => {
    const up = set(BENCH, 60, 8, 14, EASY);
    expect(up.newKg).toBe(getNextWeightGym(60, BENCH));
    expect(set(BENCH, 60, 8, 14, OK).newKg ?? 0).toBeLessThanOrEqual(60);
    expect(set(BENCH, 60, 8, 8, EASY)).toMatchObject({ newKg: getNextWeightGym(60, BENCH) }); // 3 spare = 64.5
  });

  it('never up after a hard set today, on a typo, or past a load he could not move', () => {
    expect(set(ROW, 35, 10, 15, EASY, {}, [HARD]).newKg).toBeUndefined();
    expect(set(ROW, 35, 10, 15, HARD).dir).not.toBe('up');
    expect(set(ROW, 35, 10, 100, EASY).newKg).toBeUndefined();
    recordZeroTry(ROW, 37.5, Date.now());
    expect(set(ROW, 35, 10, 15, EASY).newKg).toBeUndefined();
  });

  it('told to go on while it is easy: many reps raise the load (dp_first_set_go_on_v1)', () => {
    const PRESS = 'Flat Chest Press Machine';
    const run = (did, plan = 8, rpes = []) => set(PRESS, 20, plan, did, EASY, {}, rpes).newKg;
    const off = (fn) => { flags({ dp_first_set_go_on_v1: false }); const r = fn(); flags({}); return r; };
    expect(off(() => run(36))).toBeUndefined();
    expect(run(36)).toBe(30); // two pins at most
    expect(run(60)).toBe(30);
    expect(run(24)).toBe(25);
    expect(off(() => run(16, 5))).toBeUndefined();
    expect(run(16, 5)).toBe(25); // 14 spare = 27 kg
    expect(run(88)).toBeUndefined(); // 8 typed twice
    expect(run(36, 8, [EASY])).toBeUndefined(); // the line is shown before the first set only
    expect(run(36, 8, [HARD])).toBeUndefined();
  });

  it('no such line on a bench: three times the reps is still a typo', () => {
    expect(set(BENCH, 60, 8, 25, EASY).newKg).toBeUndefined();
    expect(set('Leg Press', 80, 10, 36, EASY).newKg).toBeUndefined();
  });

  it('not on a deload or adjusted day: no planned reps, today\'s rules', () => {
    expect(set(ROW, 35, 10, 15, EASY, { planReps: undefined }).newKg).toBeUndefined();
  });

  it('a load he typed himself is his', () => {
    const typed = { recKg: 35, loggedKg: 45, wasManualOverride: true };
    const now = set(ROW, 45, 10, 14, EASY, typed);
    flags({ dp_first_set_fit_v1: false });
    expect(now).toEqual(set(ROW, 45, 10, 14, EASY, typed));
  });

  it('top of the stack: reps, never a pin that is not there', () => {
    const r = set(ROW, 80, 10, 16, EASY);
    expect(r.newKg).toBeUndefined();
  });

  it('a lift with history, a timed, an assisted and a bodyweight one answer as before', () => {
    const cases = [
      () => { localStorage.setItem('logs', JSON.stringify([{ ex: ROW, w: 35, reps: 10, rpe: 7.5, set: 1, ts: Date.now() - 3 * 86_400_000, session: 1 }])); return set(ROW, 35, 10, 14, OK); },
      () => set('Chin-Up Assisted Machine', 30, 8, 12, EASY),
      () => set('Push-up', 5, 10, 15, EASY),
      () => set("Farmer's Walk DB", 20, 10, 15, EASY),
    ];
    for (const run of cases) {
      localStorage.removeItem('logs'); flags({});
      const on = run();
      localStorage.removeItem('logs'); flags({ dp_first_set_fit_v1: false });
      expect(on).toEqual(run());
    }
  });

  it('the strength phase does not add a pin the reps do not cover', () => {
    localStorage.setItem('phase-override', JSON.stringify('STRENGTH'));
    const run = () => set(CURL, 8, 6, 6, EASY).newKg; // 10 kg is +25%
    expect(run()).toBeUndefined();
    flags({ dp_first_set_fit_v1: false });
    expect(run()).toBe(10);
  });
});
