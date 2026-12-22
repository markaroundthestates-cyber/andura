import { describe, it, expect, beforeEach } from 'vitest';
import { directGluteNeed, gluteShare, withGluteCredit } from '../gluteCredit.js';
import { setsByWeekday } from '../weeklyMevFloor.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';

const row = (name, sets) => ({ name, sets });

describe('dp_glute_squat_credit_v1', () => {
  beforeEach(() => localStorage.clear());

  it('5 squat + 4 RDL sets leave 3 direct glute sets of the 6', () => {
    const day = [row('Barbell Back Squat (High Bar)', 5), row('Romanian Deadlift', 4), row('Leg Extension', 3)];
    expect(directGluteNeed(6, day)).toBe(3);
    expect(withGluteCredit({ fese: 6, 'picioare-quads': 8, 'picioare-hamstrings': 6 }, day))
      .toEqual({ fese: 3, 'picioare-quads': 8, 'picioare-hamstrings': 6 });
  });

  it('counts squats, lunges and hinges; not leg press, curls or a direct glute lift', () => {
    for (const n of ['Barbell Back Squat (High Bar)', 'Smith Machine Squat', 'Bulgarian Split Squat', 'Walking Lunge',
      'Romanian Deadlift', 'DB Romanian Deadlift', 'Trap Bar Deadlift']) expect(gluteShare(n), n).toBe(0.5);
    for (const n of ['Leg Press', 'Leg Extension', 'Leg Curl', 'Glute-Ham Raise', 'Hip Thrust', 'Bodyweight Squat', 'Lat Pulldown']) {
      expect(gluteShare(n), n).toBe(0);
    }
  });

  it('at least half stays direct, a small dose counts for what it is', () => {
    expect(directGluteNeed(6, [row('Hack Squat Machine', 5), row('Romanian Deadlift', 5), row('Walking Lunge', 4)])).toBe(3);
    expect(directGluteNeed(6, [row('Goblet Squat', 3)])).toBe(5);
    expect(directGluteNeed(2, [row('Romanian Deadlift', 4)])).toBe(1);
  });

  it('a week already logged credits its squats on the day they were done', () => {
    const at = (h) => new Date(2026, 11, 21, 10, h).getTime();
    const rows = [...Array(4)].map((_, i) => ({ ex: 'Smith Machine Squat', ts: at(i) })).concat([{ ex: 'Hip Thrust', ts: at(9) }]);
    const groupOf = (n) => getExerciseMetadata(n)?.muscle_target_primary;
    const thursday = new Date(2026, 11, 24, 10);
    expect(setsByWeekday(rows, thursday, 3, groupOf, gluteShare)[0]).toEqual({ 'picioare-quads': 4, fese: 3 });
    expect(setsByWeekday(rows, thursday, 3, groupOf)[0]).toEqual({ 'picioare-quads': 4, fese: 1 });
  });

  it('no squat or hinge today, or the flag off → the same needs object', () => {
    const needs = { fese: 6, gambe: 4 };
    expect(withGluteCredit(needs, [row('Leg Press', 4), row('Leg Curl', 4)])).toBe(needs);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_glute_squat_credit_v1: false }));
    expect(withGluteCredit(needs, [row('Barbell Back Squat (High Bar)', 5)])).toBe(needs);
  });
});
