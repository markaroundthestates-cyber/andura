// dp_curl_transfer_careful_v1 — a new curl worked out from another curl opened too heavy, and a
// one-arm cable curl took the load both arms had moved.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../../dp.js';

const NOW = Date.now();
const flag = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_curl_transfer_careful_v1: on }));
const from = (src, w, ex, reps = 10) => {
  localStorage.setItem('logs', JSON.stringify([1, 2, 3].map((i) => ({ ex: src, w, reps, rpe: 8, set: i, ts: NOW - 86_400_000 + i * 200_000, session: NOW - 86_400_000 }))));
  return [false, true].map((on) => { flag(on); return DP.coldStartTransfer(ex, reps); });
};

beforeEach(() => localStorage.clear());

describe('a curl from a curl', () => {
  it('hammer to incline: lighter, on a pin at or under the worked-out load', () => {
    const [was, is] = from('Hammer Curl', 15, 'Incline DB Curl');
    expect(is.source).toMatch(/Hammer Curl/);
    expect(is.ratio).toBeCloseTo(was.ratio * 0.9 * 0.85);
    expect(is.kg).toBeLessThan(was.kg);
    expect(is.kg).toBeGreaterThan(was.kg * 0.6);
  });

  it('a two-arm cable curl to a one-arm cable curl: about one arm of it', () => {
    const [was, is] = from('Cable Curl', 30, 'Bayesian Curl');
    expect(is.source).toBe('Cable Curl');
    expect(is.ratio).toBeCloseTo(was.ratio * 0.55);
    expect(is.kg).toBeLessThanOrEqual(was.kg * 0.65);
  });

  it('a one-arm cable curl to the two-arm one was already light: unchanged', () => {
    const [was, is] = from('Bayesian Curl', 10, 'Cable Curl');
    expect(is).toEqual(was);
  });

  it('other lifts do not move', () => {
    for (const [src, w, ex] of [['Lat Pulldown', 60, 'Cable Row'], ['Flat DB Press', 25, 'Incline DB Press']]) {
      const [was, is] = from(src, w, ex, 8);
      expect(is, ex).toEqual(was);
    }
  });
});

it('hammer to a preacher curl: the common margin, not the incline one', () => {
  const [was, is] = from('Hammer Curl', 15, 'DB Preacher Curl');
  expect(is.ratio).toBeCloseTo(was.ratio * 0.9);
  expect(is.kg).toBeLessThanOrEqual(was.kg);
});
