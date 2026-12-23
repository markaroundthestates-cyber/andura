// dp_time_per_day_v1 - what the "usual time" setting shows (web + native): one row per training day of
// the week in the calendar, Monday first, and all of it in one short line.

import { t } from '../../i18n/index.js';
import type { UsualMinutes } from '../stores/onboardingStore';
import type { WeekDays } from '../stores/scheduleStore';
import { WEEKDAY_KEYS } from './pickedTime';

export interface UsualRow { dayIdx: number; name: string; min: number | null }

const weekday = (form: 'full' | 'short', dayIdx: number): string => t(`weekdays.${form}.${(dayIdx + 1) % 7}`);

export const minutesLabel = (min: number | null): string =>
  (min === null ? t('energyCheck.timeBudget.noLimit') : t('energyCheck.timeBudget.minutes', { n: min }));

export function usualRows(all: UsualMinutes | null | undefined, days: WeekDays): UsualRow[] {
  return days.flatMap((kind, dayIdx) => (kind === 'training'
    ? [{ dayIdx, name: weekday('full', dayIdx), min: all?.[WEEKDAY_KEYS[dayIdx]!] ?? null }] : []));
}

/** "Mar 45 · Sam 90"; "Fara limita" when no training day has minutes. */
export function usualSummary(rows: ReadonlyArray<UsualRow>): string {
  const set = rows.filter((r) => r.min !== null);
  return set.length === 0 ? minutesLabel(null) : set.map((r) => `${weekday('short', r.dayIdx)} ${r.min}`).join(' · ');
}
