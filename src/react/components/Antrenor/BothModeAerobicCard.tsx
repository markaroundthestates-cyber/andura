// ══ BOTH-MODE AEROBIC CARD — aerobic logging inside the gym Coach ═════════
//
// Rendered on the Antrenor tab when onboarding.trainingType === 'both': the gym
// experience stays fully intact above, and this card adds the ability to log an
// aerobic class too. It shows "Clase saptamana asta" (count only: in this
// mode the onboarding frequency is the GYM days) + a CTA that opens the SAME class logger as the aerobic-only
// dashboard (reused, not duplicated).

import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Plus, HeartPulse } from 'lucide-react';
import { Kicker } from '../pulse/Kicker';
import { ClassLogger, TodayClassList } from './AerobicCoach';
import { useAerobicStore, countClassesThisWeek, aerobicTodayIso } from '../../stores/aerobicStore';
import { t } from '../../../i18n/index.js';

function todayIso(): string {
  return aerobicTodayIso();
}

export function BothModeAerobicCard(): JSX.Element {
  const sessions = useAerobicStore((s) => s.sessions);
  const [loggerOpen, setLoggerOpen] = useState(false);
  // Day a class is logged for — defaults to today, the picker can backdate it
  // (backward logging, decision #45). The day's list mirrors it.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // null = today: a screen left open past midnight follows the new day.
  const dateISO = selectedDate ?? todayIso();
  // SC 2.4.3 — restore focus to the trigger CTA when the inline logger closes
  // (the CTA unmounts while open, so re-focus it after it remounts). prevOpen
  // guards the initial render.
  const logCtaRef = useRef<HTMLButtonElement | null>(null);
  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (prevOpenRef.current && !loggerOpen) logCtaRef.current?.focus();
    prevOpenRef.current = loggerOpen;
  }, [loggerOpen]);

  const classesThisWeek = countClassesThisWeek(sessions, new Date());

  return (
    <div
      className="pulse-card pulse-card-tight overflow-hidden p-4 my-4"
      data-testid="both-aerobic-card"
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <HeartPulse className="w-4 h-4" style={{ color: 'var(--aqua-deep)' }} aria-hidden="true" />
          <Kicker color="var(--aqua-ink)">{t('antrenor.aerobic.weekKicker')}</Kicker>
        </div>
        <span className="text-sm font-semibold text-ink" data-testid="both-aerobic-week-val">
          {t(classesThisWeek === 1 ? 'antrenor.aerobic.weekCount_one' : 'antrenor.aerobic.weekCount_other', { count: classesThisWeek })}
        </span>
      </div>

      {loggerOpen ? (
        <ClassLogger
          dateISO={dateISO}
          onDateChange={setSelectedDate}
          onDone={() => setLoggerOpen(false)}
        />
      ) : (
        <button
          ref={logCtaRef}
          type="button"
          onClick={() => {
            // Re-default to today each open — no stale backdate carryover.
            setSelectedDate(null);
            setLoggerOpen(true);
          }}
          data-testid="both-aerobic-log-cta"
          className="btn-secondary-lift press-feedback w-full mt-1 px-4 py-3 bg-paper2 border border-lineStrong text-ink rounded-xl text-sm font-semibold flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {t('antrenor.aerobic.logCta')}
        </button>
      )}

      {/* Logged classes for the selected day — per-entry delete (shared with
          aerobic-only). Mirrors the picker so a backdated log shows in its day. */}
      <div className="mt-3">
        <TodayClassList dateISO={dateISO} />
      </div>
    </div>
  );
}
