// ══ DELETE SET — the "Sterge setul" action of the set-edit surface ═══════════
// Live workout and Istoric. Same two-tap inline confirm as deleting a session. A set
// with nothing to correct inline (seconds, bodyweight) opens straight on the question.

import type { JSX } from 'react';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { t } from '../../i18n/index.js';

interface DeleteSetControlProps {
  /** 1-based set number, for the copy. */
  n: number;
  /** The only set of a saved session: deleting it deletes the session. */
  lastOfSession?: boolean;
  startAsking?: boolean;
  onDelete: () => void;
  onKeep?: () => void;
}

export function DeleteSetControl({ n, lastOfSession = false, startAsking = false, onDelete, onKeep }: DeleteSetControlProps): JSX.Element {
  const [asking, setAsking] = useState(startAsking);
  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        aria-label={t('setDelete.ctaAria', { n })}
        data-testid="set-delete-cta"
        className="press-feedback w-full min-h-[44px] text-xs font-semibold text-brickdark flex items-center justify-center gap-2"
      >
        <Trash2 className="w-4 h-4" aria-hidden="true" />
        {t('setDelete.cta')}
      </button>
    );
  }
  return (
    <div className="w-full flex flex-col gap-2">
      <p className="text-sm text-ink text-center" data-testid="set-delete-question">
        {lastOfSession ? t('setDelete.lastSetQuestion') : t('setDelete.question', { n })}
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => { setAsking(false); onKeep?.(); }}
          data-testid="set-delete-keep"
          className="btn-secondary-lift flex-1 min-h-[44px] px-4 bg-paper2 border border-lineStrong text-ink rounded-xl text-sm font-semibold"
        >
          {t('setDelete.no')}
        </button>
        <button
          type="button"
          onClick={onDelete}
          data-testid="set-delete-accept"
          className="press-feedback flex-1 min-h-[44px] px-4 bg-brick text-paper rounded-xl text-sm font-semibold flex items-center justify-center gap-2"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          {t('setDelete.yes')}
        </button>
      </div>
    </div>
  );
}
