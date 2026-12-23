// The clock of a timed set while it runs: the seconds and one big "Stop".

import type { JSX } from 'react';
import { Square } from 'lucide-react';
import { useHoldClock, type HoldTimer } from '../../routes/screens/antrenor/workout/useHoldTimer';
import { t } from '../../../i18n/index.js';

export function HoldClock({ timer }: { timer: HoldTimer }): JSX.Element {
  const { seconds, past } = useHoldClock(timer);
  return (
    <div data-testid="hold-clock" className="text-center">
      <p data-testid="hold-clock-seconds" className={`font-display text-7xl font-bold tabular-nums ${past ? 'text-brickdark' : 'text-ink'}`}>{seconds}</p>
      <p data-testid="hold-clock-label" className="text-sm text-ink2 mt-1 mb-4">{t(past ? 'setLog.hold.held' : 'setLog.hold.left')}</p>
      <button
        type="button"
        onClick={timer.stop}
        data-testid="hold-stop"
        className="btn-primary-lift btn-grad press-feedback w-full flex items-center justify-center gap-2 p-3 rounded-full text-base font-semibold min-h-[48px]"
      >
        <Square className="w-5 h-5" aria-hidden="true" />
        {t('setLog.hold.stop')}
      </button>
    </div>
  );
}
