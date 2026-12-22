// R4-096: on a stack in 1.25 kg steps, a logged 11.25 was read as 11.5 and the ladder then
// offered an 11.5 pin that the machine does not have.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DB } from '../../../db.js';
import { getNextWeight, getPrevWeight, roundToEquipmentWeight } from '../../../config/weights.js';
import { upsertGym, setActiveGym, setGymStack } from '../gymProfile.js';

const DAY = 86_400_000;

describe('dp_rungs_quarter_kg_v1', () => {
  beforeEach(() => {
    localStorage.clear();
    upsertGym({ id: 'g1', name: 'Sala mea', stacks: {} });
    setActiveGym('g1');
    setGymStack('g1', 'matrix_cable', Array.from({ length: 32 }, (_, i) => (i + 1) * 1.25));
    const now = Date.now();
    DB.set('logs', [3, 7].flatMap((d) => [0, 1].map((k) => ({
      ex: 'Cable Curl', w: 11.25, kg: 11.25, reps: '12', rpe: 7.5, set: k + 1, sets: 1,
      ts: now - d * DAY - k * 120_000, session: now - d * DAY - 3_600_000, g: 'g1',
    }))));
  });
  afterEach(() => localStorage.clear());

  it('the ladder around 11.25 holds only pins of the stack', () => {
    expect(getNextWeight(11.25, 'Cable Curl')).toBe(12.5);
    expect(getPrevWeight(12.5, 'Cable Curl')).toBe(11.25);
    expect(roundToEquipmentWeight(11.25, 'Cable Curl')).toBe(11.25);
  });
});
