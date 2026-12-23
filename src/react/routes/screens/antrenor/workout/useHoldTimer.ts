// ══ HOLD TIMER — the clock of a lift measured in seconds (hold_timer_v1) ══════════
// Start, hold, stop: the held seconds go in the field. Only the moment it began is kept, so
// a dark screen or a killed app changes nothing; it belongs to one set of one lift.

import { useCallback, useEffect, useRef, useState } from 'react';
import { DB } from '../../../../../db.js';
import { isEnabled } from '../../../../../util/featureFlags.js';

export const HOLD_TIMER_KEY = 'hold-timer';
const MAX_SEC = 3600;

interface Kept { sessionStart: number; ex: string; setIdx: number; startedAt: number }

export interface HoldTimer {
  /** Null = not running. */
  startedAt: number | null;
  targetSec: number;
  start: () => void;
  stop: () => void;
  /** The target was reached with the clock on the screen. */
  onTarget: () => void;
}

interface Args {
  sessionStart: number | null;
  /** Engine name of the timed lift on the screen; null = a lift with reps, undefined = still loading. */
  ex: string | null | undefined;
  setIdx: number;
  targetSec: number;
  onHeld: (seconds: number) => void;
  /** Buzz once, now. */
  buzz: () => void;
  /** Buzz in `seconds` even with the screen off; null = not any more. */
  buzzIn?: (seconds: number | null) => void;
}

const heldSec = (startedAt: number): number => Math.floor((Date.now() - startedAt) / 1000);

export function useHoldTimer(args: Args): HoldTimer | undefined {
  const { sessionStart, ex, setIdx, targetSec } = args;
  const now = useRef(args);
  now.current = args;
  const [running, setRunning] = useState<Kept | null>(() => DB.get<Kept>(HOLD_TIMER_KEY));

  const drop = useCallback((): void => {
    localStorage.removeItem(HOLD_TIMER_KEY);
    now.current.buzzIn?.(null);
    setRunning(null);
  }, []);

  const mine = running !== null && running.sessionStart === sessionStart && running.ex === ex && running.setIdx === setIdx
    && heldSec(running.startedAt) <= MAX_SEC;
  // Another set, another lift or another workout: that clock is over.
  useEffect(() => {
    if (running !== null && ex !== undefined && !mine) drop();
  }, [running, ex, mine, drop]);

  const start = useCallback((): void => {
    const { sessionStart: at, ex: lift, setIdx: set, targetSec: target, buzzIn } = now.current;
    if (at === null || !lift) return;
    const kept: Kept = { sessionStart: at, ex: lift, setIdx: set, startedAt: Date.now() };
    DB.set(HOLD_TIMER_KEY, kept);
    setRunning(kept);
    buzzIn?.(target);
  }, []);
  const stop = useCallback((): void => {
    if (running === null) return;
    now.current.onHeld(Math.min(MAX_SEC, Math.max(1, heldSec(running.startedAt))));
    drop();
  }, [running, drop]);
  const onTarget = useCallback((): void => now.current.buzz(), []);

  if (!ex || !isEnabled('hold_timer_v1')) return undefined;
  return { startedAt: mine ? running.startedAt : null, targetSec, start, stop, onTarget };
}

/** Seconds for the big number: down to the target, then the whole hold. */
export function useHoldClock({ startedAt, targetSec, onTarget }: Pick<HoldTimer, 'startedAt' | 'targetSec' | 'onTarget'>): { seconds: number; past: boolean } {
  const [, tick] = useState(0);
  useEffect(() => {
    if (startedAt === null) return undefined;
    const interval = setInterval(() => tick((n) => n + 1), 250);
    const left = startedAt + targetSec * 1000 - Date.now();
    const target = left > 0 ? setTimeout(onTarget, left) : undefined;
    return () => {
      clearInterval(interval);
      clearTimeout(target);
    };
  }, [startedAt, targetSec, onTarget]);
  const held = startedAt === null ? 0 : heldSec(startedAt);
  return held < targetSec ? { seconds: targetSec - held, past: false } : { seconds: held, past: true };
}
