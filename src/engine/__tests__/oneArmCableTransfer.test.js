// A one-arm cable isolation next to a dumbbell (founder 2026-12-22): Cable Lateral Raise
// opened at 18 kg on one arm off his DB Lateral Raise 8 x 12.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP, getInitialRecommendation } from '../dp.js';
import { DB } from '../../db.js';

const STACK = [4.5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50];
const did = (ex, w, reps = 12) => {
  const ts = Date.now() - 86_400_000;
  DB.set('logs', [{ ex, w, reps, rpe: 7.5, set: 1, ts, session: ts }]);
};
const start = (ex) => getInitialRecommendation(ex, { bodyweightKg: 80, sex: 'm', experience: 'intermediate' }).kg;
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_one_arm_cable_unit_v1: false, dp_first_load_margin_v1: false, dp_curl_transfer_careful_v1: false }));

beforeEach(() => {
  localStorage.clear(); localStorage.setItem('_devFlags', JSON.stringify({ dp_first_load_margin_v1: false, dp_curl_transfer_careful_v1: false })); // its own margin: dp.ownScale.test.js
  localStorage.setItem('dp-gyms', JSON.stringify({
    activeId: 'g', gyms: { g: { id: 'g', name: 'G', stacks: { matrix_cable: STACK } } },
  }));
});

describe('dumbbell and one-arm cable carry the same unit', () => {
  // [cable lift, dumbbell he did, kg per hand, start before, start now]
  it.each([
    ['Cable Lateral Raise', 'DB Lateral Raise', 8, 18, 9],
    ['Behind-the-Back Cable Lateral', 'DB Lateral Raise', 8, 18, 9],
    ['Egyptian Lateral Raise', 'DB Lateral Raise', 8, 18, 9],
    ['Cable Rear Delt Fly', 'DB Rear Delt Fly', 8, 18, 9],
    ['Standing Cable Rear Delt', 'DB Rear Delt Fly', 8, 18, 9],
    ['Reverse Cable Crossover', 'DB Rear Delt Fly', 8, 18, 9],
    ['Bayesian Curl', 'DB Curl Standing', 14, 32, 14],
    ['Cable Curl Cross-Body Single', 'DB Curl Standing', 14, 32, 14],
    ['Cable Concentration Curl', 'DB Curl Standing', 14, 32, 14],
    ['Cable Triceps Kickback Single-Arm', 'DB Kickback Standing', 8, 18, 9],
  ])('%s off %s %d kg: %d -> %d', (cable, db, kg, before, now) => {
    did(db, kg);
    expect(start(cable)).toBe(now);
    off();
    expect(start(cable)).toBe(before);
  });

  it('a lift already named single-arm is not halved a second time', () => {
    did('DB Curl Standing', 14);
    expect(DP.coldStartTransfer('Cable Curl Single-Arm', 10).ratio).toBeCloseTo(0.9);
    // One bell held in both hands is a total: one arm still takes about half of it.
    did('DB Overhead Triceps Extension Two-Hand', 20);
    expect(DP.coldStartTransfer('Cable Single-Arm Overhead Triceps Extension', 10).ratio).toBeCloseTo(0.9 * 0.55);
  });

  it('the way back does not halve the dumbbell either', () => {
    did('Cable Lateral Raise', 9);
    expect(start('DB Lateral Raise')).toBe(8);
    off();
    expect(start('DB Lateral Raise')).toBe(4);
  });

  it('the legacy similar-lift path agrees', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_transfer_coldstart_v1: false }));
    const ctx = { recentLogs: [{ logs: [{ ex: 'DB Lateral Raise', w: 8, reps: 12 }] }] };
    expect(getInitialRecommendation('Cable Lateral Raise', ctx).kg).toBe(9);
  });

  it('two-arm cable lifts, and a lift with its own history, do not move', () => {
    const run = () => {
      const out = [];
      for (const [ex, src, kg] of [['Cable Curl', 'DB Curl Standing', 14], ['Cable Fly', 'DB Fly', 14], ['Cable Triceps Pushdown Rope', 'DB Kickback Standing', 8], ['DB Hammer Curl Standing', 'Cable Curl', 32]]) {
        did(src, kg);
        out.push(start(ex));
      }
      did('Cable Lateral Raise', 14);
      out.push(DP.recommend('Cable Lateral Raise').kg);
      return out;
    };
    const now = run();
    off();
    expect(run()).toEqual(now);
  });
});
