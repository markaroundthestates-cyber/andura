// dp_assisted_to_free_v1 — who is ready for a free pull-up / dip, how it starts, how it is undone.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { readyForFree, repsAfterAssisted } from '../dp/freeLift.js';
import { withAcceptedSwaps, findFreeProposal } from '../liftProposal.js';

const DAY = 86400000;
const NOW = new Date('2026-11-05T18:00:00').getTime();
const BAND = 'Band-Assisted Pull-up';

/** Newest-first SET rows. @param {string} ex @param {Array<[number, number, number, number?]>} list [days ago, kg, reps, rpe] */
const rows = (ex, list) => list.flatMap(([d, w, reps, rpe = 7.5]) => [2, 1, 0].map((i) => ({ ex, w, reps, rpe, ts: NOW - d * DAY + i * 180000, session: NOW - d * DAY })));
const ready = (/** @type {any} */ list, body = 80) => readyForFree(BAND, rows(BAND, list), { now: NOW, body, rMin: 8 });

beforeEach(() => localStorage.clear());

describe('ready for the free one', () => {
  it('80 kg, 10 kg of help for 10 reps, three sessions in a row', () => {
    expect(ready([[3, 10, 10], [7, 10, 10], [10, 10, 9]])).toEqual(['Pull-up', 'Chin-up']);
  });
  it.each([
    ['two sessions only', [[3, 10, 10], [7, 10, 10]]],
    ['20 kg of help', [[3, 20, 12], [7, 20, 12], [10, 20, 12]]],
    ['one of them hard', [[3, 10, 10], [7, 10, 10, 9.5], [10, 10, 10]]],
    ['under the reps asked', [[3, 10, 7], [7, 10, 10], [10, 10, 10]]],
    ['15 kg for 8: about two free reps', [[3, 15, 8], [7, 15, 8], [10, 15, 8]]],
    ['a month off since', [[30, 10, 10], [33, 10, 10], [36, 10, 10]]],
    ['back for one session after a month off', [[3, 10, 10], [35, 10, 10], [38, 10, 10]]],
  ])('not: %s', (_, list) => expect(ready(list)).toEqual([]));
  it('not without a known body weight, nor for another lift, nor with the flag off', () => {
    const good = [[3, 10, 10], [7, 10, 10], [10, 10, 10]];
    expect(ready(good, 0)).toEqual([]);
    expect(readyForFree('Lat Pulldown', rows('Lat Pulldown', good), { now: NOW, body: 80, rMin: 8 })).toEqual([]);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_assisted_to_free_v1: false }));
    expect(ready(good)).toEqual([]);
  });
});

describe('the question', () => {
  const o = {
    nowMs: NOW, firstMs: NOW - 90 * DAY, state: { swaps: [], refused: [], refusals: 0, lastAt: 0 },
    regular: new Map([[BAND, 6]]), lastDone: new Map(), allowed: () => true, readyFor: (/** @type {string} */ n) => (n === BAND ? ['Pull-up', 'Chin-up'] : []),
  };
  it('the first free version he may do; none in the wait after a no, or when he does free ones already', () => {
    expect(findFreeProposal(['Cable Row', BAND], o)).toEqual({ from: BAND, to: 'Pull-up', reason: 'free' });
    expect(findFreeProposal([BAND], { ...o, allowed: (n) => n !== 'Pull-up' })?.to).toBe('Chin-up');
    expect(findFreeProposal([BAND], { ...o, state: { ...o.state, refused: ['Pull-up'], refusals: 1, lastAt: NOW - 60 * DAY } })).toBeNull();
    expect(findFreeProposal([BAND], { ...o, lastDone: new Map([['Pull-up', NOW - 9 * DAY], ['Chin-up', NOW - 9 * DAY]]) })).toBeNull();
  });
});

describe('the first free sessions', () => {
  const store = (/** @type {any[]} */ r) => localStorage.setItem('logs', JSON.stringify([...r].sort((a, b) => b.ts - a.ts)));
  const after = (/** @type {any[]} */ free) => { store([...free, ...rows(BAND, [[20, 10, 12], [24, 10, 11], [27, 10, 10]])]); return repsAfterAssisted(DP, 'Pull-up', free, { now: NOW, body: 80, rMin: 8 }); };
  it('3-6 reps, two under what he can do; then one more a time until the usual range', () => {
    expect(after([])).toEqual({ reps: 6, last: 0 });
    expect(after(rows('Pull-up', [[3, 80, 5]]))).toEqual({ reps: 6, last: 5 });
    expect(after(rows('Pull-up', [[3, 80, 5, 9.5]]))).toEqual({ reps: 5, last: 5 });
    expect(after(rows('Pull-up', [[3, 80, 8]]))).toBeNull();
  });
  it('nothing for somebody who never used help', () => {
    store(rows('Cable Row', [[3, 60, 10]]));
    expect(repsAfterAssisted(DP, 'Pull-up', [], { now: NOW, body: 80, rMin: 8 })).toBeNull();
  });
});

describe('going back', () => {
  const session = (/** @type {number} */ d, /** @type {string} */ name, reps = 8) => ({ ts: NOW - d * DAY, exercises: [{ engineName: name, sets: [{ kg: 0, reps }, { kg: 0, reps }] }] });
  const lifts = (/** @type {any[]} */ sessions, from = BAND, to = 'Pull-up') => [...withAcceptedSwaps(new Map([[from, 6]]), sessions, [{ from, to, at: NOW - 10 * DAY }], NOW).keys()];
  it('one session on the assisted one, or two reps at most on the free one, brings it back', () => {
    expect(lifts([session(3, 'Pull-up', 5)])).toEqual(['Pull-up']);
    expect(lifts([session(3, BAND)])).toEqual([BAND]);
    expect(lifts([session(3, 'Pull-up', 2)])).toEqual([BAND]);
  });
  it('another accepted swap still takes two', () => {
    expect(lifts([session(3, 'Leg Curl')], 'Leg Curl', 'Seated Leg Curl')).toEqual(['Seated Leg Curl']);
  });
  it('weeks of free ones are no break from the assisted: same help, not more', () => {
    const old = rows(BAND, [[30, 10, 9], [34, 10, 9]]);
    const free = rows('Pull-up', [[9, 80, 4], [5, 80, 4]]);
    localStorage.setItem('logs', JSON.stringify([...free, ...old].sort((a, b) => b.ts - a.ts)));
    const on = DP.getSmartRecommendation(BAND, null, null, NOW);
    expect(on.status).not.toBe('RETURN DELOAD');
    expect(on.kg).toBeLessThanOrEqual(10);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_assisted_to_free_v1: false }));
    expect(DP.getSmartRecommendation(BAND, null, null, NOW).status).toBe('RETURN DELOAD');
  });
});
