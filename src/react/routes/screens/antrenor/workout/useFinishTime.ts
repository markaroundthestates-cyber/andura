// "Termini la 19:42" (finish_time_v1) — next to the workout clock, shared by the web and the
// native screens. Worked out when something happened (a set, a skip, a swap, a rest cut
// short), not every second.

import { useEffect, useMemo, useState } from 'react';
import type { PlannedExercise } from '../../../../lib/engineWrappers';
import { useWorkoutStore } from '../../../../stores/workoutStore';
import { minutesLeft, ownPace, SET_WORK_SEC } from '../../../../lib/timeLeft';
import { isEnabled } from '../../../../../util/featureFlags.js';
import { t } from '../../../../../i18n/index.js';

export interface Finish {
  /** When the next set can begin. */
  from: number;
  /** From there to the last set. */
  leftMs: number;
  /** How long the set under way may take before the end moves later. */
  setMs: number;
}

export function useFinishTime(exercises: readonly PlannedExercise[] | null): Finish | null {
  const history = useWorkoutStore((s) => s.history);
  const dropped = useWorkoutStore((s) => s.droppedExercises);
  const current = useWorkoutStore((s) => s.exIdx);
  const restEndsAt = useWorkoutStore((s) => (s.phase === 'rest' ? s.restEndsAt : null));
  const sessions = useWorkoutStore((s) => s.sessionsHistory);
  const pace = useMemo(() => ownPace(sessions), [sessions]);
  return useMemo(() => {
    // Not known yet: his own pace needs a few workouts, and the warm-up is not in the estimate.
    if (exercises === null || pace === null || Object.keys(history).length === 0 || !isEnabled('finish_time_v1')) return null;
    const minutes = minutesLeft({ list: exercises, history, dropped, current });
    if (minutes === null) return null;
    return { from: Math.max(restEndsAt ?? 0, Date.now()), leftMs: minutes * pace * 60_000, setMs: SET_WORK_SEC * pace * 1000 };
  }, [exercises, history, dropped, current, restEndsAt, pace]);
}

/** The line itself; it moves later, a minute at a time, only while a set takes longer than usual. */
export function useFinishText(finish: Finish | null): string | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (finish === null) return undefined;
    const interval = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(interval);
  }, [finish]);
  if (finish === null) return null;
  const { from, leftMs, setMs } = finish;
  const at = new Date(from + leftMs + Math.max(0, Date.now() - from - setMs));
  return t('workoutHeader.finishAt', { time: `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}` });
}
