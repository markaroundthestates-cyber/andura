// dp_drift_held_on_cut_v1 (2026-12-22, probe edge1222) — on a cut the drift reads ratings only,
// so reps climbing at one load (8 -> 9 -> 10, harder each time) read as under-recovery.
import { describe, it, expect } from 'vitest';
import { detectSubRecoveryDrift } from '../dp/subRecoveryDrift.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-20T18:00:00Z');
const e1 = (/** @type {number} */ w, /** @type {number|string} */ reps) => w * (1 + Number(reps) / 30);
/** Three sessions at one load, ratings getting harder. @param {string} ex @param {number[]} reps */
const lift = (ex, reps) => reps.flatMap((r, i) => [0, 1].map((k) => (
  { ex, w: 60, reps: r, rpe: i + k >= 2 ? 8.5 : 7.5, ts: NOW - (9 - i * 3) * DAY + k * 60000, session: NOW - (9 - i * 3) * DAY }))).reverse();
const logs = (/** @type {number[]} */ reps) => ({ 'Leg Extension': lift('Leg Extension', reps), 'Lat Pulldown': lift('Lat Pulldown', reps) });

describe('dp_drift_held_on_cut_v1', () => {
  it('adding reps on a cut is not under-recovery', () => {
    expect(detectSubRecoveryDrift(logs([8, 9, 10]), NOW, null).systemic).toBe(true); // ratings alone
    expect(detectSubRecoveryDrift(logs([8, 9, 10]), NOW, null, e1).systemic).toBe(false);
  });
  it('harder at fewer reps still is', () => {
    expect(detectSubRecoveryDrift(logs([10, 10, 9]), NOW, null, e1).systemic).toBe(true);
  });
  it('strength lost alone still does not vote on a cut', () => {
    const easy = Object.fromEntries(Object.entries(logs([10, 10, 9])).map(([k, v]) => [k, v.map((l) => ({ ...l, rpe: 7.5 }))]));
    expect(detectSubRecoveryDrift(easy, NOW, null, e1).systemic).toBe(false);
  });
});
