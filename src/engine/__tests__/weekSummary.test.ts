import { describe, it, expect } from 'vitest';
import { finishedWeek, weekSummary } from '../weekSummary';
import type { TrendSetRow } from '../progressTrend';

const log = (ex: string, sessions: Array<[string, number, number]>): TrendSetRow[] =>
  sessions.flatMap(([date, w, reps]) => [0, 1].map(() => ({ ex, w, reps, date, session: Date.parse(date) })));
const SUNDAY = '2026-12-20';

describe('finishedWeek', () => {
  it('is this week on a Sunday and the previous one on the other days', () => {
    expect(finishedWeek(SUNDAY)).toEqual({ from: '2026-12-14', to: SUNDAY });
    expect(finishedWeek('2026-12-21')).toEqual({ from: '2026-12-14', to: SUNDAY });
    expect(finishedWeek('2026-12-19')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
  });
});

describe('weekSummary', () => {
  const rows = [
    ...log('Row', [['2026-12-01', 50, 8], ['2026-12-08', 50, 9], ['2026-12-15', 50, 10]]),
    ...log('Press', [['2026-12-01', 60, 8], ['2026-12-08', 60, 8], ['2026-12-15', 60, 8]]),
    ...log('Curl', [['2026-12-01', 20, 10], ['2026-12-08', 20, 10], ['2026-12-17', 17.5, 10]]),
    ...log('New lift', [['2026-12-17', 30, 10]]),
  ];

  it('names a best of 4 weeks, a lift under its usual, and counts the rest', () => {
    expect(weekSummary(rows, SUNDAY)).toEqual({
      from: '2026-12-14', to: SUNDAY, sessions: 2,
      best: [{ ex: 'Row', kg: 50, reps: 10 }], under: [{ ex: 'Curl', kg: 17.5, reps: 10 }], held: 1,
    });
  });

  it('a quiet week says nothing happened, a week off says nothing at all', () => {
    expect(weekSummary(rows.filter((r) => r.ex === 'Press'), SUNDAY)).toMatchObject({ best: [], under: [], held: 1 });
    expect(weekSummary(rows, '2026-12-27')).toBeNull();
  });

  it('does not read sets logged after the week', () => {
    expect(weekSummary([...rows, ...log('Press', [['2026-12-21', 90, 8]])], '2026-12-21')).toEqual(weekSummary(rows, SUNDAY));
  });
});
