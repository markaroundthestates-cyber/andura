// ══ ZERO TRY — 0 reps confirmed on a weighted lift (dp_zero_reps_v1) ═══════════
// "I could not do even one": not a set. Nothing is written to the session, no rest and no
// "how was it" follow; the same set comes back at once on a clearly lighter pin, with one
// tap to undo a mistyped 0. Shared by the web and the native workout screens.

import { useEffect, useMemo, useState } from 'react';
import { t } from '../../i18n/index.js';
import { isEnabled } from '../../util/featureFlags.js';
import { getPrevWeightGym } from '../../config/weights.js';
import { DP } from '../../engine/dp.js';
import { otherRungs } from '../../engine/dp/bodyweightLadder.js';
import { nothingToLoad } from '../lib/substitution';
import { helpAfterZero, isAssisted, zeroAtMostHelp } from '../../engine/dp/assistedLift.js';
import { BODY_KG, dropZeroTries, lighterAfterZero, recordZeroTry, zeroAtLightest, zeroTries } from '../../engine/dp/zeroTry.js';

interface ZeroTryInput {
  engineKey: string;
  /** Kg x reps: not a bodyweight, time or carry lift. */
  weighted: boolean;
  /** Changes with the set or the exercise: the undo belongs to one set. */
  setKey: string;
  kg: number;
  reps: number;
  recKg: number;
  recReps: number;
  /** Put a load + reps on the current set, back at the start of its logging. */
  show: (kg: number, reps: number, msg: string | null) => void;
  /** No set of the lift logged yet today. */
  firstSet: boolean;
  /** Open the existing replacement list, easier lifts first. */
  openEasier: () => void;
}

/** He failed a load on this lift today: the planned climbs of the session no longer hold. */
export function zeroTriedSince(engineKey: string, sessionStart: number | null): boolean {
  return sessionStart !== null && zeroTries(engineKey).some((z) => z.ts >= sessionStart);
}

export function useZeroTry({ engineKey, weighted, setKey, kg, reps, recKg, recReps, show, firstSet, openEasier }: ZeroTryInput) {
  const [last, setLast] = useState<{ ts: number; kg: number } | null>(null);
  useEffect(() => setLast(null), [setKey]);

  // dp_bodyweight_ladder_v1 — nothing to load: 0 reps means an easier version of the lift.
  const ownBody = useMemo(
    () => !weighted && kg === 0 && isEnabled('dp_bodyweight_ladder_v1') && otherRungs(engineKey).length > 0 && nothingToLoad(),
    [weighted, kg, engineKey],
  );
  const allowed = (weighted || ownBody) && isEnabled('dp_zero_reps_v1');
  // Assisted: the kg is help, so easier is MORE of it.
  const assisted = isAssisted(engineKey);
  const prev = (w: number): number => Number(getPrevWeightGym(w, engineKey));
  // Not even the lightest load, now or last time: the same kg alone would read as if nothing happened.
  const stuckKg = useMemo(() => {
    const tries = allowed && (last || firstSet) ? zeroTries(engineKey) : [];
    if (!tries.length || ownBody) return 0;
    const rows = DP.getLogs(engineKey, 60);
    return assisted ? zeroAtMostHelp(engineKey, rows, Date.now()) : zeroAtLightest(rows, tries, Date.now(), prev);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, engineKey, setKey, firstSet, last]);
  const undo = last && {
    id: 'undo',
    label: ownBody ? t('workout.zeroTry.undoBody') : t('workout.zeroTry.undo', { kg: last.kg }),
    onPress: (): void => {
      dropZeroTries((z, ex) => ex === engineKey && z.ts === last.ts);
      setLast(null);
      show(ownBody ? 0 : last.kg, recReps, null);
    },
  };
  return {
    allowed,
    /** Said under the target while the lift has nothing lighter to offer. */
    stuckNote: ownBody && last ? t('workout.zeroTry.body') : stuckKg > 0 ? t(assisted ? 'workout.zeroTry.mostHelp' : 'workout.zeroTry.lightest', { kg: stuckKg }) : null,
    actions: [
      ...(stuckKg > 0 || (ownBody && last) ? [{ id: 'easier', label: t('workout.zeroTry.easier'), onPress: openEasier }] : []),
      ...(undo ? [undo] : []),
    ],
    /** The fields say "0 reps with this load". */
    pending: allowed && reps === 0 && (kg > 0 || ownBody),
    log: (): void => {
      const ts = Date.now();
      recordZeroTry(engineKey, ownBody ? BODY_KG : kg, ts);
      setLast({ ts, kg });
      if (ownBody) {
        show(0, recReps, null);
        return;
      }
      if (assisted) {
        const help = Math.max(helpAfterZero(engineKey, kg, recReps), recKg);
        show(help, recReps, help > kg ? t('workout.zeroTry.moreHelp', { from: kg, kg: help }) : null);
        return;
      }
      const lighter = lighterAfterZero(kg, recReps, prev);
      // A heavier try of his own (or a typo) goes back to the plan at most.
      const next = recKg > 0 && recKg < kg ? Math.min(lighter, recKg) : lighter;
      show(next, recReps, next < kg ? t('workout.zeroTry.lighter', { from: kg, kg: next }) : null);
    },
  };
}
