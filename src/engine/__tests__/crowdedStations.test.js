// dp_crowded_station_v1 — "Ocupat" pressed again and again at one station (founder 2026-12-22:
// the pulley always has a queue) turns equal choices toward lifts that do not need it.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../../db.js';
import { BUSY_STATIONS_KEY, crowdedLifts, noteBusy, saveBusy, stationOf, withdrawBusy } from '../crowdedStations.js';
import { orderLifts } from '../liftOrder.js';
import { poolForGroup } from '../sessionBuilder.js';

const DAY = 86400000;
const NOW = new Date('2026-12-22T18:00:00').getTime();
const press = (name, ...daysAgo) => { for (const d of daysAgo) { noteBusy(name, NOW - d * DAY); saveBusy(); } };
beforeEach(() => { localStorage.clear(); });

describe('when a station is crowded', () => {
  it('three days on any pulley lift mark the whole pulley, not the dumbbells or the lat pulldown', () => {
    press('Bayesian Curl', 20, 9);
    expect(crowdedLifts(NOW)).toBeNull();
    press('Cable Lateral Raise', 2);
    const crowded = crowdedLifts(NOW);
    expect(crowded('Bayesian Curl')).toBe(true);
    expect(crowded('Cable Triceps Pushdown Rope')).toBe(true);
    expect(crowded('Incline DB Curl')).toBe(false);
    expect(crowded('Lat Pulldown')).toBe(false);
  });

  it('several presses in one day count once, and it wears off after six weeks', () => {
    press('Bayesian Curl', 1, 1, 1);
    expect(crowdedLifts(NOW)).toBeNull();
    press('Bayesian Curl', 5, 8);
    expect(crowdedLifts(NOW)).not.toBeNull();
    expect(crowdedLifts(NOW + 42 * DAY)).toBeNull();
  });

  it('belongs to the gym where it happened', () => {
    const gyms = { a: { id: 'a', name: 'A', stacks: {} }, b: { id: 'b', name: 'B', stacks: {} } };
    DB.set('dp-gyms', { activeId: 'a', gyms });
    press('Bayesian Curl', 1, 4, 8);
    expect(crowdedLifts(NOW)).not.toBeNull();
    DB.set('dp-gyms', { activeId: 'b', gyms });
    expect(crowdedLifts(NOW)).toBeNull();
  });

  it('marks made before the only gym was saved still count, until there is a second gym', () => {
    press('Bayesian Curl', 20, 9);
    DB.set('dp-gyms', { activeId: 'a', gyms: { a: { id: 'a', name: 'A', stacks: {} } } });
    press('Bayesian Curl', 2);
    expect(crowdedLifts(NOW)?.('Bayesian Curl')).toBe(true);
    DB.set('dp-gyms', { activeId: 'a', gyms: { a: { id: 'a', name: 'A', stacks: {} }, b: { id: 'b', name: 'B', stacks: {} } } });
    expect(crowdedLifts(NOW)).toBeNull();
  });

  it('nothing is written before the session ends', () => {
    noteBusy('Bayesian Curl', NOW);
    expect(DB.get(BUSY_STATIONS_KEY)).toBeNull();
    saveBusy();
    expect(DB.get(BUSY_STATIONS_KEY)['-'][stationOf('Bayesian Curl')]).toEqual([NOW]);
  });
});

describe('"Ocupat" pressed by mistake', () => {
  const MIN = 60000;

  it('taken back: only the last mark on that station, and never one already counted', () => {
    press('Bayesian Curl', 7);
    noteBusy('Leg Press', NOW - 30 * MIN);
    noteBusy('Cable Curl', NOW);
    withdrawBusy('Cable Curl');
    withdrawBusy('Cable Curl');
    saveBusy();
    expect(DB.get(BUSY_STATIONS_KEY)).toEqual({ '-': { pulley: [NOW - 7 * DAY], 'Leg Press': [NOW - 30 * MIN] } });
  });

  it('back on the lift after two minutes takes it back, after ten the machine really was busy', () => {
    noteBusy('Leg Press', NOW - 10 * MIN);
    withdrawBusy('Leg Press', { soon: true, now: NOW });
    noteBusy('Calf Raises', NOW - 2 * MIN);
    withdrawBusy('Calf Raises', { soon: true, now: NOW });
    saveBusy();
    expect(DB.get(BUSY_STATIONS_KEY)).toEqual({ '-': { 'Leg Press': [NOW - 10 * MIN] } });
  });

  it('flag off: every press counts', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_busy_undo_v1: false }));
    noteBusy('Leg Press', NOW);
    withdrawBusy('Leg Press');
    saveBusy();
    expect(DB.get(BUSY_STATIONS_KEY)['-']['Leg Press']).toEqual([NOW]);
  });
});

describe('the app dies during the workout', () => {
  /** The module as it loads after a restart: only what was stored is left. */
  const restarted = async () => { vi.resetModules(); return import('../crowdedStations.js'); };

  it('a machine marked before that still counts when the session ends, once', async () => {
    noteBusy('Bayesian Curl', NOW);
    const app = await restarted();
    app.saveBusy();
    expect(DB.get(BUSY_STATIONS_KEY)).toEqual({ '-': { pulley: [NOW] } });
    app.saveBusy();
    saveBusy();
    expect(DB.get(BUSY_STATIONS_KEY)).toEqual({ '-': { pulley: [NOW] } });
  });

  it('dying between the two writes at the end does not count it twice', async () => {
    noteBusy('Bayesian Curl', NOW);
    const waiting = localStorage.getItem('dp-busy-pending');
    expect(waiting).not.toBeNull();
    saveBusy();
    localStorage.setItem('dp-busy-pending', waiting);
    (await restarted()).saveBusy();
    expect(DB.get(BUSY_STATIONS_KEY)).toEqual({ '-': { pulley: [NOW] } });
  });
});

describe('what it changes in the plan', () => {
  const order = (scores, { regular = null, move = () => 'curl' } = {}) => orderLifts(
    Object.keys(scores).map((name) => ({ name, meta: {} })),
    { scoreOf: (n) => scores[n], primacyOf: () => 0, seedOf: (n) => n.length, logged: new Set(), regular, crowded: (n) => n.startsWith('Cable'), moveOf: (e) => move(e.name) },
  ).map((e) => e.name);

  it('an equally good lift goes first, a clearly worse one does not', () => {
    expect(order({ 'Cable A': 88, 'Dumbbell A': 86 })).toEqual(['Dumbbell A', 'Cable A']);
    expect(order({ 'Cable A': 88, 'Dumbbell A': 80 })).toEqual(['Cable A', 'Dumbbell A']);
  });

  it('between two lifts he does regularly too; one he does not do never takes its place', () => {
    const scores = { 'Cable A': 88, 'Dumbbell A': 86 };
    expect(order(scores, { regular: new Map([['Cable A', 6], ['Dumbbell A', 3]]) })).toEqual(['Dumbbell A', 'Cable A']);
    expect(order(scores, { regular: new Map([['Cable A', 6]]) })).toEqual(['Cable A', 'Dumbbell A']);
  });

  it('never gives the place to another movement', () => {
    expect(order({ 'Cable Raise': 88, 'Dumbbell Press': 88 }, { move: (n) => n.split(' ')[1] })).toEqual(['Cable Raise', 'Dumbbell Press']);
  });

  it('his biceps: Bayesian and incline dumbbell curls, both regular, pulley crowded', () => {
    press('Bayesian Curl', 2, 6, 11);
    const regular = new Map([['Bayesian Curl', 6], ['Incline DB Curl', 4]]);
    const lead = (crowded) => poolForGroup('biceps', new Set(['dumbbell', 'cable', 'machine', 'barbell']), 3, 3, new Set(regular.keys()), 's', null, null, null, true,
      null, false, null, null, false, null, { advanced: false, regular, crowded })[0].name;
    expect(lead(null)).toBe('Bayesian Curl');
    expect(lead(crowdedLifts(NOW))).toBe('Incline DB Curl');
  });
});
