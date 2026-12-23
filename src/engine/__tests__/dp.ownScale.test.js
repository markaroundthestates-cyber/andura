// dp_own_scale_v1 (off by default) — the first curl or rear-delt load listens to the pulls he logged.
// dp_first_load_margin_v1 — a first load worked out across equipment stays under the middle.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';

const DAY = 86400000;
const now = Date.now();
const HE = { bodyweightKg: 75, sex: 'm', experience: 'intermediate', age: 30 };
const SHE = { bodyweightKg: 62, sex: 'f', experience: 'beginner', age: 30 };
/** One session of 3 sets. @param {string} ex @param {number} w @param {number} reps */
const did = (ex, w, reps, rpe = 7.5, daysAgo = 2) => [0, 1, 2].map((i) => ({ ex, w, reps, rpe, ts: now - daysAgo * DAY + i * 180000, session: now - daysAgo * DAY }));
const log = (/** @type {any[]} */ ...sessions) => localStorage.setItem('logs', JSON.stringify(sessions.flat()));
const flag = (/** @type {boolean} */ on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_own_scale_v1: on, dp_first_load_margin_v1: on }));
/** @param {string} ex */
const start = (ex, who = HE) => [false, true].map((on) => { flag(on); return DP.coldStartPopulationSeed(ex, 10, who)?.kg ?? 0; });

beforeEach(() => localStorage.clear());

describe('the pulls speak for the curls', () => {
  it('a pulldown of 64 x 10 raises the first hammer curl, cable curl and reverse pec deck', () => {
    log(did('Lat Pulldown', 64, 10));
    for (const ex of ['DB Hammer Curl Standing', 'Cable Curl', 'Reverse Pec Deck']) {
      const [was, is] = start(ex);
      expect(is, ex).toBeGreaterThan(was);
      expect(is, ex).toBeLessThanOrEqual(was * 2);
    }
    // Under what lifters of his strength curl for ten (23 kg one-rep max at the median).
    expect(start('DB Hammer Curl Standing')[1]).toBeLessThan(16);
  });

  it('is off by default: more first loads came out too heavy', () => {
    log(did('Lat Pulldown', 64, 10));
    const [was] = start('Cable Curl');
    localStorage.removeItem('_devFlags');
    expect(DP.coldStartPopulationSeed('Cable Curl', 10, HE)?.kg).toBe(was);
  });

  it('a weak pull lowers it', () => {
    log(did('Cable Row', 30, 10));
    const [was, is] = start('DB Hammer Curl Standing');
    expect(is).toBeLessThan(was);
  });

  it('nothing logged, an old session or no pull at all: the same start as before', () => {
    for (const rows of [[], did('Lat Pulldown', 64, 10, 7.5, 60), did('Flat Barbell Bench', 90, 10), did('Romanian Deadlift', 110, 10)]) {
      log(rows);
      const [was, is] = start('Cable Curl');
      expect(is).toBe(was);
    }
  });

  it('sets rated hard raise nothing', () => {
    log(did('Lat Pulldown', 80, 8, 8.5));
    const [was, is] = start('Cable Curl');
    expect(is).toBe(was);
  });

  it('a mistyped load does not spread, whole session or one set', () => {
    log(did('Lat Pulldown', 520, 10));
    expect(start('Cable Curl')[1]).toBe(start('Cable Curl')[0]);
    log(did('Lat Pulldown', 52, 10));
    const honest = start('Cable Curl')[1];
    const rows = did('Lat Pulldown', 52, 10);
    log([{ ...rows[0], w: 152 }, rows[1], rows[2]]);
    expect(start('Cable Curl')[1]).toBe(honest);
  });

  it('only this chain: triceps, side delts, leg curl and compounds keep their start', () => {
    log(did('Lat Pulldown', 80, 10), did('Flat Barbell Bench', 100, 10), did('Barbell Back Squat (High Bar)', 130, 10), did('Romanian Deadlift', 130, 10));
    for (const ex of ['Cable Triceps Pushdown Rope', 'DB Lateral Raise', 'Leg Curl', 'Leg Extension', 'OHP', 'Hip Thrust']) {
      const [was, is] = start(ex);
      expect(is, ex).toBe(was);
    }
    log(did('Cable Curl', 60, 10), did('Reverse Pec Deck', 90, 10));
    for (const ex of ['Lat Pulldown', 'Cable Row']) expect(start(ex)[1], ex).toBe(start(ex)[0]);
  });

  it('a woman is read against women', () => {
    log(did('Lat Pulldown', 36, 10));
    expect(start('Reverse Pec Deck', SHE)[1]).toBeGreaterThan(start('Reverse Pec Deck', SHE)[0]);
    expect(start('Reverse Pec Deck', HE)[1]).toBeLessThan(start('Reverse Pec Deck', SHE)[1] + 7);
  });
});

describe('a first load across equipment stays under the middle', () => {
  /** @param {string} ex */
  const moved = (ex) => [false, true].map((on) => { flag(on); return DP.coldStartTransfer(ex, 8)?.kg ?? 0; });

  it.each([
    ['Seated dumbbells to the Smith', 'DB Shoulder Press', 22.5, 'Smith OHP'],
    ['dumbbells to the bar', 'Flat DB Press', 30, 'Flat Barbell Bench'],
    ['leg press to the squat', 'Leg Press', 210, 'Barbell Back Squat (High Bar)'],
  ])('%s', (_, src, w, ex) => {
    log(did(src, w, 8));
    const [was, is] = moved(ex);
    expect(is).toBeLessThan(was);
    expect(is).toBeGreaterThan(was * 0.8);
  });

  it('is on by default', () => {
    log(did('Flat DB Press', 30, 8));
    const [, is] = moved('Flat Barbell Bench');
    localStorage.removeItem('_devFlags');
    expect(DP.coldStartTransfer('Flat Barbell Bench', 8)?.kg).toBe(is);
  });

  it('the same equipment, a hand-set pair and machine to bar already had theirs', () => {
    for (const [src, w, ex] of /** @type {[string, number, string][]} */ ([['Lat Pulldown', 60, 'Neutral-Grip Lat Pulldown'], ['Lat Pulldown', 60, 'Cable Row'], ['Machine Shoulder Press', 60, 'OHP']])) {
      log(did(src, w, 8));
      const [was, is] = moved(ex);
      expect(was, ex).toBeGreaterThan(0);
      expect(is, ex).toBe(was);
    }
  });
});
