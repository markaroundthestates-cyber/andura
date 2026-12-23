// dp_transfer_isolation_wall_v1 — the first load of a press, a row or a hinge is never worked out
// from a pullover, an abduction or a swing, nor the other way round.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { EXERCISE_METADATA } from '../exerciseLibrary.js';
import { classifyPattern } from '../dp/ceiling.js';
import { isAccessory } from '../dp/movementLoad.js';

const DAY = 86400000;
const NOW = new Date('2026-11-05T18:00:00').getTime();
const did = (/** @type {string} */ ex, /** @type {number} */ w, /** @type {number} */ reps) => localStorage.setItem('logs', JSON.stringify(
  [2, 9].flatMap((d) => [2, 1, 0].map((i) => ({ ex, w, reps, rpe: 7.5, ts: NOW - d * DAY + i * 180000, session: NOW - d * DAY })))));
const flags = (/** @type {boolean} */ on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_transfer_isolation_wall_v1: on, dp_first_load_margin_v1: false, dp_first_load_by_risk_v1: false, dp_machine_start_v1: false }));
const seeds = (/** @type {string} */ ex) => [false, true].map((on) => { flags(on); return DP.coldStartTransfer(ex, 8)?.kg ?? null; });

beforeEach(() => localStorage.clear());

describe('an accessory does not open a compound', () => {
  it.each([
    ['DB Pullover', 24, 12, 'Flat Barbell Bench', 65],
    ['DB Pullover', 24, 12, 'Flat Chest Press Machine', 65],
    ['Hip Abduction Machine', 80, 15, 'Hip Thrust', 65],
    ['Adduction Machine', 70, 15, 'Hip Thrust', 55],
    ['Glute Kickback Machine', 50, 12, 'Barbell Glute Bridge', 40],
    ['Kettlebell Swing', 24, 15, 'Romanian Deadlift', 65],
  ])('%s %s x %s -> %s', (src, w, reps, ex, was) => {
    did(src, w, reps);
    expect(seeds(ex)).toEqual([was, null]);
    // What he is asked then is the start of someone with no related lift at all.
    const asked = DP.getSmartRecommendation(ex, null, null, NOW).kg;
    localStorage.setItem('logs', '[]');
    expect(asked).toBe(DP.getSmartRecommendation(ex, null, null, NOW).kg);
  });

  it('nor a compound an accessory, unless that one is priced on its own', () => {
    did('Flat Barbell Bench', 100, 12);
    expect(seeds('DB Pullover')[1]).toBeNull();
    did('Hip Thrust', 100, 12);
    const [was, now] = seeds('Cable Glute Kickback');
    expect(now).toBe(was);
    expect(now).toBeLessThan(30);
  });

  it('a push-up seeds nothing: its kg is not a load', () => {
    did('Push-up', 80, 15);
    expect(seeds('Flat Barbell Bench')).toEqual([null, null]);
  });

  it('no glute isolation opens a squat, whatever the flag', () => {
    for (const src of ['Hip Abduction Machine', 'Adduction Machine', 'Cable Glute Kickback', 'Glute Kickback Machine']) {
      did(src, 80, 15);
      for (const ex of Object.keys(EXERCISE_METADATA)) {
        if (/squat/i.test(ex) && classifyPattern(ex) === 'squat' && EXERCISE_METADATA[ex].muscle_target_primary === 'picioare-quads') expect(seeds(ex), `${src} -> ${ex}`).toEqual([null, null]);
      }
    }
  });
});

it('real relatives still open each other', () => {
  for (const [src, w, reps, ex] of /** @type {Array<[string, number, number, string]>} */ ([
    ['Flat DB Press', 30, 10, 'Flat Barbell Bench'], ['V-Bar Cable Row', 60, 10, 'Cable Row'], ['Leg Press', 200, 10, 'Barbell Back Squat (High Bar)'],
    ['Seated Leg Curl', 50, 12, 'Leg Curl'], ['Cable Triceps Pushdown Rope', 30, 12, 'Cable Triceps Kickback Rope'],
  ])) {
    did(src, w, reps);
    const [was, now] = seeds(ex);
    expect(was, ex).toBeGreaterThan(0);
    expect(now, ex).toBe(was);
  }
});

it('what the library calls accessory', () => {
  const names = Object.keys(EXERCISE_METADATA);
  for (const p of ['ohp', 'hipthrust']) expect(names.filter((n) => classifyPattern(n) === p && isAccessory(n))).toEqual([]);
  expect(names.filter((n) => classifyPattern(n) === 'row' && isAccessory(n))).toEqual(['Barbell Curl Narrow Grip', 'EZ-bar Curl Narrow']);
});
