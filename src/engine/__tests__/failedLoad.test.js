// dp_failed_load_hold_v1 (2026-12-22, probe edge1222) — pins 9 / 16 kg: easy sets at 9 sent her
// back to 16, which she could lift once, session after session.
import { describe, it, expect, beforeEach } from 'vitest';
import { holdBelowFailed } from '../dp/failedLoad.js';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { upsertGym, setActiveGym } from '../dp/gymProfile.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-20T18:00:00Z');
const EX = 'Flat Chest Press Machine';
/** @param {number} d @param {number} w @param {number} reps @param {number} rpe @param {number} [k] */
const row = (d, w, reps, rpe, k = 0) => ({ ex: EX, w, kg: w, reps: String(reps), rpe, set: k + 1, ts: NOW - d * DAY + k * 60000, session: NOW - d * DAY, g: 'home' });
const o = { now: NOW, rMin: 8, rirOf: (/** @type {number} */ r) => (r >= 8.5 ? 0 : r >= 7 ? 1 : 3), prev: (/** @type {number} */ w) => (w > 9 ? 9 : 9) };

describe('holdBelowFailed', () => {
  it('holds the pin below and asks for one rep more', () => {
    const rows = [row(2, 9, 10, 7.5, 1), row(2, 9, 10, 6.5), row(4, 16, 1, 8.5)];
    expect(holdBelowFailed(rows, 16, o)).toEqual({ kg: 9, reps: 11, failedKg: 16 });
  });
  it('lets the pin come back once the light sets earn it', () => {
    expect(holdBelowFailed([row(2, 9, 12, 7.5), row(4, 12, 1, 8.5)], 12, o)).toMatchObject({ kg: 9, reps: 13 });
    expect(holdBelowFailed([row(2, 9, 17, 7.5), row(4, 12, 1, 8.5)], 12, o)).toBeNull();
  });
  it('lets the pin come back after 45 days', () => {
    expect(holdBelowFailed([row(2, 9, 10, 7.5), row(50, 16, 1, 8.5)], 16, o)).toBeNull();
  });
  it('a tired last set at a load he handles is not a failed pin', () => {
    const rows = [row(2, 16, 3, 8.5, 3), row(2, 16, 9, 7.5), row(1, 9, 10, 7.5)];
    expect(holdBelowFailed(rows, 16, o)).toBeNull();
  });
  it('a hard triple is a good set when triples are the plan', () => {
    expect(holdBelowFailed([row(2, 16, 3, 8.5)], 16, { ...o, rMin: 3 })).toBeNull();
  });
});

describe('dp_failed_load_hold_v1 in the recommendation', () => {
  const rec = () => DP.getSmartRecommendation(EX, 85, null, NOW, 'normala', [], { sex: 'f' });
  beforeEach(() => {
    localStorage.clear();
    upsertGym({ id: 'home', name: 'home', stacks: { machine_plates: [9, 16, 23, 30] } });
    setActiveGym('home');
    DB.set('logs', [2, 4, 6, 8].flatMap((d) => [row(d, 16, 1, 8.5), row(d, 9, 13, 6.5, 1), row(d, 9, 13, 6.5, 2)]));
  });
  it('stays on 9 kg with more reps', () => {
    expect(rec()).toMatchObject({ kg: 9 });
  });
  it('flag off: back to 16 kg', () => {
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_failed_load_hold_v1: false }));
    expect(rec().kg).toBe(16);
  });
});
