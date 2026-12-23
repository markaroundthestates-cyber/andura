// "Muta la alt exercitiu" (move_set_v1) — shared by the web and the native workout screens.

import { useCallback, useMemo, useRef } from 'react';
import type { PlannedExercise } from '../../../../lib/engineWrappers';
import { useWorkoutStore } from '../../../../stores/workoutStore';
import { todayLifts, type TodayLift } from '../../../../lib/lateSet';
import { moveSet, moveSetOn, moveTargets } from '../../../../lib/moveSet';
import type { NextSet } from '../../../../lib/nextAfterSet';
import { toast } from '../../../../lib/toast';
import { t } from '../../../../../i18n/index.js';

interface Args {
  exercises: readonly PlannedExercise[] | null;
  /** The planned set `k` of the lift on the screen. */
  slotAt: (k: number) => { kg: number; reps: number };
  /** Put the recommendation of set `setIdx` of that lift on the screen. */
  showNext: (setIdx: number, next: NextSet) => void;
  pendingAdvanceRef: { current: boolean };
}

export interface MoveSet {
  /** Where a set of the lift kept in `slot` can go; empty = nowhere. */
  targets: (slot: number) => TodayLift[];
  move: (slot: number, setIdx: number, to: TodayLift) => void;
}

export function useMoveSet(args: Args): MoveSet {
  const { exercises } = args;
  const history = useWorkoutStore((s) => s.history);
  const droppedExercises = useWorkoutStore((s) => s.droppedExercises);
  const swapOrigins = useWorkoutStore((s) => s.swapOrigins);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const now = useRef(args);
  now.current = args;
  const lifts = useMemo(
    () => (exercises === null || !moveSetOn() ? [] : todayLifts({ history, droppedExercises, swapOrigins, sessionStart }, exercises)),
    [exercises, history, droppedExercises, swapOrigins, sessionStart],
  );
  const targets = useCallback((slot: number) => moveTargets(lifts, lifts.find((l) => l.slot === slot)), [lifts]);
  const move = useCallback((slot: number, setIdx: number, to: TodayLift): void => {
    const { exercises: list, slotAt, showNext, pendingAdvanceRef } = now.current;
    const from = lifts.find((l) => l.slot === slot);
    if (!from || list === null) return;
    const next = moveSet(list, from, setIdx, to);
    const s = useWorkoutStore.getState();
    pendingAdvanceRef.current = s.pendingAdvance;
    const done = s.history[s.exIdx]?.length ?? 0;
    if ((slot === s.exIdx || to.slot === s.exIdx) && done < (list[s.exIdx]?.sets ?? 0)) {
      const slotNext = slotAt(done);
      showNext(done, next ?? { ...slotNext, msg: null, base: slotNext.kg, loadNamed: true, corrected: false });
    }
    toast.show({ message: t('workout.moveSet.moved', { name: to.name }), variant: 'success' });
  }, [lifts]);
  return { targets, move };
}
