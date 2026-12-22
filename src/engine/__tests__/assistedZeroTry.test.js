// 0 reps on an assisted lift (dp_zero_reps_v1 + dp_assisted_lifts_v1): the kg is help, so the
// next try needs MORE of it. It was read as load: 40 kg of help x 0 offered 27.5.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { recordZeroTry } from '../dp/zeroTry.js';
import { helpAboveZero, helpAfterZero, zeroAtMostHelp } from '../dp/assistedLift.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 18, 0).getTime();
const DIP = 'Assisted Dip Machine';
const rows = (d, kg, reps, rpe = 7.5) => reps.map((r, k) => ({
  ex: DIP, w: kg, kg, reps: String(r), rpe, set: k + 1, sets: 1, ts: NOW - d * DAY + k * 180_000, session: NOW - d * DAY - 600_000,
}));
const log = (...all) => DB.set('logs', all.flat().sort((a, b) => b.ts - a.ts));
const rec = () => DP.getSmartRecommendation(DIP, 85, null, NOW, 'normala', [], { sex: 'm' });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('wv2-onboarding-store', JSON.stringify({ state: { data: { weight: 80 } } }));
});

describe('0 reps with help', () => {
  it.each([[30, 45], [40, 50], [50, 60]])('a man of 80 kg, %i kg of help x 0: %i kg of help', (kg, to) => {
    expect(helpAfterZero(DIP, kg, 8)).toBe(to);
  });

  it('next session after he walked away: more help than the one that failed', () => {
    log(rows(5, 40, [9, 8]));
    recordZeroTry(DIP, 40, NOW - 2 * DAY);
    expect(rec().kg).toBe(helpAfterZero(DIP, 40, 8));
    expect(rec().progressionNote).toContain('mai mult ajutor');
  });

  it('easy sets at more help: the failed pin waits until he does all the reps there', () => {
    recordZeroTry(DIP, 40, NOW - 3 * DAY);
    log(rows(2, 45, [8, 8], 6.5));
    expect(rec().kg).toBe(45);
    log(rows(2, 45, [12, 12], 6.5));
    expect(rec().kg).toBe(40);
  });

  it('done since at that help or less: the zero is answered', () => {
    recordZeroTry(DIP, 40, NOW - 5 * DAY);
    log(rows(2, 35, [8, 8]));
    expect(rec().kg).toBe(35);
  });

  it('a first day with no set yet: the start moves over the failed help', () => {
    expect(helpAboveZero(DIP, 40, 8, [], NOW)).toBe(40);
    recordZeroTry(DIP, 40, NOW - DAY);
    expect(helpAboveZero(DIP, 40, 8, [], NOW)).toBe(helpAfterZero(DIP, 40, 8));
    expect(zeroAtMostHelp(DIP, [], NOW)).toBe(0);
  });
});
