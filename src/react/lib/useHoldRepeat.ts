// Holding +/- (hold_repeat_v1): the same step again and again, until there is none left.

import { useCallback, useEffect, useRef } from 'react';
import { isEnabled } from '../../util/featureFlags.js';

/** Held this long, it starts. */
export const HOLD_AFTER_MS = 400;
const EVERY_MS = 130;

/** `more`: the next step leads somewhere. Both are read anew at every step. */
export function useHoldRepeat(step: () => void, more: () => boolean): { start: () => void; stop: () => void } {
  const now = useRef({ step, more });
  now.current = { step, more };
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const stop = useCallback((): void => {
    clearInterval(timer.current);
    timer.current = undefined;
  }, []);
  const start = useCallback((): void => {
    if (!isEnabled('hold_repeat_v1')) return;
    const go = (): void => {
      if (now.current.more()) now.current.step();
      else stop();
    };
    stop();
    timer.current = setInterval(go, EVERY_MS);
    go();
  }, [stop]);
  useEffect(() => stop, [stop]);
  return { start, stop };
}
