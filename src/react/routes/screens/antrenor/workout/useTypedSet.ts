// ══ TYPED SET — the numbers typed for a set, kept until it is logged ══════════════
// The app killed between typing and logging used to come back on the target. The typed
// numbers now come back on the same set of the same lift, in the same workout; nothing is
// ever logged by them. A small key of its own: the workout store is ~0.2 MB per write.

import { useEffect, useRef } from 'react';
import { DB } from '../../../../../db.js';
import { isEnabled } from '../../../../../util/featureFlags.js';

export const TYPED_SET_KEY = 'typed-set';
const SAVE_MS = 300;

export interface TypedNumbers {
  kg: number;
  reps: number;
  durationSec: number;
  /** The load itself was changed, so the coach's next one does not replace it. */
  kgDirty: boolean;
}
interface Kept extends TypedNumbers { sessionStart: number; ex: string; setIdx: number }

interface Args {
  sessionStart: number | null;
  /** Engine name of the lift on the screen; null while the list is loading. */
  ex: string | null;
  setIdx: number;
  /** Changes whenever the screen puts the target back in the fields. */
  seededBy: string;
  typed: TypedNumbers;
  dirty: boolean;
  show: (typed: TypedNumbers) => void;
}

let saving: ReturnType<typeof setTimeout> | undefined;

/** Call after the screen's own effects that fill the fields. Returns: the set was logged. */
export function useTypedSet({ sessionStart, ex, setIdx, seededBy, typed, dirty, show }: Args): () => void {
  const showRef = useRef(show);
  showRef.current = show;

  useEffect(() => {
    if (sessionStart === null || ex === null || !isEnabled('typed_set_kept_v1')) return;
    const kept = DB.get<Kept>(TYPED_SET_KEY);
    if (kept?.sessionStart === sessionStart && kept.ex === ex && kept.setIdx === setIdx) showRef.current(kept);
  }, [sessionStart, ex, setIdx, seededBy]);

  const { kg, reps, durationSec, kgDirty } = typed;
  useEffect(() => {
    // An emptied field is not a number to bring back.
    if (!dirty || sessionStart === null || ex === null || ![kg, reps, durationSec].every(Number.isFinite) || !isEnabled('typed_set_kept_v1')) return undefined;
    clearTimeout(saving);
    saving = setTimeout(() => DB.set(TYPED_SET_KEY, { sessionStart, ex, setIdx, kg, reps, durationSec, kgDirty } satisfies Kept), SAVE_MS);
    return () => clearTimeout(saving);
  }, [dirty, sessionStart, ex, setIdx, kg, reps, durationSec, kgDirty]);

  return () => {
    clearTimeout(saving);
    if (localStorage.getItem(TYPED_SET_KEY) !== null) localStorage.removeItem(TYPED_SET_KEY);
  };
}
