import { describe, it, expect } from 'vitest';
import { absGateOpen, absSessionsBefore, absDirectToday, absDaysAhead } from '../absDirect.js';

const H = 3600000;
const meta = (name) => ({ muscle_target_primary: /crunch|leg raise/i.test(name) ? 'core' : 'spate' });

describe('absGateOpen — the deficit decides, with hysteresis', () => {
  it('no energy signal / maintenance / bulk → open', () => {
    expect(absGateOpen(null, false)).toBe(true);
    expect(absGateOpen({ phase: 'MAINTENANCE', severity: 0 }, false)).toBe(true);
    expect(absGateOpen({ phase: 'BULK', severity: 0.12 }, false)).toBe(true);
  });

  it('his cut (~40% deficit) → closed', () => {
    expect(absGateOpen({ phase: 'CUT', severity: 0.4 }, true)).toBe(false);
  });

  it('a near-maintenance cut (reverse) → open', () => {
    expect(absGateOpen({ phase: 'CUT', severity: 0.03 }, false)).toBe(true);
  });

  it('between 5% and 10% it keeps the last state (no flapping)', () => {
    expect(absGateOpen({ phase: 'CUT', severity: 0.07 }, true)).toBe(true);
    expect(absGateOpen({ phase: 'CUT', severity: 0.07 }, false)).toBe(false);
  });
});

describe('absSessionsBefore', () => {
  const week = Date.parse('2026-12-14T00:00:00Z');
  const sessions = [
    { ts: week - 50 * H, exercises: [{ exerciseName: 'Cable Crunch Kneeling', sets: [{}, {}] }] },
    { ts: week + 30 * H, exercises: [{ exerciseName: 'Lat Pulldown', sets: [{}] }, { exerciseName: 'Hanging Leg Raise', sets: [{}] }] },
    { ts: week + 80 * H, exercises: [{ exerciseName: 'Cable Crunch Kneeling', sets: [] }] },
    { ts: week + 100 * H, exercises: [{ exerciseName: 'Cable Crunch Kneeling', sets: [{}] }] },
  ];

  it('counts this week before today and finds the last ab session', () => {
    const r = absSessionsBefore(sessions, week, week + 96 * H, meta);
    expect(r).toEqual({ count: 1, lastTs: week + 30 * H });
  });

  it('a logged-but-empty ab exercise does not count', () => {
    expect(absSessionsBefore(sessions, week, week + 90 * H, meta).count).toBe(1);
  });
});

describe('absDirectToday', () => {
  const now = Date.parse('2026-12-17T07:00:00Z');

  it('a 4-day week wants 2 ab sessions of 3 sets', () => {
    expect(absDirectToday({ daysPerWeek: 4, count: 0, lastTs: null, nowMs: now })).toEqual({ sets: 3, days: 2 });
    expect(absDirectToday({ daysPerWeek: 4, count: 2, lastTs: null, nowMs: now })).toBeNull();
  });

  it('a 5-day week wants 3 ab sessions of 2 sets', () => {
    expect(absDirectToday({ daysPerWeek: 5, count: 2, lastTs: now - 72 * H, nowMs: now })).toEqual({ sets: 2, days: 3 });
  });

  it('never the day after an ab session', () => {
    expect(absDirectToday({ daysPerWeek: 5, count: 1, lastTs: now - 24 * H, nowMs: now })).toBeNull();
  });
});

describe('absDaysAhead', () => {
  const nowMs = new Date('2026-10-05T10:00:00').getTime();
  const week = { days: [0, 1, 3, 4], daysPerWeek: 4, today: 0, nowMs };

  it('every day of a 4-day week is composed with abs: two of them stay, never back to back', () => {
    expect(absDaysAhead({ ...week, count: 0, lastTs: null })).toEqual([0, 3]);
  });

  it('abs done this morning: Tuesday is too soon, one day is left', () => {
    expect(absDaysAhead({ ...week, days: [1, 3, 4], count: 1, lastTs: nowMs })).toEqual([3]);
    expect(absDaysAhead({ ...week, days: [1, 3, 4], count: 2, lastTs: nowMs })).toEqual([]);
  });
});
