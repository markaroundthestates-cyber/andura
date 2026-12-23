// dp_trapped_step_by_reps_v1 (founder 2026-12-23) — two "easy" bench sessions of 60 x 8 went to 70.
// On a lift that can trap him a step over one pin needs the reps, not the button.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DP } from '../dp.js';

const NOW = new Date(2026, 11, 21, 10).getTime();
const DAY = 86400000;

/** The next session after `days` easy sessions of three sets. @param {string} ex @param {number} w @param {number} reps */
function after(ex, w, reps, { days = [3, 7], on = true, extra = /** @type {any[]} */ ([]) } = {}) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_trapped_step_by_reps_v1: on }));
  localStorage.setItem('user-body-weight', '80');
  localStorage.setItem('logs', JSON.stringify([...days.flatMap((d) => [2, 1, 0].map((s) => ({
    ex, w, kg: w, reps: String(reps), rpe: 6.5, set: s + 1, ts: NOW - d * DAY + s * 180000, session: NOW - d * DAY,
  }))), ...extra]));
  return DP.getSmartRecommendation(ex, null, null, undefined, null, [], { sex: 'm' }).kg;
}

describe('the step after easy sessions', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(NOW)); });

  it('8 easy reps under a bar: one pin', () => {
    expect(after('Flat Barbell Bench', 60, 8)).toBe(62.5);
    expect(after('Barbell Back Squat (High Bar)', 80, 8)).toBe(85);
    expect(after('OHP', 35, 8)).toBe(37.5);
    expect(after('Flat Barbell Bench', 60, 8, { days: [3] })).toBe(62.5);
    expect(after('Flat Barbell Bench', 60, 8, { on: false })).toBe(70);
  });

  it('15 reps prove the bigger step', () => {
    expect(after('Flat Barbell Bench', 60, 15)).toBe(70);
    expect(after('OHP', 35, 15)).toBe(42.5);
  });

  it('a load he already lifted for the reps is a return, not a guess', () => {
    const before = [2, 1, 0].map((s) => ({ ex: 'Flat Barbell Bench', w: 70, kg: 70, reps: '8', rpe: 6.5, set: s + 1, ts: NOW - 11 * DAY + s * 180000, session: NOW - 11 * DAY }));
    expect(after('Flat Barbell Bench', 60, 8, { extra: before })).toBe(70);
  });

  it('a curl and a hinge keep their step', () => {
    for (const [ex, w] of /** @type {Array<[string, number]>} */ ([['Cable Curl', 23], ['Romanian Deadlift', 80]])) {
      expect(after(ex, w, 8), ex).toBe(after(ex, w, 8, { on: false }));
    }
  });
});
