import { describe, it, expect } from 'vitest';
import { liftTrends } from '../progressTrend';
import type { TrendSetRow } from '../progressTrend';

/** One session per entry: [date, [[kg, reps], ...]]. */
function log(ex: string, sessions: Array<[string, Array<[number, number]>]>): TrendSetRow[] {
  return sessions.flatMap(([date, sets], i) => sets.map(([w, reps]) => ({ ex, w, reps, date, session: Date.parse(date) + i })));
}
const DAY = '2026-12-20';

describe('liftTrends', () => {
  it('a session is its top set (not the back-off); a calibration probe is no set (audit 12-21)', () => {
    // Founder's Lat Pulldown: top 52 x 7 every session, back-offs at 45.
    const rows = log('Lat Pulldown', [['2026-11-06', [[52, 8], [52, 7]]], ['2026-12-12', [[45, 10], [52, 7], [52, 7]]], ['2026-12-14', [[52, 7], [45, 9]]], ['2026-12-17', [[45, 10], [45, 10], [52, 7]]]]);
    expect(liftTrends(rows, DAY)[0]).toMatchObject({ status: 'holding', to: { kg: 52, reps: 7 } });
    const cal = [...rows, { ex: 'Lat Pulldown', w: 100, reps: 1, date: '2026-11-06', session: Date.parse('2026-11-06'), calibration: true }];
    expect(liftTrends(cal, DAY)[0]!.from).toEqual({ kg: 52, reps: 8 });
  });

  it('reps gained at one load count as up, shown as the real kg x reps', () => {
    const rows = log('Row', [['2026-11-01', [[50, 8], [50, 8]]], ['2026-11-08', [[50, 9], [50, 9]]], ['2026-12-01', [[50, 10], [50, 10]]], ['2026-12-15', [[50, 11], [50, 11]]]]);
    const [t] = liftTrends(rows, DAY);
    expect(t).toMatchObject({ ex: 'Row', status: 'up', from: { kg: 50, reps: 9 }, to: { kg: 50, reps: 11 }, sessions: 4 });
  });

  it('a small wobble holds, a real drop is down with the weeks since the best', () => {
    const hold = log('Press', [['2026-11-01', [[60, 8], [60, 8]]], ['2026-11-08', [[60, 8], [60, 8]]], ['2026-12-01', [[60, 8], [60, 7]]], ['2026-12-15', [[60, 8], [60, 8]]]]);
    expect(liftTrends(hold, DAY)[0]!.status).toBe('holding');
    const drop = log('Press', [['2026-11-01', [[60, 10], [60, 10]]], ['2026-11-08', [[60, 9], [60, 9]]], ['2026-12-01', [[55, 8], [55, 8]]], ['2026-12-15', [[55, 8], [55, 8]]]]);
    expect(liftTrends(drop, DAY)[0]).toMatchObject({ status: 'down', sinceBestWeeks: 6 });
  });

  it('one typo set cannot make a peak, a lone set is not a session, old rows fall out', () => {
    const rows = log('Curl', [
      ['2026-09-01', [[20, 10], [20, 10]]],
      ['2026-11-01', [[12, 10], [120, 10]]],
      ['2026-11-08', [[12, 10], [12, 10]]],
      ['2026-11-20', [[30, 10]]],
      ['2026-12-01', [[12, 10], [12, 10]]],
      ['2026-12-15', [[12, 10], [12, 10]]],
    ]);
    expect(liftTrends(rows, DAY)[0]).toMatchObject({ status: 'holding', from: { kg: 12 }, to: { kg: 12 }, sessions: 4 });
  });

  it('fewer than 4 sessions shows nothing; at most 6 lifts, the most trained first', () => {
    expect(liftTrends(log('Row', [['2026-12-01', [[50, 8], [50, 8]]], ['2026-12-08', [[50, 8], [50, 8]]], ['2026-12-15', [[50, 8], [50, 8]]]]), DAY)).toEqual([]);
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].flatMap((ex, i) =>
      log(ex, Array.from({ length: 4 + i }, (_, k) => [`2026-11-${String(1 + k * 3).padStart(2, '0')}`, [[40, 8], [40, 8]]] as [string, Array<[number, number]>])));
    expect(liftTrends(many, DAY).map((l) => l.ex)).toEqual(['G', 'F', 'E', 'D', 'C', 'B']);
  });
});
