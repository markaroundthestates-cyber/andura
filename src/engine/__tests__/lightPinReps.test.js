// dp_light_pin_keeps_reps_v1 (plan check 2026-12-23, a beginner of 65 on a chest press with 5 kg pins):
// 15 kg was too heavy, so 10 kg earned more reps, up to 16. On the days the load came out as 10 by itself
// the target fell back to 3 at the same 10 kg.
import { beforeEach, describe, expect, it } from 'vitest';
import { holdFailedPin } from '../dp/failedLoad.js';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-20T18:00:00Z');
const row = (d, w, reps, rpe, k = 0) => ({ w, kg: w, reps: String(reps), rpe, set: k + 1, ts: NOW - d * DAY + k * 60000, session: NOW - d * DAY });
const o = { now: NOW, rMin: 5, rirOf: (r) => (r >= 8.5 ? 0 : r >= 7 ? 1 : 3), prev: (w) => Math.max(5, w - 5), next: (w) => w + 5 };
const ask = (kg, reps, rows, rMin = 5) => { const r = { kg, repsTarget: reps }; holdFailedPin(r, rows, { ...o, rMin }); return [r.kg, r.repsTarget]; };
const HELD = [row(2, 10, 12, 7.5), row(4, 10, 11, 7.5), row(16, 15, 2, 8.5)];
beforeEach(() => localStorage.clear());

describe('the pin under a failed one', () => {
  it('asks for the same reps whichever way the load came out', () => {
    expect(ask(15, 5, HELD)).toEqual([10, 13]);
    expect(ask(10, 5, HELD)).toEqual([10, 13]);
  });
  it('flag off: back to the low end of the band', () => {
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_light_pin_keeps_reps_v1: false }));
    expect(ask(10, 5, HELD)).toEqual([10, 5]);
  });
  it('who trains with triples keeps them', () => {
    expect(ask(10, 3, HELD, 3)).toEqual([10, 3]);
  });
  it('nothing changes when the next pin was never failed, or is earned again', () => {
    expect(ask(10, 5, [row(2, 10, 12, 7.5)])).toEqual([10, 5]);
    expect(ask(10, 5, [row(2, 10, 22, 7.5), row(16, 15, 2, 8.5)])).toEqual([10, 5]);
  });
});
