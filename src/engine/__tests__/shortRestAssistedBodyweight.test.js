// Short rest (dp_short_rest_v1) on the two kinds of lift that skip the usual progression:
// assisted ones (the kg is help) and the ones logged at 0 kg.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { bodyweightNextSession } from '../dp/bodyweightNextSet.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 18, 0).getTime();
/** [reps, rpe, rushed] per set, newest-first rows. */
const session = (ex, d, w, sets) => sets.map(([reps, rpe, sr], k) => ({
  ex, w, kg: w, reps: String(reps), rpe, set: k + 1, sets: 1, ts: NOW - d * DAY + k * 120_000, session: NOW - d * DAY - 600_000, ...(sr ? { sr: true } : {}),
})).reverse();
const PULL = 'Assisted Pullup Machine';
const rec = (sets) => {
  DB.set('logs', [...session(PULL, 2, 40, sets), ...session(PULL, 6, 40, [[14, 7.5], [14, 7.5], [13, 7.5]])]);
  return DP.getSmartRecommendation(PULL, 85, null, NOW, 'normala', [], { sex: 'm' });
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('wv2-onboarding-store', JSON.stringify({ state: { data: { weight: 80 } } }));
});

describe('assisted pull-up', () => {
  it('one good set, then two rushed hard ones: the help stays, it is not cut', () => {
    expect(rec([[15, 7.5], [8, 9, true], [7, 9, true]]).kg).toBe(40);
  });
  it('the same sets with the full rest ask for more help', () => {
    expect(rec([[15, 7.5], [8, 9], [7, 9]]).kg).toBeGreaterThan(40);
  });
  it('rushed but just as good: less help, as before', () => {
    expect(rec([[15, 7.5], [15, 7.5, true], [15, 7.5, true]]).kg).toBeLessThan(40);
  });
});

describe('a lift logged at 0 kg', () => {
  const next = (sets) => bodyweightNextSession(session('Hanging Leg Raise', 2, 0, sets), 15)?.reps;
  it('the rushed sets do not pull the target down', () => {
    expect(next([[15, 7.5], [9, 9, true], [8, 9, true]])).toBe(15);
  });
  it('nor does the one rested set push it up', () => {
    expect(next([[11, 7.5], [8, 9, true], [7, 9, true]])).toBe(11);
  });
  it('rested, the middle set decides', () => {
    expect(next([[15, 7.5], [9, 9], [8, 9]])).toBe(9);
  });
});
