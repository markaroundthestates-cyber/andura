// "Am uitat un set" — kg, reps and how it felt; the rating adds the set to the lift named on top.
// Shell and focus handling as in the sister sheets (TimeLeftSheet).

import type { JSX } from 'react';
import { useEffect, useRef } from 'react';
import { SetLogInput } from './SetLogInput';
import { SetRatingButtons } from './SetRatingButtons';
import { isAssisted } from '../../../engine/dp/assistedLift.js';
import { isPerHandLoad } from '../../lib/exerciseDisplay';
import type { LateSetSheetState } from '../../routes/screens/antrenor/workout/useLateSet';
import { t } from '../../../i18n/index.js';

export function LateSetSheet({ sheet }: { sheet: LateSetSheetState }): JSX.Element | null {
  const { open, lift, others, choose, numbers, change, kgStep, error, add, close } = sheet;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const stops = (): HTMLElement[] => [...(boxRef.current?.querySelectorAll<HTMLElement>('button, input') ?? [])];
    boxRef.current?.focus();
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const all = stops();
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
  }, [open]);

  if (!lift) return null;
  return (
    <div
      className="animate-fade-in fixed inset-0 bg-overlaySoft flex items-end justify-center z-50"
      data-testid="late-set-backdrop"
      onClick={close}
    >
      <div
        ref={boxRef}
        tabIndex={-1}
        className="animate-slide-up bg-paper rounded-t-2xl pt-4 px-4 pb-6 w-full max-w-md max-h-[85vh] overflow-y-auto outline-none"
        data-testid="late-set-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="late-set-lift"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm text-ink2">{t('workout.lateSet.title')}</p>
        <h2 id="late-set-lift" data-testid="late-set-lift" className="text-lg font-bold text-ink mb-3">{lift.name}</h2>
        <SetLogInput
          key={lift.engineName}
          mode="editable"
          kg={numbers.kg}
          reps={numbers.reps}
          durationSec={numbers.durationSec}
          onKgChange={(kg) => change({ kg })}
          onRepsChange={(reps) => change({ reps })}
          onDurationChange={(durationSec) => change({ durationSec })}
          metricType={lift.metricType}
          isBodyweight={lift.isBodyweight}
          perHandLoad={isPerHandLoad(lift.engineName)}
          assisted={isAssisted(lift.engineName)}
          {...(lift.isBodyweight ? {} : { kgStep })}
        />
        {error !== null && <p role="alert" data-testid="late-set-error" className="text-sm text-danger mb-2">{error}</p>}
        <SetRatingButtons onRate={add} />
        {others.length > 0 && <p className="text-sm text-ink2 mt-4">{t('workout.lateSet.other')}</p>}
        {others.map((o) => (
          <button
            key={o.engineName}
            type="button"
            onClick={() => choose(o)}
            data-testid={`late-set-other-${o.engineName}`}
            className="w-full min-h-[48px] mt-2 px-4 text-left bg-paper2 text-ink border border-line rounded-xl text-base font-semibold"
          >
            {o.name}
          </button>
        ))}
        <button type="button" onClick={close} data-testid="late-set-close" className="w-full min-h-[48px] mt-2 text-ink2 text-sm">
          {t('workout.timeLeft.back')}
        </button>
      </div>
    </div>
  );
}
