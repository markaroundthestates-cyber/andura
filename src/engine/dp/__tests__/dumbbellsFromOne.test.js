// dp_dumbbells_from_one_v1 — the default rack began at 7 kg, the lightest pair one man used, so a
// beginner opened curls and presses on it. "Never used" is not "does not exist" either.
import { describe, it, expect, beforeEach } from 'vitest';
import { getNextWeightGym, getPrevWeightGym, roundToEquipmentWeight, EQUIPMENT_WEIGHTS } from '../../../config/weights.js';
import { DP } from '../../dp.js';
import { upsertGym, setActiveGym } from '../gymProfile.js';
import { getExerciseMetadata, EXERCISE_METADATA } from '../../exerciseLibrary.js';

const HAMMER = 'Hammer Curl';
const HER = { bodyweightKg: 60, sex: 'f', experience: 'beginner', age: 30 };
const NOW = Date.now();
const flag = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_dumbbells_from_one_v1: on }));
const used = (...kgs) => localStorage.setItem('logs', JSON.stringify(kgs.flatMap((w, d) => [1, 2, 3].map((i) => (
  { ex: HAMMER, w, reps: 10, rpe: 7.5, set: i, ts: NOW - (kgs.length - d) * 3 * 86_400_000 + i * 200_000, session: NOW - (kgs.length - d) * 3 * 86_400_000 })))));
const down = (from) => { const out = []; for (let w = from; out.length < 30;) { const p = getPrevWeightGym(w, HAMMER); if (!(p < w)) break; out.push(p); w = p; } return out; };

beforeEach(() => localStorage.clear());

describe('dumbbells from 1 kg', () => {
  it('nothing logged: a beginner opens her curl under 7 kg', () => {
    flag(false);
    expect(DP.coldStartPopulationSeed(HAMMER, 10, HER).kg).toBe(7);
    flag(true);
    expect(DP.coldStartPopulationSeed(HAMMER, 10, HER).kg).toBeLessThan(7);
  });

  it('every free-weight dumbbell lift steps by 1 kg from 1 to 10', () => {
    for (const ex of Object.keys(EXERCISE_METADATA).filter((n) => getExerciseMetadata(n).equipment_type === 'dumbbell')) {
      expect(roundToEquipmentWeight(1, ex), ex).toBe(1);
      for (let w = 1; w < 10; w++) expect(getNextWeightGym(w, ex), `${ex} ${w}`).toBe(w + 1);
    }
  });

  it('his lightest is 12.5: the pairs under it still exist', () => {
    used(12.5, 15, 17.5);
    expect(down(12.5)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });

  it('he jumped from 12.5 to 20: the pairs between exist', () => {
    used(12.5, 20);
    expect(getNextWeightGym(12.5, HAMMER)).toBe(15);
    expect(getNextWeightGym(15, HAMMER)).toBe(17.5);
  });

  it('a load of his own that the list lacks is kept', () => {
    used(14, 14, 16);
    expect(roundToEquipmentWeight(14, HAMMER)).toBe(14);
  });

  it('his gym list wins', () => {
    upsertGym({ id: 'g', name: 'g', stacks: { dumbbell: [4, 8, 12, 16, 20] } });
    setActiveGym('g');
    expect(getNextWeightGym(4, HAMMER)).toBe(8);
    expect(roundToEquipmentWeight(1, HAMMER)).toBe(4);
  });

  it('flag off: the rack begins at 7 again', () => {
    flag(false);
    expect(roundToEquipmentWeight(3, HAMMER)).toBe(7);
    expect(EQUIPMENT_WEIGHTS.dumbbell[0]).toBe(1);
  });
});
