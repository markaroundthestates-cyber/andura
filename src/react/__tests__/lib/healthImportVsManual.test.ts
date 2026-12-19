// A value typed by hand that day (on the PWA, before noon) against an import this phone
// made before it had read the cloud: the typed one must survive the merge on both sides.
import { expect, it } from 'vitest';
import { mergeHealthDays } from '../../lib/healthInbox';
import type { NutritionDailyEntry } from '../../stores/nutritionStore';
import { mergeArrayNewest, mergeDailyFields } from '../../lib/storeMerge';

const date = '2026-12-16';
const now = new Date(2026, 11, 17, 8, 0);
const typedAt = new Date(2026, 11, 16, 7, 30).getTime();

it('a manual weight and kcal typed in the morning beat the import of that day', () => {
  const imp = mergeHealthDays({ [date]: { kg: 79, kcal: 900 } }, [], [], now);
  const w = [{ date, kg: 77.4, ts: typedAt }];
  const m: NutritionDailyEntry[] = [{ dateISO: date, kcal: 1800, protein: null, ts: typedAt, kcalTs: typedAt, proteinTs: 0 }];
  const fresh = (e: { editedAt?: number; ts: number }): number => e.editedAt ?? e.ts;
  expect(mergeArrayNewest(imp.weightLog, w, 'date', fresh)[0]?.kg).toBe(77.4);
  expect(mergeArrayNewest(w, imp.weightLog, 'date', fresh)[0]?.kg).toBe(77.4);
  expect(mergeDailyFields(imp.dailyLog, m)[0]?.kcal).toBe(1800);
  expect(mergeDailyFields(m, imp.dailyLog)[0]?.kcal).toBe(1800);
});
