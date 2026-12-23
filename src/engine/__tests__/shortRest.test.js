// dp_short_rest_v1 — 40 s instead of 2 minutes and three reps fewer: a tired muscle, not a weaker
// one. The next session's load and the plateau count do not read that set.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { restWasShort, withoutShortRest } from '../dp/shortRest.js';
import { detectStagnation } from '../stagnationDetector.js';
import { learnFatigueCurve } from '../dp/fatigueCurve.js';

const DAY = 86400000;
// The last noon gone by (UTC, like the row dates): run minutes before midnight, a session's
// sets fell on two days.
const NOW = Math.floor((Date.now() - DAY / 2) / DAY) * DAY + DAY / 2;
const LIFT = 'Lat Pulldown';
const BENCH = 'Barbell Bench Press';
const flags = (over = {}) => localStorage.setItem('_devFlags', JSON.stringify(over));
/** One session; sets are [kg, reps, rpe, short?]. Rows newest first, like the log. */
const day = (daysAgo, sets, ex = LIFT) => sets.map(([w, reps, rpe, sr], k) => {
  const ts = NOW - daysAgo * DAY + k * 180000;
  return { ex, w, kg: w, reps: String(reps), rpe, set: k + 1, sets: 1, ts, session: NOW - daysAgo * DAY, date: new Date(ts).toISOString().slice(0, 10), rk: w, ...(sr ? { sr: true } : {}) };
}).reverse();
const steady = [...day(6, [[60, 10, 7.5], [60, 10, 7.5], [60, 9, 7.5]]), ...day(10, [[60, 10, 7.5], [60, 9, 7.5], [60, 9, 7.5]])];
const rec = (rows, ex) => { DB.set('logs', rows); const r = DP.getSmartRecommendation(ex, 80, null, NOW, null, [], {}); return { kg: r.kg, reps: r.repsTarget, status: r.status, note: r.progressionNote }; };
const both = (rows, ex = LIFT) => { flags({ dp_short_rest_v1: false }); const off = rec(rows, ex); flags(); return { off, on: rec(rows, ex) }; };

beforeEach(() => { localStorage.clear(); flags(); });

describe('restWasShort', () => {
  const o = { reps: 8, restSec: 120, prevTs: NOW };
  const after = (sec, extra = {}) => restWasShort({ ...o, ts: NOW + sec * 1000, ...extra });
  it('40 s of rest and a set of 8: short; the full 2 minutes, or 90 s: not', () => {
    expect(after(40 + 24)).toBe(true);
    expect(after(120 + 24)).toBe(false);
    expect(after(90 + 24)).toBe(false);
  });
  it('two sets typed in together are not a short rest', () => {
    expect(after(6)).toBe(false);
    expect(after(35)).toBe(false);
  });
  it('another lift in between only makes the time longer', () => {
    expect(after(40 + 24 + 45 + 40)).toBe(false);
  });
  it('the set before logged late, at the end of its rest', () => {
    expect(after(64, { beforePrevTs: NOW - (120 + 30 + 120 + 30) * 1000 })).toBe(false);
    expect(after(64, { beforePrevTs: NOW - 150 * 1000 })).toBe(true);
  });
  it('no prescribed rest known: never', () => expect(after(64, { restSec: 0 })).toBe(false));
});

describe('which sets are left out', () => {
  const kept = (sets) => withoutShortRest(day(1, sets)).length;
  it('weaker and hard, or short of the reps', () => {
    expect(kept([[60, 10, 7.5], [60, 7, 8.5, true], [60, 6, 8.5, true]])).toBe(1);
    expect(kept([[60, 10, 7.5], [60, 7, 7.5, true]])).toBe(1);
  });
  it('as good as before, a planned lighter set, or the only one: they count', () => {
    expect(kept([[60, 10, 7.5], [60, 10, 7.5, true]])).toBe(2);
    expect(kept([[60, 10, 7.5], [50, 10, 6.5, true]])).toBe(2);
    expect(kept([[60, 7, 8.5, true]])).toBe(1);
  });
  it('weaker after a full rest is news', () => {
    expect(kept([[60, 10, 7.5], [60, 7, 8.5]])).toBe(2);
  });
});

describe('the next session', () => {
  const bench = (short) => [...day(2, [[80, 8, 8.5], [80, 4, 8.5, short], [80, 3, 8.5, short]], BENCH),
    ...[5, 9, 13].flatMap((d) => day(d, [[72, 8, 7.5], [72, 8, 7.5], [72, 8, 7.5]], BENCH))];
  it('bench 80 x 8, then 80 x 4 and 3 after 40 s: 80 x 8 again, it used to come down', () => {
    const { off, on } = both(bench(true), BENCH);
    expect(off.kg).toBeLessThan(77);
    expect(on).toMatchObject({ kg: 80, reps: 8 });
    expect(on.note).toBe('Ramanem la 80 kg si tintim 8 reps.');
  });
  it('the same sets after a full rest still bring it down', () => {
    const { off, on } = both(bench(false), BENCH);
    expect(on.kg).toBeLessThan(77);
    expect(on).toEqual(off);
  });
  it('never more than the best set he rested for because of it', () => {
    const { off, on } = both([...day(2, [[60, 12, 6.5], [60, 8, 8.5, true], [60, 7, 8.5, true]]), ...steady]);
    expect(on.kg).toBeGreaterThanOrEqual(off.kg);
    expect(on.kg).toBeLessThanOrEqual(Math.max(60, off.kg));
    if (on.kg === off.kg) expect(on.reps).toBeLessThanOrEqual(Math.max(12, off.reps));
  });
});

describe('after a deload week', () => {
  const deload = (kg, sets) => day(3, sets.map(([reps, rpe, sr]) => [kg, reps, rpe, sr])).map((l) => ({ ...l, dl: true }));
  it('60 kg, then a deload at 52 with two rushed sets: 60 again, not the deload load', () => {
    const { off, on } = both([...deload(52, [[10, 6.5], [7, 8.5, true], [6, 8.5, true]]), ...steady]);
    expect(off.kg).toBe(52);
    expect(on).toMatchObject({ kg: 60, reps: 8, status: 'CONSOLIDATE' });
    expect(rec([...deload(50, [[10, 6.5], [7, 8.5, true], [6, 8.5, true]]), ...steady], LIFT).kg).toBe(60);
  });
  it('one rushed set: also 60', () => {
    expect(rec([...deload(52, [[10, 6.5], [8, 8.5, true], [10, 6.5]]), ...steady], LIFT).kg).toBe(60);
  });
  it('a deload set that was hard after a full rest still counts', () => {
    const { off, on } = both([...deload(52, [[10, 6.5], [7, 8.5], [6, 8.5, true]]), ...steady]);
    expect(on.kg).toBe(52);
    expect(on.kg).toBeGreaterThanOrEqual(off.kg);
  });
});

it('two rushed weeks do not make a plateau, nor a lift he tires on early', () => {
  const rows = [
    ...day(2, [[62.5, 10, 7.5], [62.5, 4, 8.5, true], [62.5, 4, 8.5, true]]),
    ...day(9, [[60, 10, 7.5], [60, 7, 8.5, true], [60, 6, 8.5, true]]),
    ...day(16, [[60, 9, 7.5], [60, 9, 7.5], [60, 9, 7.5]]),
  ];
  expect(detectStagnation(LIFT, rows).stagnationWeeks).toBe(0);
  const drop = () => learnFatigueCurve(Array.from({ length: 6 }, (_, i) => day(2 + i * 7, [[60, 10, 7.5], [60, 6, 8.5, true], [60, 6, 8.5, true], [60, 5, 8.5, true]])).flat())[LIFT]?.dropIndex;
  expect(drop()).toBeUndefined();
  flags({ dp_short_rest_v1: false });
  expect(detectStagnation(LIFT, rows).stagnationWeeks).toBeGreaterThan(0);
  expect(drop()).toBe(2);
});
