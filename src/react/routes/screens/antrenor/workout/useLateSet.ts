// "Am uitat un set" (forgotten_set_v1) — the state behind the sheet, shared by the web and the
// native workout screens. The rating adds the set, as on the workout itself. The rest, the
// lift on the screen and the typed numbers stay as they are.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { PlannedExercise } from '../../../../lib/engineWrappers';
import { useWorkoutStore } from '../../../../stores/workoutStore';
import type { ExerciseHistoryEntry } from '../../../../stores/workoutStore';
import { lateEntry, lateSetTime, recordOf, todayLifts, type TodayLift } from '../../../../lib/lateSet';
import { keepRec, moveSetOn, nextOn } from '../../../../lib/moveSet';
import { readSetEdit } from '../../../../lib/setEdit';
import { plannedSet } from '../../../../lib/sessionLoad';
import { debugLog } from '../../../../lib/debugLog';
import { toast } from '../../../../lib/toast';
import { getNextWeightGym, getPrevWeightGym } from '../../../../../config/weights.js';
import { isEnabled } from '../../../../../util/featureFlags.js';
import { t } from '../../../../../i18n/index.js';

type Rating = ExerciseHistoryEntry['rating'];
interface Numbers { kg: number; reps: number; durationSec: number }

export interface LateSetSheetState {
  open: boolean;
  lift: TodayLift | null;
  others: readonly TodayLift[];
  choose: (lift: TodayLift) => void;
  numbers: Numbers;
  change: (part: Partial<Numbers>) => void;
  kgStep: (kg: number, dir: 1 | -1) => number;
  error: string | null;
  add: (rating: Rating) => void;
  close: () => void;
}

/** What the set most likely was: the same as the last one he did on that lift. */
function guess({ sets, planned, isBodyweight }: TodayLift): Numbers {
  const last = sets.at(-1);
  const slot = planned ? plannedSet(planned, 0) : { kg: 0, reps: 8 };
  return {
    kg: last ? (isBodyweight ? last.addedKg ?? 0 : last.kg) : slot.kg,
    reps: last?.reps ?? slot.reps,
    durationSec: last?.durationSec ?? planned?.targetSec ?? 30,
  };
}

export function useLateSet(exercises: readonly PlannedExercise[] | null): { sheet: LateSetSheetState; openSheet: (() => void) | undefined } {
  const history = useWorkoutStore((s) => s.history);
  const droppedExercises = useWorkoutStore((s) => s.droppedExercises);
  const swapOrigins = useWorkoutStore((s) => s.swapOrigins);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const exIdx = useWorkoutStore((s) => s.exIdx);
  const [chosen, setChosen] = useState<string | null>(null);
  const [numbers, setNumbers] = useState<Numbers>({ kg: 0, reps: 0, durationSec: 0 });
  const [error, setError] = useState<string | null>(null);

  // The lift still being done takes its sets as usual; one not begun has none to forget.
  const lifts = useMemo(() => (exercises === null || sessionStart === null ? [] : todayLifts({ history, droppedExercises, swapOrigins, sessionStart }, exercises)
    .filter((l) => (l.slot === exIdx ? l.sets.length >= (l.planned?.sets ?? 0) : l.sets.length > 0 || droppedExercises[exercises.indexOf(l.planned!)] !== undefined))),
  [exercises, history, droppedExercises, swapOrigins, sessionStart, exIdx]);
  const lift = lifts.find((l) => l.engineName === chosen) ?? null;

  function choose(next: TodayLift): void {
    setChosen(next.engineName);
    setNumbers(guess(next));
    setError(null);
  }

  const openRef = useRef(() => {});
  openRef.current = () => { if (lifts[0]) choose(lifts[0]); };
  const openSheet = useCallback((): void => openRef.current(), []);

  function add(rating: Rating): void {
    if (lift === null || sessionStart === null) return;
    const timed = lift.metricType !== 'reps';
    const last = lift.sets.at(-1);
    if (timed) {
      if (!(numbers.durationSec >= 1 && numbers.durationSec <= 3600)) return;
    } else {
      const edit = readSetEdit(String(numbers.kg), String(numbers.reps), {
        exercise: lift.engineName, loggedKg: last ? guess(lift).kg : -1, loggedReps: last?.reps ?? -1,
      }, error);
      if (edit.error !== undefined) {
        setError(edit.error);
        return;
      }
    }
    const before = useWorkoutStore.getState();
    // A double tap: the first one already added it.
    if (before.history !== history && isEnabled('set_double_tap_v1')) return;
    const mark = debugLog.mark();
    const entry = lateEntry(lift, { ...numbers, rating }, lateSetTime(before, lift, Date.now()));
    const after = { ...before.history, [lift.slot]: [...(before.history[lift.slot] ?? []), entry] };
    const next = moveSetOn() ? nextOn(lift, after[lift.slot]!, { ...before, history: after }) : null;
    useWorkoutStore.setState({
      history: after,
      nextRecs: keepRec(before.nextRecs ?? [], lift, after[lift.slot]!.length, next, sessionStart),
      ...recordOf(after, entry),
    });
    debugLog.event(
      'log',
      { exercise: lift.name, setIdx: lift.sets.length + 1, enteredKg: entry.kg, enteredReps: entry.reps, kg: entry.kg, reps: entry.reps, rating, setTs: entry.timestamp },
      { route: '/app/antrenor/workout', exercise: lift.name, setIdx: lift.sets.length + 1 },
      sessionStart,
      lift.engineName,
    );
    setChosen(null);
    toast.show({
      message: t('workout.lateSet.added', { name: lift.name }),
      variant: 'success',
      durationMs: 8000,
      action: {
        label: t('workout.undoSet.undo'),
        onPress: () => {
          if (useWorkoutStore.getState().history !== after) return;
          debugLog.takeBack(mark, sessionStart);
          useWorkoutStore.setState({ history: before.history, nextRecs: before.nextRecs ?? [], prHit: before.prHit, prData: before.prData });
        },
      },
    });
  }

  return {
    sheet: {
      open: lift !== null,
      lift,
      others: lifts.filter((l) => l !== lift),
      choose,
      numbers,
      change: (part) => { setNumbers((n) => ({ ...n, ...part })); setError(null); },
      kgStep: (kg, dir) => Number(dir > 0 ? getNextWeightGym(kg, lift?.engineName ?? '') : getPrevWeightGym(kg, lift?.engineName ?? '')),
      error,
      add,
      close: () => setChosen(null),
    },
    openSheet: lifts.length > 0 && isEnabled('forgotten_set_v1') ? openSheet : undefined,
  };
}
