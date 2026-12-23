// dp_press_to_extension_v1 — a triceps extension worked out from a close-grip press took 0.9 of it:
// 37.5 x 10 over the face for a man who presses 50 x 10 (his max on it about 35).
import { beforeEach, describe, expect, it } from 'vitest';
import { DP } from '../../dp.js';

const EZ = 'Lying Triceps Extension EZ-bar';
const CLOSE = 'Close-Grip Bench Press';
const DAY = 86400000;
const kg = (ex, src, w, sex) => {
  const ts = Date.now() - 2 * DAY;
  localStorage.setItem('logs', JSON.stringify([2, 1, 0].map((i) => ({ ex: src, w, reps: '10', rpe: 7.5, set: i + 1, ts: ts + i * 180000, session: ts }))));
  return DP.coldStartTransfer(ex, 10, sex)?.kg;
};
const wasIs = (...a) => [false, true].map((on) => {
  localStorage.setItem('_devFlags', JSON.stringify({ dp_press_to_extension_v1: on }));
  return kg(...a);
});

beforeEach(() => localStorage.clear());

describe('extension from a press', () => {
  it.each([
    [EZ, CLOSE, 50, 'm', 37.5, 20],
    [EZ, CLOSE, 23, 'f', 17.5, 10],
    [EZ, 'Smith Close-Grip Bench', 50, 'm', 37.5, 20],
    ['Seated Overhead Triceps Extension EZ-bar', CLOSE, 50, 'm', 37.5, 20],
    ['DB Lying Triceps Extension', CLOSE, 50, 'm', 15, 8],
    ['Cable Triceps Pushdown Rope', CLOSE, 50, 'm', 45, 23],
  ])('%s off %s %d (%s): %d -> %d', (ex, src, w, sex, was, is) => {
    expect(wasIs(ex, src, w, sex)).toEqual([was, is]);
  });

  it('back to the press, between extensions and to a kickback nothing moves', () => {
    for (const [ex, src, w] of [[CLOSE, EZ, 25], [EZ, 'Cable Triceps Pushdown Rope', 27], ['Cable Triceps Pushdown Rope', EZ, 25],
      ['Triceps Press Machine', CLOSE, 50], ['DB Kickback Standing', CLOSE, 50]]) {
      const [was, is] = wasIs(ex, src, w, 'm');
      expect(was, ex).toBeGreaterThan(0);
      expect(is, ex).toBe(was);
    }
    // Lighter than the extension, never a heavy bar over the chest.
    expect(kg(CLOSE, EZ, 25, 'm')).toBeLessThanOrEqual(25);
  });
});
