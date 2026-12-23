// dp_light_secondary_v1 (founder 2026-12-23) — the two Machine Pullover sets of a pull day read
// the chest partly tired and took three sets off the next day's presses.
import { afterEach, describe, expect, it } from 'vitest';
import { getGroupRecoveryDetail, getRecoveryByGroup, mergeAerobicRecovery } from '../muscleRecovery.js';

const H = 3600000;
const DAY = 24 * H;
const MON = new Date('2026-12-28T08:00:00').getTime();
const TUE = MON + DAY;
const sets = (ex, n, ts) => Array.from({ length: n }, (_, i) => ({ ex, w: 40, reps: 10, ts: ts + i * 3 * 60000 }));
const push = (ts) => [...sets('Flat Chest Press Machine', 3, ts), ...sets('Incline Barbell Bench', 2, ts), ...sets('Pec Deck / Cable Fly', 2, ts)];
const pull = (ts) => [...sets('Lat Pulldown', 3, ts), ...sets('Chest-Supported Row', 2, ts), ...sets('Machine Pullover', 2, ts), ...sets('Reverse Pec Deck', 2, ts), ...sets('Hammer Curl', 3, ts)];
// His split: pull Monday and Thursday, push Tuesday and Friday, six weeks up to last Friday.
const WEEKS = [1, 2, 3, 4, 5, 6].flatMap((w) => [...pull(MON - w * 7 * DAY), ...push(TUE - w * 7 * DAY), ...pull(MON - (w * 7 - 3) * DAY), ...push(MON - (w * 7 - 4) * DAY)]);
const PULL = pull(MON);

const flag = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_light_secondary_v1: on }));
const states = (logs, now = TUE, pain) => getRecoveryByGroup(logs, pain, now, { doseScaling: true });
const both = (logs, now, pain) => { flag(false); const off = states(logs, now, pain); flag(true); return { off, on: states(logs, now, pain) }; };
afterEach(() => localStorage.clear());

describe('light secondary work', () => {
  it('two pullover sets on Monday leave the chest fresh on Tuesday, on by default', () => {
    flag(false);
    expect(states([...WEEKS, ...PULL]).piept).toBe('partial');
    localStorage.clear();
    expect(states([...WEEKS, ...PULL])).toMatchObject({ piept: 'recovered', biceps: 'partial' });
    expect(getGroupRecoveryDetail([...WEEKS, ...PULL], undefined, TUE, { doseScaling: true }).piept.state).toBe('recovered');
  });

  it('a third set that day protects again, from the same lift or another one', () => {
    for (const third of ['Machine Pullover', 'Triceps Press Machine']) {
      expect(both([...WEEKS, ...PULL, ...sets(third, 1, MON)], TUE).on.piept, third).toBe('partial');
    }
    // Two single-joint lifts add up as well.
    const raises = [...sets('Y Raise', 2, MON), ...sets('Cable Pullover', 1, MON)];
    expect(both(raises, TUE).on.spate).toBe('partial');
    expect(both(raises.slice(1), TUE).on.spate).toBe('recovered');
  });

  it('light days do not add up across the week', () => {
    const { off, on } = both([...WEEKS, ...PULL, ...sets('Machine Pullover', 2, MON + DAY)], MON + 2 * DAY);
    expect([off.piept, on.piept]).toEqual(['partial', 'recovered']);
  });

  it('three deadlift sets still protect the lower back, and so does any other compound', () => {
    const { off, on } = both(sets('Conventional Deadlift', 3, MON), TUE);
    expect(off.spate).toBe('partial');
    expect(on).toEqual(off);
    // Tier 2 in the library, as the pullover, yet not single-joint.
    for (const [ex, group] of [['Conventional Deadlift', 'spate'], ['V-Bar Cable Row', 'biceps'], ['Triceps Dip Machine', 'piept'], ['Push-up', 'triceps'], ['Smith Incline Bench', 'umeri'], ['Single-Leg RDL', 'picioare-hamstrings']]) {
      const two = both(sets(ex, 2, MON), MON + 12 * H);
      expect(two.off[group], ex).not.toBe('recovered');
      expect(two.on, ex).toEqual(two.off);
    }
  });

  it('a chest tired by its own presses keeps its state', () => {
    const { off, on } = both([...sets('Flat Chest Press Machine', 3, MON), ...PULL], TUE);
    expect(off.piept).not.toBe('recovered');
    expect(on.piept).toBe(off.piept);
  });

  it('pain and an evening class count on top of it', () => {
    const logs = [...WEEKS, ...PULL];
    for (const [intensity, state] of [[1, 'partial'], [2, 'partial'], [3, 'fatigued']]) {
      expect(both(logs, TUE, [{ type: 'pain', region: 'piept', intensity, ts: MON }]).on.piept).toBe(state);
    }
    const legs = sets('Smith Hip Thrust', 3, MON);
    flag(true);
    expect(mergeAerobicRecovery(states([...logs, ...legs]), [{ type: 'spinning', ts: TUE - 2 * H }], TUE)['picioare-quads']).toBe('partial');
  });
});
