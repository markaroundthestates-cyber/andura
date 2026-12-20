// Gym test 2026-12-20 — what the founder reported after a session on the APK.
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { upsertGym } from '../dp/gymProfile.js';
import { getNextWeightGym, getPrevWeightGym, roundToEquipmentWeight } from '../../config/weights.js';
import { loggedBodyweightKg } from '../bodyweight.js';
import { DP } from '../dp.js';
import { onUsedVariants } from '../dp/usedVariant.js';
import { getComputedReadinessScore } from '../readiness.js';

const NOW = new Date(2026, 11, 20, 12, 0).getTime();
const DAY = 86_400_000;
const rows = (ex, w, n) => Array.from({ length: n }, (_, i) => ({ ex, w, reps: 9, ts: NOW - (i + 1) * 7 * DAY, date: new Date(NOW - (i + 1) * 7 * DAY).toISOString().slice(0, 10) }));
const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => vi.useRealTimers());

describe('leg extension and leg curl are two machines', () => {
  const EXT = [14, 20, 29, 39, 48, 57, 66, 75, 84, 93, 102, 111, 120, 129]; // his photo
  const CURL = [64, 73, 82, 91, 100, 109, 118, 127];
  it('each walks its own pins', () => {
    upsertGym({ id: 'g', name: 'g', stacks: { leg_extension: EXT, leg_curl: CURL } });
    expect([getPrevWeightGym(93, 'Leg Extension'), getNextWeightGym(93, 'Leg Extension')]).toEqual([84, 102]);
    expect([getPrevWeightGym(91, 'Leg Curl'), getNextWeightGym(91, 'Leg Curl')]).toEqual([82, 100]);
    expect(roundToEquipmentWeight(91, 'Leg Extension')).toBe(93);
  });
  it('a leg stack never makes a cable lift ambiguous', () => {
    const cable = [32, 41, 50, 54, 59, 64, 73, 82, 91];
    localStorage.setItem('logs', JSON.stringify([...rows('Reverse Pec Deck', 64, 2), ...rows('Reverse Pec Deck', 73, 2)]));
    upsertGym({ id: 'g', name: 'g', stacks: { matrix_cable: cable } });
    const before = getNextWeightGym(73, 'Reverse Pec Deck');
    upsertGym({ id: 'g', name: 'g', stacks: { matrix_cable: cable, leg_curl: CURL } });
    expect(getNextWeightGym(73, 'Reverse Pec Deck')).toBe(before);
  });
});

describe('real body weight', () => {
  const weigh = (log) => localStorage.setItem('wv2-progres-store', JSON.stringify({ state: { weightLog: log } }));
  it('newest weigh-in by date, then onboarding, then 0', () => {
    expect(loggedBodyweightKg()).toBe(0);
    localStorage.setItem('wv2-onboarding-store', JSON.stringify({ state: { data: { weight: 61 } } }));
    expect(loggedBodyweightKg()).toBe(61);
    weigh([{ date: '2026-12-18', kg: 78 }, { date: '2026-12-01', kg: 79.4 }]);
    expect(loggedBodyweightKg()).toBe(78);
    expect(DP._currentBodyweightKg()).toBe(78);
    flags({ dp_real_bodyweight_v1: false });
    expect(DP._currentBodyweightKg()).toBe(111.4);
  });
  it('a logout leaves nothing behind', () => {
    weigh([{ date: '2026-12-18', kg: 78 }]);
    expect(loggedBodyweightKg()).toBe(78);
    localStorage.clear();
    expect(loggedBodyweightKg()).toBe(0);
  });
});

describe('a hinge he never does gives way to the one he trains', () => {
  const plan = [{ name: 'Glute-Ham Raise' }];
  const none = () => false;
  it('Glute-Ham Raise -> Romanian Deadlift', () => {
    localStorage.setItem('logs', JSON.stringify(rows('Romanian Deadlift', 80, 4)));
    expect(onUsedVariants(plan, none)[0].name).toBe('Romanian Deadlift');
    flags({ dp_used_compound_v1: false });
    expect(onUsedVariants(plan, none)[0].name).toBe('Glute-Ham Raise');
  });
  it('never when the hinge is refused, missing, done once, or the planned one is his too', () => {
    localStorage.setItem('logs', JSON.stringify(rows('Romanian Deadlift', 80, 4)));
    expect(onUsedVariants(plan, () => true)[0].name).toBe('Glute-Ham Raise');
    localStorage.setItem('wv2-equipment-missing-exercises', JSON.stringify(['Romanian Deadlift']));
    expect(onUsedVariants(plan, none)[0].name).toBe('Glute-Ham Raise');
    localStorage.removeItem('wv2-equipment-missing-exercises');
    localStorage.setItem('logs', JSON.stringify(rows('Romanian Deadlift', 80, 1)));
    expect(onUsedVariants(plan, none)[0].name).toBe('Glute-Ham Raise');
    localStorage.setItem('logs', JSON.stringify([...rows('Romanian Deadlift', 80, 4), ...rows('Glute-Ham Raise', 5, 1)]));
    expect(onUsedVariants(plan, none)[0].name).toBe('Glute-Ham Raise');
  });
});

describe("yesterday's food reaches the readiness score", () => {
  it('reads the nutrition store day, not the dead keys', () => {
    localStorage.setItem('readiness', JSON.stringify({ '2026-12-20': 3 }));
    const score = (kcal) => getComputedReadinessScore(1800, 140, undefined, (d) => (d === '2026-12-19' ? { kcal, protein: null } : undefined));
    expect(score(900)).toBeLessThan(score(1800));
    expect(score(null)).toBe(getComputedReadinessScore(1800, 140));
    flags({ dp_readiness_food_v1: false });
    expect(score(900)).toBe(score(1800));
  });
});
