// dp_ordinary_gym_lists_v1 (founder 2026-12-23) — the default lists came from one gym: a curl could
// not start under the 20 kg bar and a 45-degree leg press ended at 80 kg.
import { beforeEach, describe, expect, it } from 'vitest';
import { getNextWeightGym, getPrevWeightGym, roundToEquipmentWeight } from '../weights.js';
import { setActiveGym, setGymStack, upsertGym } from '../../engine/dp/gymProfile.js';
import { DP } from '../../engine/dp.js';

const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_ordinary_gym_lists_v1: false }));
const did = (/** @type {string} */ ex, /** @type {number[]} */ loads) => localStorage.setItem('logs', JSON.stringify(loads.flatMap((w, k) => [2, 1, 0].map((s) => {
  const ts = Date.now() - (k + 1) * 4 * 86400000;
  return { ex, w, kg: w, reps: '8', rpe: 7.5, ts: ts + s * 180000, session: ts };
}))));

describe('the lists of an ordinary gym', () => {
  beforeEach(() => localStorage.clear());

  it('an EZ or short fixed bar starts at 10 kg; the bench keeps the 20 kg bar', () => {
    for (const ex of ['EZ-bar Curl Standing', 'Barbell Curl Standing', 'Lying Triceps Extension EZ-bar', 'Reverse Curl EZ-bar']) {
      expect(roundToEquipmentWeight(12, ex), ex).toBe(12.5);
      expect(getPrevWeightGym(12.5, ex), ex).toBe(10);
      expect(getNextWeightGym(20, ex), ex).toBe(22.5);
    }
    for (const ex of ['Flat Barbell Bench', 'OHP', 'JM Press']) expect(roundToEquipmentWeight(12, ex), ex).toBe(20);
    off();
    expect(roundToEquipmentWeight(12, 'EZ-bar Curl Standing')).toBe(20);
  });

  it('a 45-degree leg press goes past 80, and opens carefully', () => {
    expect(roundToEquipmentWeight(230, '45-Degree Leg Press')).toBeGreaterThanOrEqual(220);
    expect(roundToEquipmentWeight(140, 'Reverse Hack Squat')).toBe(140);
    const him = { bodyweightKg: 80, sex: 'm', experience: 'intermediate', age: 30 };
    const start = (/** @type {string} */ ex) => DP.coldStartPopulationSeed(ex, 10, him)?.kg ?? 0;
    expect(start('45-Degree Leg Press')).toBeGreaterThan(80);
    expect(start('45-Degree Leg Press')).toBeLessThan(start('Leg Press'));
    off();
    expect(roundToEquipmentWeight(230, '45-Degree Leg Press')).toBe(80);
  });

  it('the list entered for his gym wins, and so do the loads he used', () => {
    upsertGym({ id: 'g', name: 'Sala', stacks: {} });
    setGymStack('g', 'barbell_plates', [20, 25, 30, 35]);
    setActiveGym('g');
    expect(roundToEquipmentWeight(12, 'EZ-bar Curl Standing')).toBe(20);
    localStorage.clear();
    did('EZ-bar Curl Standing', [27, 23]);
    expect(roundToEquipmentWeight(27, 'EZ-bar Curl Standing')).toBe(27);
  });
});
