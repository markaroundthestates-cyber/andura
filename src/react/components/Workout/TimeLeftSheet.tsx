// "Plec in cateva minute" — how many minutes are left, what stays, what is given up.
// Shell and focus handling as in the sister sheets (MissingEquipmentConfirmSheet).

import type { JSX } from 'react';
import { useEffect, useRef } from 'react';
import { TIME_LEFT_CHOICES } from '../../lib/timeLeft';
import { timeLeftLines, type TimeLeftSheetState } from '../../routes/screens/antrenor/workout/useTimeLeft';
import { t } from '../../../i18n/index.js';

export function TimeLeftSheet({ sheet }: { sheet: TimeLeftSheetState }): JSX.Element | null {
  const { open, minutes, choose, plan, cut, close, apply, undo } = sheet;
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const buttons = (): HTMLButtonElement[] => [...(boxRef.current?.querySelectorAll('button') ?? [])];
    buttons()[0]?.focus();
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      const all = buttons();
      const first = all[0];
      const last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus();
    };
  }, [open, close]);

  if (!open) return null;
  return (
    <div
      className="animate-fade-in fixed inset-0 bg-overlaySoft flex items-end justify-center z-50"
      data-testid="time-left-backdrop"
      onClick={close}
    >
      <div
        ref={boxRef}
        className="animate-slide-up bg-paper rounded-t-2xl pt-4 px-6 pb-6 w-full max-w-md max-h-[85vh] overflow-y-auto"
        data-testid="time-left-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="time-left-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="time-left-title" className="text-base font-bold text-ink mb-3">
          {t('workout.timeLeft.title')}
        </h2>
        <div className="flex gap-2 mb-4">
          {TIME_LEFT_CHOICES.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={minutes === n}
              onClick={() => choose(n)}
              data-testid={`time-left-${n}`}
              className={`flex-1 min-h-[48px] rounded-xl border text-base font-semibold ${minutes === n ? 'bg-ink text-paper border-ink dark:bg-brick dark:border-brick' : 'bg-paper2 text-ink border-line'}`}
            >
              {t('workout.timeLeft.choice', { n })}
            </button>
          ))}
        </div>
        {plan && (
          <div data-testid="time-left-preview" aria-live="polite" className="mb-4 space-y-2">
            {timeLeftLines(plan).map((line) => (
              <p key={line} className="text-sm text-ink">{line}</p>
            ))}
            {plan.changed && <p className="text-xs text-ink2">{t('workout.timeLeft.comesBack')}</p>}
          </div>
        )}
        {plan?.changed && (
          <button
            type="button"
            onClick={apply}
            data-testid="time-left-apply"
            className="w-full min-h-[48px] bg-ink text-paper dark:bg-brick rounded-xl text-base font-semibold mb-2 transition-transform active:scale-[.97]"
          >
            {t('workout.timeLeft.apply')}
          </button>
        )}
        {cut && (
          <button
            type="button"
            onClick={undo}
            data-testid="time-left-undo"
            className="w-full min-h-[48px] bg-paper2 text-ink border border-line rounded-xl text-base font-semibold mb-2"
          >
            {t('workout.timeLeft.undo')}
          </button>
        )}
        <button
          type="button"
          onClick={close}
          data-testid="time-left-close"
          className="w-full min-h-[48px] text-ink2 text-sm"
        >
          {t('workout.timeLeft.back')}
        </button>
      </div>
    </div>
  );
}
