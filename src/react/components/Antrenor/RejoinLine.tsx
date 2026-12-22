// The live session he left, still on: one line on the Coach hub, one tap back in (useRejoin.ts).
import type { JSX } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '../../../i18n/index.js';
import { gotoPath } from '../../lib/navigation';
import { useRejoin } from '../../lib/useRejoin';

export function RejoinLine(): JSX.Element | null {
  const navigate = useNavigate();
  const { left, rejoin } = useRejoin();
  if (!left) return null;
  return (
    <button
      type="button"
      onClick={() => { void rejoin().then((ok) => { if (ok) navigate(gotoPath('workout')); }); }}
      aria-label={t('live.rejoinAria', { name: left.plan.hostName })}
      data-testid="live-rejoin"
      className="w-full min-h-[48px] mb-2 text-left text-sm text-ink2 press-feedback"
    >
      {t('live.stillOn', { name: left.plan.hostName })} · <span className="font-semibold text-brick">{t('live.rejoinCta')}</span>
    </button>
  );
}
