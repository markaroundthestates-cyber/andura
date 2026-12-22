// "Plec in cateva minute" (dp_time_left_v1) — the state behind the sheet, shared by the web
// and the native workout screens. The cut lives on the screen's own exercise list (timeCut.ts),
// so nothing is sent to friends in a live session and no refusal or skip is recorded.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlannedExercise } from '../../../../lib/engineWrappers';
import { useWorkoutStore } from '../../../../stores/workoutStore';
import { fullSession, isTimeCut, planTimeLeft, weekForTimeLeft, type TimeLeftPlan } from '../../../../lib/timeLeft';
import { toast } from '../../../../lib/toast';
import { isEnabled } from '../../../../../util/featureFlags.js';
import { t } from '../../../../../i18n/index.js';

type List = readonly PlannedExercise[];

interface Args {
  exercises: List | null;
  setExercises: (list: List) => void;
  safeExIdx: number;
  /** A set waits for its rating: the list must not move under it. */
  blocked: boolean;
  /** The screen's mark for "this rest ends on the next exercise". */
  pendingAdvanceRef: { current: boolean };
  /** The rest is over early: the session goes back to an earlier exercise. */
  onRestLeft?: () => void;
}

export interface TimeLeftSheetState {
  open: boolean;
  minutes: number | null;
  choose: (minutes: number) => void;
  plan: TimeLeftPlan | null;
  /** The session is already shortened: the sheet offers to put it back. */
  cut: boolean;
  close: () => void;
  apply: () => void;
  undo: () => void;
}

const UNDO_MS = 8000;

export function useTimeLeft(args: Args): { sheet: TimeLeftSheetState; openSheet: (() => void) | undefined } {
  const { exercises, safeExIdx } = args;
  const history = useWorkoutStore((s) => s.history);
  const dropped = useWorkoutStore((s) => s.droppedExercises);
  const restEndsAt = useWorkoutStore((s) => (s.phase === 'rest' ? s.restEndsAt : null));
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState<number | null>(null);
  const now = useRef(args);
  now.current = args;
  const toastId = useRef<string | null>(null);
  const goBackTo = useRef<number | null>(null);

  const plan = useMemo(() => {
    if (!open || minutes === null || exercises === null) return null;
    const restLeftSec = restEndsAt === null ? 0 : Math.max(0, (restEndsAt - Date.now()) / 1000);
    return planTimeLeft({ list: exercises, history, dropped, current: safeExIdx, restLeftSec }, weekForTimeLeft({ list: exercises, history }), minutes);
  }, [open, minutes, exercises, history, dropped, safeExIdx, restEndsAt]);

  const close = useCallback((): void => setOpen(false), []);

  const take = useCallback((list: List): void => {
    const { setExercises, safeExIdx: at, pendingAdvanceRef, onRestLeft } = now.current;
    const was = now.current.exercises ?? [];
    const s = useWorkoutStore.getState();
    const isOpen = (i: number): boolean => !s.droppedExercises[i] && (s.history[i]?.length ?? 0) < list[i]!.sets;
    setExercises(list);
    // The screen only walks forward: work put back behind it is where it goes on.
    const behind = list.findIndex((_, i) => i < at && was[i]?.timeCutFrom !== undefined && isOpen(i));
    if (behind >= 0) {
      pendingAdvanceRef.current = false;
      onRestLeft?.();
      goBackTo.current = behind;
    } else if (s.phase === 'rest') {
      pendingAdvanceRef.current = !isOpen(at);
      s.setRestState({ restEndsAt: s.restEndsAt, restInitialSec: s.restInitialSec, pendingAdvance: !isOpen(at) });
    }
  }, []);

  // Only once the screen shows the restored list: on the old one that slot has no work left,
  // and the screen would step off it again.
  useEffect(() => {
    if (goBackTo.current === null) return;
    const to = goBackTo.current;
    goBackTo.current = null;
    useWorkoutStore.getState().advanceExercise(to);
  }, [exercises]);

  const undo = useCallback((): void => {
    const { exercises: list, blocked } = now.current;
    setOpen(false);
    if (list === null || !isTimeCut(list)) return;
    if (blocked) {
      toast.show({ message: t('workout.timeLeft.rateFirst'), variant: 'info' });
      return;
    }
    if (toastId.current) toast.dismiss(toastId.current);
    take(fullSession(list, useWorkoutStore.getState().history));
    toast.show({ message: t('workout.timeLeft.undone'), variant: 'success' });
  }, [take]);

  const apply = useCallback((): void => {
    setOpen(false);
    if (!plan?.changed) return;
    take(plan.list);
    toastId.current = toast.show({
      message: t('workout.timeLeft.applied'),
      variant: 'success',
      durationMs: UNDO_MS,
      action: { label: t('workout.timeLeft.undoShort'), onPress: undo },
    });
  }, [plan, take, undo]);

  // The undo on the toast acts on this screen's list: it goes away with the screen.
  useEffect(() => () => { if (toastId.current) toast.dismiss(toastId.current); }, []);

  const openSheet = useCallback((): void => {
    if (now.current.blocked) {
      toast.show({ message: t('workout.timeLeft.rateFirst'), variant: 'info' });
      return;
    }
    setMinutes(null);
    setOpen(true);
  }, []);

  return {
    sheet: { open, minutes, choose: setMinutes, plan, cut: isTimeCut(exercises), close, apply, undo },
    openSheet: isEnabled('dp_time_left_v1') ? openSheet : undefined,
  };
}

const setsText = (n: number): string => (n === 1 ? t('workout.timeLeft.sets_one') : t('workout.timeLeft.sets_other', { n }));

/** What the sheet says about a plan, in plain lines. */
export function timeLeftLines(plan: TimeLeftPlan): string[] {
  if (!plan.changed) return [t('workout.timeLeft.allFits')];
  const stays = plan.stays.map((e) => `${e.name} (${e.started ? t('workout.timeLeft.more', { sets: setsText(e.sets) }) : setsText(e.sets)})`);
  const goes = plan.goes.map((e) => (e.started ? t('workout.timeLeft.restOf', { name: e.name }) : e.name));
  return [
    ...(stays.length === 1 && goes.length > 0 ? [t('workout.timeLeft.oneFits')] : []),
    t('workout.timeLeft.stays', { list: stays.join(', ') }),
    ...(goes.length > 0 ? [t('workout.timeLeft.goes', { list: goes.join(', ') })] : []),
  ];
}
