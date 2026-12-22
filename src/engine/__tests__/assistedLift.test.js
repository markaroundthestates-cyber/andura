// Audit R4: on an assisted dip or pull-up the logged kg is HELP. Easy sets asked for more of
// it (30 x 12 easy -> 35-40), failed ones for less (15 x 5 hard -> 12.5) and more help was a record.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { detectPR } from '../prEngine.js';
import { compute1RMByGroup } from '../weaknessDetector.js';
import { detectStagnation } from '../stagnationDetector.js';
import { sessionPoint } from '../progressTrend';
import { isAssisted, loadOf } from '../dp/assistedLift.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 18, 0).getTime();
const EASY = 6.5, FINE = 7.5, HARD = 8.5;
const DIP = 'Assisted Dip Machine', BAND = 'Band-Assisted Pull-up';

/** @param {string} ex @param {Array<[number, number, number[], number]>} sessions [days ago, kg, reps, rpe] */
const rows = (ex, sessions) => sessions.flatMap(([d, kg, reps, rpe]) => reps.map((r, k) => ({
  ex, w: kg, kg, reps: String(r), rpe, set: k + 1, sets: 1, ts: NOW - d * DAY + k * 180_000, session: NOW - d * DAY - 600_000,
})));
const log = (...all) => DB.set('logs', all.flat().sort((a, b) => b.ts - a.ts));
const rec = (ex, readiness = 85, rating = 'normala') => DP.getSmartRecommendation(ex, readiness, null, NOW, rating, [], { sex: 'm' });
const next = (rpe, reps, o = {}) => DP.checkInSessionAdjust(DIP, [rpe], [reps], { recKg: 30, recReps: 8, loggedKg: 30, setIdx: 1, ...o });

describe('dp_assisted_lifts_v1', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('easy or top reps: one pin less help; the plain recommend() agrees', () => {
    log(rows(DIP, [[3, 30, [12, 12, 12], EASY], [7, 30, [11, 11], FINE]]));
    expect(rec(DIP)).toMatchObject({ kg: 25, status: 'INCREASE' });
    expect(rec(DIP).progressionNote).toContain('mai putin ajutor azi: 25 kg');
    expect(DP.recommend(DIP, NOW).kg).toBe(25);
    log(rows(DIP, [[3, 30, [12, 12], FINE]]));
    expect(rec(DIP).kg).toBe(25);
  });

  it('missed reps: one pin more help', () => {
    log(rows(BAND, [[3, 15, [5, 5], HARD], [7, 15, [8, 8], FINE]]));
    expect(rec(BAND)).toMatchObject({ kg: 17.5, status: 'EASE BACK' });
    expect(rec(BAND).progressionNote).toContain('mai mult ajutor azi: 17.5 kg');
  });

  it('inside the range the help stays and the reps climb; hard twice without a rep gained eases', () => {
    log(rows(DIP, [[3, 30, [8, 8], FINE]]));
    expect(rec(DIP)).toMatchObject({ kg: 30, repsTarget: 9 });
    log(rows(DIP, [[3, 30, [8, 8], HARD]]));
    expect(rec(DIP)).toMatchObject({ kg: 30, repsTarget: 8 });
    log(rows(DIP, [[3, 30, [8, 8], HARD], [7, 30, [8, 8], HARD]]));
    expect(rec(DIP).kg).toBe(35);
  });

  it('never below the lightest pin: the reps go up there', () => {
    log(rows(DIP, [[3, 10, [10, 10], EASY]]));
    expect(rec(DIP).kg).toBe(10);
    expect(rec(DIP).repsTarget).toBeGreaterThanOrEqual(10);
  });

  it('tired, or a hard last session: no step to less help; after a break: more help', () => {
    log(rows(DIP, [[3, 30, [12, 12], EASY]]));
    expect(rec(DIP, 45).kg).toBe(30);
    expect(rec(DIP, 85, 'grea').kg).toBe(30);
    log(rows(DIP, [[40, 30, [10, 10], FINE]]));
    expect(rec(DIP)).toMatchObject({ kg: 35, status: 'RETURN DELOAD' });
  });

  it('after a set: failed or hard = more help, easy = less, fine = the same', () => {
    expect(next(10, 5)).toMatchObject({ dir: 'down', newKg: 35 });
    expect(next(FINE, 4)).toMatchObject({ dir: 'down', newKg: 35 });
    expect(next(EASY, 8)).toMatchObject({ dir: 'up', newKg: 25 });
    expect(next(FINE, 8).adjust).toBe(false);
    expect(next(EASY, 8, { recKg: 10, loggedKg: 10 })).toMatchObject({ newKg: 10, newReps: 9 });
    expect(next(FINE, 8, { loggedKg: 40 })).toMatchObject({ newKg: 40 });
  });

  it('more help is never a record; more reps on a help he already used is', () => {
    const prior = [{ ex: DIP, w: 40, reps: 10 }, { ex: DIP, w: 30, reps: 8 }];
    expect(detectPR(DIP, { w: 50, reps: 8 }, prior)).toBeNull();
    expect(detectPR(DIP, { w: 50, reps: 15 }, prior)).toBeNull();
    expect(detectPR(DIP, { w: 40, reps: 12 }, prior)).toMatchObject({ type: 'reps', kg: 40, reps: 12 });
    expect(detectPR(DIP, { w: 40, reps: 10 }, prior)).toBeNull();
    // 30 x 11 already done: 40 x 11 with more help adds nothing.
    expect(detectPR(DIP, { w: 40, reps: 11 }, [...prior, { ex: DIP, w: 30, reps: 11 }])).toBeNull();
  });

  it('the help is no strength: no e1RM, no transfer to a sibling, no group strength, no trend', () => {
    const own = rows(DIP, [[3, 100, [10, 10], FINE], [10, 110, [10, 10], FINE], [17, 120, [10, 10], FINE]]);
    log(own);
    expect(DP._bestE1RM(DIP, 8)).toBe(0);
    expect(DP.e1RMForSet(100, 10, FINE, DIP)).toBeNull();
    expect(DP.coldStartTransfer('Decline Chest Press Machine', 8)).toBeNull();
    expect(DP.coldStartTransfer(DIP, 8)).toBeNull();
    expect(compute1RMByGroup(own).size).toBe(0);
    expect(detectStagnation(DIP, own).stagnationWeeks).toBe(0);
    expect(sessionPoint(own.slice(0, 2))).toBeNull();
    expect(loadOf(DIP, 40)).toBe(0);
    expect(loadOf('Lat Pulldown', 40)).toBe(40);
  });

  it('knows the assisted lifts, by their old Romanian names too, and only those', () => {
    for (const n of [DIP, BAND, 'Band-Assisted Dip', 'Chin-Up Assisted Machine', 'Tractiuni asistate cu banda']) expect(isAssisted(n)).toBe(true);
    // A dumbbell in the hand is load, even with support.
    for (const n of ['Dip', 'Pull-up', 'Lat Pulldown', 'DB Pistol Squat Assisted', undefined]) expect(isAssisted(n)).toBe(false);
  });

  it('flag OFF: the help is read as load', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_assisted_lifts_v1: false }));
    log(rows(DIP, [[3, 30, [12, 12, 12], EASY], [7, 30, [11, 11], FINE]]));
    expect(rec(DIP).kg).toBeGreaterThan(30);
    expect(detectPR(DIP, { w: 50, reps: 8 }, [{ ex: DIP, w: 40, reps: 10 }])).toMatchObject({ type: 'weight' });
  });
});
