// "Muta la alt exercitiu" — one button, then today's other lifts.

import type { JSX } from 'react';
import { useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { TodayLift } from '../../lib/lateSet';
import { t } from '../../../i18n/index.js';

interface Props {
  targets: readonly TodayLift[];
  onMove: (to: TodayLift) => void;
  startOpen?: boolean;
}

export function MoveSetControl({ targets, onMove, startOpen = false }: Props): JSX.Element | null {
  const [open, setOpen] = useState(startOpen);
  if (targets.length === 0) return null;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="set-move-cta"
        className="press-feedback w-full min-h-[48px] text-sm font-semibold text-ink flex items-center justify-center gap-2"
      >
        <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
        {t('workout.moveSet.cta')}
      </button>
    );
  }
  return (
    <div className="w-full flex flex-col gap-2" data-testid="set-move-targets">
      <p className="text-sm text-ink2">{t('workout.moveSet.to')}</p>
      {targets.map((to) => (
        <button
          key={to.engineName}
          type="button"
          onClick={() => onMove(to)}
          data-testid={`set-move-to-${to.engineName}`}
          className="w-full min-h-[48px] px-4 text-left bg-paper2 text-ink border border-line rounded-xl text-base font-semibold"
        >
          {to.name}
        </button>
      ))}
    </div>
  );
}
