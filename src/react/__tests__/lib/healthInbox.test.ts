import { expect, it } from 'vitest';
import { mergeHealthDays } from '../../lib/healthInbox';

const date = '2026-12-16';
const now = new Date(2026, 11, 17, 0, 1);
const rows = { [date]: { kg: 77, kcal: 1990 } };

it('imports only completed local days, once, without inventing a zero', () => {
  const first = mergeHealthDays({
    ...rows, '2026-12-17': { kg: 79 }, '2026-12-18': { kcal: 300 },
    '2026-02-31': { kg: 80 }, '2026-12-15': { kcal: 0, kg: '77' },
  }, [], [], now);
  expect(first.weightLog).toMatchObject([{ date, kg: 77 }]);
  expect(first.dailyLog).toMatchObject([{ dateISO: date, kcal: 1990, protein: null }]);
  const again = mergeHealthDays(rows, first.weightLog, first.dailyLog, now);
  expect(again.weightLog).toBe(first.weightLog);
  expect(again.dailyLog).toBe(first.dailyLog);
});

it('keeps manual entries, clears and protein timestamps', () => {
  const meal = { dateISO: date, kcal: null, protein: 123, proteinTs: 22, ts: 22, kcalTs: 0 };
  const weights = [{ date, ts: 23, kg: 78 }];
  const merged = mergeHealthDays(rows, weights, [meal], now);
  expect(merged.weightLog).toBe(weights);
  expect(merged.dailyLog[0]).toMatchObject({ kcal: 1990, protein: 123, proteinTs: 22 });
  for (const kcal of [null, 1800]) {
    const manual = [{ ...meal, kcal, kcalTs: 42 }];
    expect(mergeHealthDays(rows, [], manual, now).dailyLog).toBe(manual);
  }
});
