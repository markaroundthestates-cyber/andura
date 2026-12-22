import { describe, it, expect } from 'vitest';
import { trendTrack } from '../trendTrack';
import type { TrendSetRow } from '../progressTrend';

const DAY = 86_400_000;
const START = Date.parse('2026-06-01');
/** One session a week for each lift, load given by week. */
function weekly(lifts: string[], weeks: number, kg: (week: number) => number): TrendSetRow[] {
  return lifts.flatMap((ex) => Array.from({ length: weeks }, (_, w) => w).flatMap((w) => [8, 8].map((reps) => {
    const at = START + (w * 7 + 2) * DAY;
    return { ex, w: kg(w), reps, session: at, date: new Date(at).toISOString().slice(0, 10) };
  })));
}
const TODAY = '2026-12-14';

describe('trendTrack', () => {
  it('no answer on a short log', () => {
    expect(trendTrack(weekly(['A'], 8, () => 50), '2026-08-01').predictive).toBeNull();
    expect(trendTrack([], TODAY)).toMatchObject({ entries: [], predictive: null });
  });

  it('a verdict that only ties a constant answer is not predictive', () => {
    const t = trendTrack(weekly(['A', 'B', 'C'], 26, (w) => 50 + w), TODAY);
    expect(t.hit).toEqual({ verdict: 1, last4: 1, bestConstant: 1 });
    expect(t.predictive).toBe(false);
  });

  it('a lift that swings makes the verdict wrong, and it says so', () => {
    const t = trendTrack(weekly(['A', 'B', 'C', 'D'], 26, (w) => (Math.floor(w / 4) % 2 ? 60 : 50)), TODAY);
    expect(t.entries.length).toBeGreaterThanOrEqual(40);
    expect(t.hit.verdict).toBeLessThan(t.hit.bestConstant);
    expect(t.predictive).toBe(false);
  });

  it('the verdict of a Monday does not change when later sets arrive', () => {
    const rows = weekly(['A'], 26, (w) => 50 + (w % 5));
    const early = trendTrack(rows.filter((r) => r.date! <= '2026-10-01'), '2026-10-01').entries;
    const late = trendTrack([...rows, ...rows.map((r) => ({ ...r, w: 200, date: '2026-12-13', session: 1 }))], TODAY).entries;
    expect(early.length).toBeGreaterThan(0);
    expect(late.slice(0, early.length)).toEqual(early);
  });
});
