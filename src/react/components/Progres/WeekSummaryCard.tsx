// ══ WEEK SUMMARY CARD — Progres, Intelligence stage B (progres_week_summary_v1) ══
// What the Sunday notification points at. One folded line; the lifts on tap. Reads only.

import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { CalendarCheck, ChevronDown, ChevronUp } from 'lucide-react';
import { readWeekSummary } from '../../lib/weekSummary';
import type { WeekSummaryView } from '../../lib/weekSummary';
import { useWorkoutStore } from '../../stores/workoutStore';
import { t, getCurrentLocale } from '../../../i18n/index.js';

const kg = (n: number): string =>
  n.toLocaleString(getCurrentLocale() === 'ro' ? 'ro-RO' : 'en-US', { maximumFractionDigits: 1, useGrouping: false });

export function WeekSummaryCard(): JSX.Element | null {
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const [view, setView] = useState<WeekSummaryView | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { setView(readWeekSummary()); }, [sessionsHistory]);
  if (!view) return null;

  const quiet = view.best.length === 0 && view.under.length === 0;
  const Chevron = open ? ChevronUp : ChevronDown;
  const lines = [
    ...view.best.map((l) => ({ ...l, key: 'best' })),
    ...view.under.map((l) => ({ ...l, key: view.cut ? 'underCut' : 'under' })),
  ];
  return (
    <section data-testid="week-summary" className="pulse-card pulse-card-tight p-4 mb-4">
      <button
        type="button"
        data-testid="week-summary-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-4 text-left"
      >
        <CalendarCheck className="w-6 h-6 text-brick flex-shrink-0" aria-hidden="true" />
        <span className="flex-1 min-w-0">
          <span className="block text-base font-semibold text-ink">{t('bodyComp.weekSummary.title')}</span>
          <span className="block text-sm text-ink2" data-testid="week-summary-line">
            {quiet
              ? t('bodyComp.weekSummary.quiet', { sessions: view.sessions })
              : t('bodyComp.weekSummary.summary', { sessions: view.sessions, best: view.bestCount, held: view.held, under: view.underCount })}
          </span>
        </span>
        <Chevron className="w-5 h-5 text-ink2 flex-shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <div className="mt-3 space-y-2" data-testid="week-summary-detail">
          {lines.map((l) => (
            <p key={`${l.key}-${l.ex}`} className="text-sm text-ink" data-testid={`week-summary-${l.key}`}>
              {t(`bodyComp.weekSummary.${l.key}`, { lift: l.name, kg: kg(l.kg), reps: l.reps })}
            </p>
          ))}
          {view.held > 0 && (
            <p className="text-sm text-ink2">{t(view.cut ? 'bodyComp.weekSummary.heldCut' : 'bodyComp.weekSummary.held', { held: view.held })}</p>
          )}
          <p className="text-xs text-ink2">{t('bodyComp.weekSummary.note')}</p>
        </div>
      )}
    </section>
  );
}
