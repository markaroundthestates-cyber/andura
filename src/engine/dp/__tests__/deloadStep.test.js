// dp_deload_step_apart_v1 — a deload load is picked by a percentage: the gap from it to his
// working load is not his machine's step. Base 60 kg, deload 52: the next pin read 68.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DB } from '../../../db.js';
import { getNextWeight, getPrevWeight, roundToEquipmentWeight } from '../../../config/weights.js';
import { DP } from '../../dp.js';
import { buildStationLadder, ladderNext } from '../stationLadder.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 20, 12);
const LAT = 'Lat Pulldown';

/** @param {string} ex @param {Array<[number, boolean?]>} loads oldest first: [kg, deload week] */
function seed(ex, loads, on = true) {
  localStorage.clear();
  if (!on) localStorage.setItem('_devFlags', JSON.stringify({ dp_deload_step_apart_v1: false }));
  DB.set('logs', loads.flatMap(([w, dl], j) => [0, 1, 2].map((i) => {
    // `on` shifts the clock: the ladder is remembered per stored log.
    const session = NOW + (on ? 1 : 0) - (3 + 4 * (loads.length - 1 - j)) * DAY;
    return { ex, w, kg: w, rk: w, reps: dl ? '8' : '12', rpe: dl ? 6.5 : 7.5, set: i + 1, sets: 1, ts: session + i * 180000, session, ...(dl ? { dl: true } : {}) };
  })).sort((a, b) => b.ts - a.ts));
}
const next = () => DP.getSmartRecommendation(LAT, null, null, NOW, null, [], {}).kg;

beforeEach(() => { window._suppressFirebaseSync = true; });
afterEach(() => localStorage.clear());

describe('a deload week does not set the step of the machine', () => {
  const week = /** @type {Array<[number, boolean?]>} */ ([[60], [60], [52, true], [52, true]]);
  it('60, deload at 52, then 65 (was 68)', () => {
    seed(LAT, week, false);
    expect(next()).toBe(68);
    seed(LAT, week);
    expect(next()).toBe(65);
    expect(getPrevWeight(60, LAT)).toBe(55); // as without the deload, not 52
  });
  it('the deload pin itself stays usable', () => {
    seed(LAT, week);
    expect(roundToEquipmentWeight(52, LAT)).toBe(52);
    expect(getNextWeight(52, LAT)).toBe(55);
  });
  it('off the default stack: 61 with a deload at 53 goes on at the default step', () => {
    seed('Machine Shoulder Press', [[61], [53, true]], false);
    expect(getNextWeight(61, 'Machine Shoulder Press')).toBe(69);
    seed('Machine Shoulder Press', [[61], [53, true]]);
    expect(getNextWeight(61, 'Machine Shoulder Press')).toBe(66);
  });
});

describe('what stays as it was', () => {
  it.each([
    ['his other loads give the step (7 kg)', [[46], [53], [60], [52, true]], 60, 67],
    ['52 worked outside a deload too', [[60], [52, true], [52]], 60, 68],
    ['no deload', [[60], [60], [52], [52]], 60, 68],
  ])('%s', (_name, loads, from, want) => {
    seed(LAT, loads, false);
    expect(getNextWeight(from, LAT)).toBe(want);
    seed(LAT, loads);
    expect(getNextWeight(from, LAT)).toBe(want);
  });
  it('a stack entered by hand', () => {
    const p = { own: [52, 60], used: [52, 60], stack: [45, 52, 60, 67, 75], stackIsGuess: false, grid: [] };
    expect(buildStationLadder({ ...p, deload: [52] })).toEqual(buildStationLadder(p));
    expect(ladderNext(buildStationLadder({ ...p, deload: [52] }), 60)).toBe(67);
  });
});
