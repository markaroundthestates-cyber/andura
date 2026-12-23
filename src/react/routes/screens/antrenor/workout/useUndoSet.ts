// ══ UNDO THE LAST SET — "Set 2 salvat · Anuleaza", shared by the web and native screens ══
// Logging a set changes the session in one go (the set, the rest, the next recommendation,
// the record banner), teaches the engine and moves the fields to the next set. Undo puts all
// of it back as it was the moment before the rating tap; "Pune-l la loc" does the opposite,
// so a mistaken undo loses nothing. It holds only while nothing else happened to the
// session: another set, a correction, a swap or a save takes the offer away.

import { useEffect, useRef } from 'react';
import type { PlannedExercise } from '../../../../lib/engineWrappers';
import { useWorkoutStore } from '../../../../stores/workoutStore';
import type { WorkoutState } from '../../../../stores/workoutStore';
import { moveSetLearning, noteLesson, noteStart, readSetLearning } from '../../../../lib/setLearning';
import { debugLog } from '../../../../lib/debugLog';
import { toast } from '../../../../lib/toast';
import { isEnabled } from '../../../../../util/featureFlags.js';
import { t } from '../../../../../i18n/index.js';

/** What the screen holds for the set being done, outside the store. */
export interface SetForm {
  kg: number;
  reps: number;
  durationSec: number;
  recKg: number;
  recReps: number;
  inputDirty: boolean;
  kgDirty: boolean;
  setLogged: boolean;
  editing: boolean;
  notice: string | null;
}

interface Args {
  exercises: readonly PlannedExercise[] | null;
  form: SetForm;
  /** Put the screen back on `form`; the store already holds that moment's session. */
  show: (form: SetForm) => void;
  /** Back to the workout, after the last set had left for the rating screen. */
  toWorkout: () => void;
}

const UNDO_MS = 8000;
// Under the header and the set chips, above the rest card / over the rating screen's title.
const TOP_REST = 186;
const TOP_EDGE = 8;

// Where the session stands; the rest may have ended or moved on since the set was logged.
const PLACE = ['history', 'exIdx', 'setIdx', 'phase', 'restEndsAt', 'restInitialSec', 'pendingAdvance', 'liveRec'] as const;

const pick = (s: WorkoutState, keys: readonly string[]): Partial<WorkoutState> =>
  Object.fromEntries(keys.map((k) => [k, s[k as keyof WorkoutState]]));
const planOf = (s: Pick<WorkoutState, 'sessionExercises'>): string => (s.sessionExercises?.list ?? []).map((e) => `${e.id}:${e.sets}`).join('|');

// Outside the component: after the last set of the workout the screen is gone and comes back.
// `history` names the moment the fields belong to: they are for no other set.
let waiting: { form: SetForm; history: WorkoutState['history']; mark: string | null } | null = null;
let withdraw: (() => void) | null = null;

/** Show `message` with one button, for as long as the session stays what it is now. */
function offer(message: string, label: string, top: number, act: () => void): void {
  withdraw?.();
  let live = true;
  const { history, sessionStart, sessionExercises } = useWorkoutStore.getState();
  const plan = planOf({ sessionExercises });
  const id = toast.show({ message, variant: 'success', durationMs: UNDO_MS, dismissible: false, top, action: { label, onPress: () => { if (stop()) act(); } } });
  const unsubscribe = useWorkoutStore.subscribe((s) => {
    if (s.history !== history || s.sessionStart !== sessionStart || planOf(s) !== plan) withdraw?.();
  });
  function stop(): boolean {
    const was = live;
    live = false;
    unsubscribe();
    toast.dismiss(id);
    return was;
  }
  withdraw = () => { stop(); };
}

export function useUndoSet({ exercises, form, show, toWorkout }: Args): (n: number, write: () => void) => void {
  const history = useWorkoutStore((s) => s.history);
  const ready = exercises !== null && exercises.length > 0;
  const now = useRef({ form, show, toWorkout });
  now.current = { form, show, toWorkout };

  // Declared after the screen's own "new set" resets, so the restored fields come last.
  useEffect(() => {
    if (!ready || waiting === null) return;
    const { form: restored, history: of, mark } = waiting;
    waiting = null;
    if (of !== history) return;
    // The render on the way here logged a recommendation nobody was shown.
    debugLog.takeBack(mark, useWorkoutStore.getState().sessionStart);
    now.current.show(restored);
  }, [history, ready]);

  /** Run `write` (which logs set `n`) and offer to take it back. */
  return (n, write) => {
    const before = useWorkoutStore.getState();
    // A double tap: this touch still comes from the screen of the set just saved.
    if (before.history !== history && isEnabled('set_double_tap_v1')) return;
    const learnedBefore = readSetLearning();
    if (before.sessionStart !== null && Object.keys(before.history).length === 0 && isEnabled('move_set_v1')) noteStart(before.sessionStart, learnedBefore);
    const mark = debugLog.mark();
    write();
    const after = useWorkoutStore.getState();
    if (after.history === before.history) return;
    const learnedAfter = readSetLearning();
    noteLesson(after.history[before.exIdx]?.at(-1)?.timestamp, learnedBefore);
    const keys = [...new Set<string>([
      ...PLACE,
      ...Object.keys(after).filter((k) => after[k as keyof WorkoutState] !== before[k as keyof WorkoutState]),
    ])];
    const wasLast = after.phase !== 'rest';

    offer(t('workout.undoSet.saved', { n }), t('workout.undoSet.undo'), wasLast ? TOP_EDGE : TOP_REST, () => {
      const undone = pick(useWorkoutStore.getState(), keys);
      const formThen = now.current.form;
      const rows = debugLog.takeBack(mark, before.sessionStart);
      moveSetLearning(learnedAfter, learnedBefore);
      waiting = { form, history: before.history, mark: debugLog.mark() };
      useWorkoutStore.setState(pick(before, keys));
      if (wasLast) now.current.toWorkout();

      offer(t('workout.undoSet.removed', { n }), t('workout.undoSet.putBack'), TOP_EDGE, () => {
        debugLog.putBack(rows);
        moveSetLearning(learnedBefore, learnedAfter);
        waiting = { form: formThen, history: after.history, mark: debugLog.mark() };
        useWorkoutStore.setState(undone);
      });
    });
  };
}
