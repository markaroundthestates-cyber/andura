// dp_training_age_all_v1: the ceiling's training age counts every logged day of the lift,
// not the days inside the last 12 set rows.
import { it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';

const EX = 'Lat Pulldown';
/** 20 sessions of 3 sets, one every 3 days. */
const rows = Array.from({ length: 20 }, (_, s) => {
  const ts = Date.UTC(2026, 9, 1) + s * 3 * 86400000;
  return [0, 1, 2].map((k) => ({ ex: EX, w: 50, reps: 10, rpe: 8, ts: ts + k * 60000, date: new Date(ts).toISOString().slice(0, 10) }));
}).flat().reverse();
const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_training_age_all_v1: on }));
beforeEach(() => { localStorage.clear(); DB.set('logs', rows); });

it('a lift trained 20 times is 20 days old, not 4', () => {
  flags(true);
  expect(DP._trainingAge(EX)).toBe(20);
});

it('off: the last 12 set rows, as before', () => {
  flags(false);
  expect(DP._trainingAge(EX)).toBe(4);
});
