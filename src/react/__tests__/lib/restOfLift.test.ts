// The evening half of one lift, by the shape the morning planned for it.
import { describe, it, expect, beforeEach } from 'vitest';
import { restOfLift } from '../../lib/restOfLift';
import { DB } from '../../../db.js';
import type { PlannedExercise } from '../../lib/engineWrappers';

const EVENING = new Date(2026, 11, 7, 18, 30);
const at = (h: number, daysAgo = 0) => new Date(2026, 11, 7 - daysAgo, h).getTime();
type Row = Record<string, unknown>;
const rows = (ex: string, ts: number, sets: Array<[number, number, number, Row?]>) => sets.map(([w, reps, rpe, more], i) => (
  { ex, w, kg: w, rk: w, reps: String(reps), rpe, set: i + 1, sets: 1, ts: ts + i * 180000, session: ts, ...more })).reverse();
const card = (ex: string, kg: number, reps: number, more: Partial<PlannedExercise> = {}) => (sets: number): PlannedExercise =>
  ({ id: 'x-0', name: ex, engineName: ex, sets, targetKg: kg, targetReps: reps, restSec: 120, ...more }) as PlannedExercise;
const rest = (ex: string, owed: number, plan: (sets: number, before: number) => PlannedExercise) => {
  const r = restOfLift(ex, owed, EVENING, plan);
  return r && { sets: r.sets, kg: r.targetKg, reps: r.targetReps, shaped: !!(r.setTargets || r.openKg) };
};

describe('restOfLift', () => {
  beforeEach(() => localStorage.clear());
  const LIFT = 'Lat Pulldown';
  const before = rows(LIFT, at(9, 4), [[70, 8, 7.5], [70, 8, 7.5], [70, 8, 7.5]]);

  it('a lift he did not touch today is planned as usual', () => {
    DB.set('logs', [...rows('Leg Press', at(9), [[150, 10, 7.5]]), ...before]);
    expect(rest(LIFT, 3, card(LIFT, 75, 8))).toBeNull();
  });

  it('is planned from what the morning knew, and leaves the log as it was', () => {
    DB.set('logs', [...rows(LIFT, at(9), [[75, 8, 7.5]]), ...before]);
    const stored = localStorage.getItem('logs');
    let seen: unknown[] = [];
    rest(LIFT, 2, (sets) => { seen = DB.get<unknown[]>('logs') ?? []; expect(sets).toBe(3); return card(LIFT, 75, 8)(sets); });
    expect(seen).toHaveLength(3);
    expect(localStorage.getItem('logs')).toBe(stored);
    expect(DB.get<unknown[]>('logs')).toHaveLength(4);
  });

  it('only the opener done: the working load comes next, unless the opener was hard', () => {
    const plan = card(LIFT, 75, 8, { openKg: 60, openReps: 10 });
    DB.set('logs', [...rows(LIFT, at(9), [[60, 10, 7.5]]), ...before]);
    expect(rest(LIFT, 2, plan)).toEqual({ sets: 2, kg: 75, reps: 8, shaped: false });
    DB.set('logs', [...rows(LIFT, at(9), [[60, 10, 8.5]]), ...before]);
    expect(rest(LIFT, 2, plan)!.kg).toBeLessThan(60);
  });

  it('a planned back-off comes down', () => {
    DB.set('logs', [...rows(LIFT, at(9), [[75, 8, 7.5], [75, 8, 7.5]]), ...before]);
    const plan = card(LIFT, 75, 8, { setTargets: [{ kg: 75, reps: 8 }, { kg: 75, reps: 8 }, { kg: 65, reps: 10 }] });
    expect(rest(LIFT, 1, plan)).toEqual({ sets: 1, kg: 65, reps: 10, shaped: false });
  });

  it('a deload day keeps the plan load: the screen takes the deload off it', () => {
    DB.set('logs', [...rows(LIFT, at(9), [[60, 8, 6.5, { dl: true }]]), ...before]);
    expect(rest(LIFT, 1, card(LIFT, 70, 8))).toMatchObject({ kg: 70, reps: 8 });
  });

  it('bodyweight: the same reps, fewer after a hard set', () => {
    const plan = card('Push-up', 0, 12, { isBodyweight: true });
    DB.set('logs', rows('Push-up', at(9), [[0, 12, 7.5]]));
    expect(rest('Push-up', 2, plan)).toMatchObject({ kg: 0, reps: 12 });
    DB.set('logs', rows('Push-up', at(9), [[0, 12, 8.5]]));
    expect(rest('Push-up', 2, plan)).toMatchObject({ kg: 0, reps: 11 });
  });

  it('teaches nothing a second time', () => {
    DB.set('logs', [...rows(LIFT, at(9), [[65, 8, 8.5, { rk: 75 }]]), ...before]);
    rest(LIFT, 2, card(LIFT, 75, 8));
    expect(Object.keys(localStorage)).toEqual(['logs']);
  });
});
