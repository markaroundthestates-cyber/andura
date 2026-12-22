// dp_gym_own_loads_v1 (2026-12-22, probe edge1222) — the loads of one gym decided that the
// other gym's measured stack was not his station, so its recs landed between the pins.
import { describe, it, expect, beforeEach } from 'vitest';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { roundToEquipmentWeight, getPrevWeightGym } from '../../config/weights.js';
import { upsertGym, setActiveGym } from '../dp/gymProfile.js';
import { DB } from '../../db.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-20T18:00:00Z');
const EX = 'Cable Overhead Triceps Extension EZ-bar'; // cable, not mapped by name

/** @param {string} g @param {number} daysAgo @param {number[]} loads */
const rows = (g, daysAgo, loads) => loads.map((w, i) => ({
  ex: EX, w, kg: w, reps: '10', rpe: 7.5, set: i + 1, ts: NOW - daysAgo * DAY + i * 60000, session: NOW - daysAgo * DAY, g,
}));

describe('dp_gym_own_loads_v1', () => {
  beforeEach(() => {
    localStorage.clear();
    upsertGym({ id: 'home', name: 'home', stacks: { matrix_cable: [5, 9.5, 14, 18.5, 23, 27.5, 32] } });
    upsertGym({ id: 'hotel', name: 'hotel', stacks: { matrix_cable: [10, 20, 30, 40] } });
  });

  it('at the hotel the recommendation and the ease land on the hotel pins', () => {
    DB.set('logs', [...rows('home', 3, [23, 23, 18.5]), ...rows('home', 7, [23, 18.5, 18.5])]);
    setActiveGym('hotel');
    expect(roundToEquipmentWeight(23, EX)).toBe(20);
    expect(getPrevWeightGym(20, EX)).toBe(10);
  });

  it('back home the hotel loads are not pins', () => {
    DB.set('logs', [...rows('hotel', 2, [20, 20, 10, 10]), ...rows('hotel', 4, [20, 20, 10]), ...rows('home', 9, [23, 23])]);
    setActiveGym('home');
    expect(roundToEquipmentWeight(20, EX)).toBe(18.5);
    expect(getPrevWeightGym(14, EX)).toBe(9.5);
  });

  it('own loads at this gym still overrule a guessed stack', () => {
    DB.set('logs', [...rows('home', 2, [21, 21, 16]), ...rows('home', 5, [21, 16, 16])]);
    setActiveGym('home');
    expect(roundToEquipmentWeight(21, EX)).toBe(21);
  });

  it('flag off: the home loads win at the hotel', () => {
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_gym_own_loads_v1: false }));
    DB.set('logs', [...rows('home', 3, [23, 23, 18.5]), ...rows('home', 7, [23, 18.5, 18.5])]);
    setActiveGym('hotel');
    expect(roundToEquipmentWeight(23, EX)).toBe(23);
  });
});
