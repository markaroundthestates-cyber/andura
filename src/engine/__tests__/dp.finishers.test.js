// dp_finisher_sets_v1: what he adds after his own sets (a pump set, a drop set, a superset
// partner, one light set of another lift) teaches nothing; every other light set still does.

import { describe, it, expect, beforeEach } from 'vitest';
import { sessionsWithoutFinishers, withoutFinishers } from '../dp/finishers.js';
import { loggedRungsFromRows, recentLoadsFromRows } from '../dp/loggedRungs.js';
import { detectStagnation } from '../stagnationDetector.js';

const DAY = 86400000;
const T0 = new Date('2026-06-01T18:00:00').getTime();
const SQUAT = 'Barbell Back Squat (High Bar)';
const ROW = 'Cable Row';

/** One session; a set is [kg, reps, seconds since the set before = 170, rpe = 7.5, asked kg = kg]. */
const session = (ex, day, sets, from = 0) => {
  const start = T0 + day * DAY;
  let ts = start + from * 1000;
  return sets.map(([w, reps, gap = 170, rpe = 7.5, rk = w]) => {
    ts += gap * 1000;
    return { ex, w, reps: String(reps), rpe, ts, session: start, ...(rk ? { rk } : {}) };
  });
};
const WORK = [[105, 9], [105, 8], [105, 8, 170, 8.5]];
const loads = (rows) => withoutFinishers(rows).map((l) => `${l.w}x${l.reps}`);
const same = (rows) => expect(withoutFinishers(rows)).toBe(rows);
const flag = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_finisher_sets_v1: on }));

beforeEach(() => { localStorage.clear(); });

describe('left out of what the engine learns', () => {
  const mine = ['105x9', '105x8', '105x8'];

  it('a light set of 30 for the pump, hard or not', () => {
    expect(loads(session(SQUAT, 0, [...WORK, [52.5, 30]]))).toEqual(mine);
    expect(loads(session(SQUAT, 0, [...WORK, [52.5, 28, 170, 8.5]]))).toEqual(mine);
  });

  it('a drop set, in any order of the rows', () => {
    const rows = session(SQUAT, 0, [...WORK, [85, 8, 35, 8.5], [62.5, 10, 35, 8.5], [47.5, 10, 35, 8.5]]);
    expect(loads(rows)).toEqual(mine);
    expect(withoutFinishers([...rows].reverse()).map((l) => l.w)).toEqual([105, 105, 105]);
  });

  it('a drop set entered afterwards, with guessed times and nothing asked', () => {
    expect(loads(session(SQUAT, 0, [...WORK, [85, 8, 135, 8.5, 0], [62.5, 10, 135, 8.5, 0], [47.5, 10, 135, 8.5, 0]]))).toEqual(mine);
  });

  it('one light set of a lift he works on another day, or a superset with it', () => {
    const row = session(ROW, 0, [[65, 11], [65, 10], [65, 10]]);
    expect(loads([...row, ...session(ROW, 1, [[35, 20]])])).toEqual(['65x11', '65x10', '65x10']);
    expect(loads([...session(ROW, 0, [[35, 20]]), ...session(ROW, 1, [[65, 11], [65, 10]])])).toEqual(['65x11', '65x10']);
    const squat = session(SQUAT, 1, WORK);
    const pair = session(ROW, 1, [[35, 20], [35, 20], [35, 20]], 60);
    expect(withoutFinishers([...row, ...squat, ...pair])).toEqual([...row, ...squat]);
    // Also when only the rows of that lift are read.
    localStorage.setItem('logs', JSON.stringify([...pair, ...squat, ...row]));
    expect(withoutFinishers([...row, ...pair])).toEqual(row);
  });
});

describe('kept, as before', () => {
  it('a back-off after a full rest, a pyramid down, a lighter opener, a light top range', () => {
    same(session(SQUAT, 0, [[105, 8], [85, 12], [85, 12]]));
    same(session(SQUAT, 0, [[105, 6], [95, 8], [85, 10], [72.5, 12]]));
    same(session(SQUAT, 0, [[50, 30], ...WORK]));
    same(session('Cable Lateral Raise', 0, [[10, 18], [10, 17], [7.5, 20], [5, 25]]));
  });

  it('one lighter set entered afterwards', () => {
    same(session(SQUAT, 0, [...WORK, [85, 10, 135, 7.5, 0]]));
  });

  it('a whole light session: deload, pain, comeback', () => {
    const row = session(ROW, 0, [[65, 11], [65, 10], [65, 10]]);
    same([...row, ...session(ROW, 3, [[40, 15], [40, 15], [40, 15]])]);
    same([...row, ...session(ROW, 30, [[35, 20]])]);
    same([...row, ...session(ROW, 3, [[35, 15, 170, 8.5]])]);
  });

  it('light work repeated the next time counts', () => {
    const rows = [...session(ROW, 0, [[65, 11], [65, 10]]), ...session(ROW, 3, [[35, 20]]), ...session(ROW, 7, [[35, 20]])];
    expect(loads(rows)).toEqual(['65x11', '65x10', '35x20']);
  });

  it('assisted lifts, where less help is the harder set', () => {
    same(session('Assisted Pullup Machine', 0, [[40, 8], [40, 8], [20, 20]]));
  });
});

describe('what read them wrongly', () => {
  it('one drop set does not start a stall while he climbs', () => {
    const rows = [0, 7, 14, 21].flatMap((d, i) => session(SQUAT, d, [[95 + i * 2.5, 9], [95 + i * 2.5, 8],
      ...(i === 3 ? [[80, 8, 35, 8.5], [60, 10, 35, 8.5], [45, 10, 35, 8.5]] : [])])).reverse();
    const clean = rows.filter((l) => Number(l.rk) >= 95);
    expect(detectStagnation(SQUAT, rows)).toEqual(detectStagnation(SQUAT, clean));
  });

  it('the loads of a drop are not the steps of his machine', () => {
    const rows = [0, 3, 7, 10].flatMap((d, i) => session('Leg Curl', d, [[i < 2 ? 45 : 50, 12], [i < 2 ? 45 : 50, 11],
      [35, 8, 35, 8.5], [27.5, 10, 35, 8.5], [20, 10, 35, 8.5]]));
    expect(recentLoadsFromRows(rows, 'Leg Curl').own).toEqual([45, 50]);
    expect(loggedRungsFromRows(rows, 'Leg Curl')).toEqual([45, 50]);
    flag(false);
    expect(recentLoadsFromRows(rows, 'Leg Curl').own).toEqual([20, 27.5, 35, 45, 50]);
  });

  it('the light sets of 20 the plan asked for between two pins stay, the same ones added by him go', () => {
    const set = (kg, reps, i, recReps) => ({ kg, reps, recKg: kg, recReps, rating: 'potrivit', timestamp: T0 + i * 170000 });
    const kept = (asked) => sessionsWithoutFinishers([{ ts: T0, exercises: [
      { engineName: 'Leg Curl', sets: [set(15, 7, 1, 7), set(10, 20, 2, asked), set(10, 20, 3, asked)] }] }], T0 + DAY)[0].exercises[0].sets.length;
    expect(kept(20)).toBe(3);
    expect(kept(8)).toBe(1);
  });

  it('finished sessions: the pump set and the lone set of a new lift go, the session stays', () => {
    const now = T0 + DAY;
    const set = (kg, reps, i) => ({ kg, reps, rating: 'potrivit', timestamp: T0 + i * 170000 });
    const ses = { ts: T0, exercises: [
      { engineName: SQUAT, sets: [set(105, 9, 1), set(105, 8, 2), set(105, 8, 3), set(52.5, 30, 4)] },
      { engineName: 'Leg Extension', sets: [set(20, 15, 5)] }] };
    const [out] = sessionsWithoutFinishers([ses], now);
    expect(out.exercises.map((e) => `${e.engineName} ${e.sets.length}`)).toEqual([`${SQUAT} 3`]);
    expect(ses.exercises[0].sets).toHaveLength(4);
    flag(false);
    expect(sessionsWithoutFinishers([ses], now)[0]).toBe(ses);
  });
});
