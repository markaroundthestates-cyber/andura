// dp_climb_known_limit_v1 (2026-12-22, probe follow1222) — the +20-50% climb after easy
// sessions passed over loads he had already found hard.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { climbWithinKnown, snapDownAfterHard } from '../dp/easyRun.js';

const flags = vi.hoisted(() => ({ on: true }));
vi.mock('../../util/featureFlags.js', async (orig) => {
  const real = /** @type {any} */ (await orig());
  return { ...real, isEnabled: (/** @type {string} */ n) => (n === 'dp_climb_known_limit_v1' ? flags.on : real.isEnabled(n)) };
});

const DAY = 86400000;
const T = Date.UTC(2026, 11, 1);
/** @param {number} daysAgo @param {number} w @param {number} reps @param {number} rpe */
const set = (daysAgo, w, reps, rpe) => ({ ts: T - daysAgo * DAY, w, reps, rpe });
const shrug = [20, 22.5, 25, 27.5, 30, 32.5, 35, 37.5, 40];
const thrust = [65, 75, 85, 95, 105, 115, 125, 135];
/** @param {number[]} pins */
const prev = (pins) => (/** @type {number} */ kg) => [...pins].reverse().find((p) => p < kg) ?? kg;

describe('climbWithinKnown', () => {
  beforeEach(() => { flags.on = true; });

  it('stops at the load he really worked at, not beyond it', () => {
    const rows = [set(0, 25, 14, 6.5), set(4, 25, 13, 6.5), set(11, 30, 11, 10)];
    expect(climbWithinKnown(rows, 40, { lastW: 25, next: 27.5, rMin: 11, prev: prev(shrug) })).toBe(30);
  });

  it('is one pin when he already works at his limit, or failed at the load above', () => {
    const at = [set(0, 27.5, 12, 6.5), set(4, 27.5, 11, 7.5)];
    expect(climbWithinKnown(at, 40, { lastW: 27.5, next: 30, rMin: 11, prev: prev(shrug) })).toBe(30);
    const failed = [set(0, 27.5, 12, 6.5), set(4, 27.5, 11, 7.5), set(8, 40, 1, 10)];
    expect(climbWithinKnown(failed, 40, { lastW: 27.5, next: 30, rMin: 11, prev: prev(shrug) })).toBe(30);
  });

  it('a break takes part of the known load away', () => {
    const rows = [set(0, 65, 12, 6.5), set(4, 65, 12, 6.5), set(40, 125, 9, 10)];
    expect(climbWithinKnown(rows, 125, { lastW: 65, next: 75, rMin: 8, prev: prev(thrust) })).toBe(105);
  });

  it('easy sets only: the big step stays, up to what the sets predict', () => {
    expect(climbWithinKnown([set(0, 75, 9, 6.5), set(4, 65, 11, 6.5)], 95, { lastW: 75, next: 85, rMin: 8, prev: prev(thrust) })).toBe(85);
    expect(climbWithinKnown([set(0, 75, 14, 6.5), set(4, 65, 11, 6.5)], 95, { lastW: 75, next: 85, rMin: 8, prev: prev(thrust) })).toBe(95);
    expect(climbWithinKnown([set(0, 95, 11, 6.5), set(0, 95, 8, 6.5)], 125, { lastW: 95, next: 105, rMin: 8, prev: prev(thrust) })).toBe(115);
  });

  it('flag off: the step is not touched', () => {
    flags.on = false;
    expect(climbWithinKnown([set(0, 27.5, 12, 6.5), set(4, 27.5, 11, 7.5)], 40, { lastW: 27.5, next: 30, rMin: 11, prev: prev(shrug) })).toBe(40);
  });
});

describe('snapDownAfterHard', () => {
  it('a hard short set never snaps to the heavier pin of another gym', () => {
    flags.on = true;
    const down = (/** @type {number} */ kg) => (kg > 27.5 ? 27.5 : kg);
    const up = { kg: 32, repsTarget: 8 };
    snapDownAfterHard(up, { lastW: 30, lastReps: 5, lastRPE: 10 }, down);
    expect(up.kg).toBe(27.5);
    const easy = { kg: 32, repsTarget: 8 };
    snapDownAfterHard(easy, { lastW: 30, lastReps: 10, lastRPE: 6.5 }, down);
    expect(easy.kg).toBe(32);
  });
});

describe('the recommendation he sees', () => {
  it('DB Shrug worked at 30: two easy sessions at 25 do not send him to 35+', () => {
    const EX = 'DB Shrug';
    /** @param {number} ago @param {Array<number[]>} sets */
    const day = (ago, sets) => sets.map(([w, reps, rpe], k) => ({ ex: EX, w, reps, rpe, session: T - ago * DAY, date: new Date(T - ago * DAY).toISOString().slice(0, 10), ts: T - ago * DAY - k * 180000 }));
    DB.set('logs', [
      ...day(3, [[25, 15, 6.5], [25, 15, 6.5]]), ...day(6, [[25, 15, 6.5], [25, 14, 6.5]]),
      ...day(10, [[30, 9, 10], [27.5, 11, 7.5]]), ...day(13, [[30, 9, 10], [27.5, 11, 7.5]]),
    ]);
    const kg = () => DP.getSmartRecommendation(EX, null, undefined, T).kg;
    flags.on = false;
    const before = kg();
    flags.on = true;
    expect(before).toBeGreaterThan(30);
    expect(kg()).toBeLessThanOrEqual(30);
    expect(kg()).toBeGreaterThan(25);
  });
});
