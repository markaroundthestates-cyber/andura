// A session left open — sets logged, Finish never pressed, the app reopened more
// than 6h later — used to vanish on rehydrate (founder 2026-12-02: the friend's
// Monday push, 13 sets, gone; the coach then planned his week as if he had not
// trained). The store's merge now parks those sets in `abandonedSession`; boot
// saves them here as a normal session on the day they were lifted.

import { useWorkoutStore } from '../stores/workoutStore';
import type { LastSessionSummary, LogEntry, SessionExerciseBreakdown } from '../stores/workoutStore.types';
import { enrichExercisesWithPR, refreshPRRecordsFromLogs } from './prRecordsWriteback';
import { DB } from '../../db.js';
import { loadOf } from '../../engine/dp/assistedLift.js';
import { t } from '../../i18n/index.js';

export function rescueAbandonedSession(): void {
  const abandoned = useWorkoutStore.getState().abandonedSession;
  if (!abandoned) return;

  const exercisesBase: SessionExerciseBreakdown[] = Object.entries(abandoned.history)
    .filter(([, sets]) => sets.length > 0)
    .map(([exIdxStr, sets]) => {
      const exerciseName =
        sets.find((s) => s.exerciseName)?.exerciseName ?? t('postRpe.fallbackExerciseName', { n: Number(exIdxStr) + 1 });
      const engineName = sets.find((s) => s.engineName)?.engineName ?? exerciseName;
      let totalVolume = 0;
      let peakOneRM = 0;
      const breakdownSets = sets.map((s) => {
        totalVolume += loadOf(engineName, s.kg) * s.reps;
        peakOneRM = Math.max(peakOneRM, loadOf(engineName, s.kg) * (1 + s.reps / 30));
        return {
          kg: s.kg,
          reps: s.reps,
          rating: s.rating,
          timestamp: s.timestamp ?? abandoned.sessionStart,
          ...(s.calibration ? { calibration: true } : {}),
          ...(typeof s.recKg === 'number' && s.recKg > 0 ? { recKg: s.recKg } : {}), ...(s.shortRest ? { shortRest: true as const } : {}),
          ...(s.durationSec ? { durationSec: s.durationSec } : {}),
        };
      });
      return {
        exerciseId: `ex-${exIdxStr}`,
        exerciseName,
        engineName,
        sets: breakdownSets,
        totalVolume,
        peakOneRM: Math.round(peakOneRM * 10) / 10,
      };
    });
  if (exercisesBase.length === 0) {
    useWorkoutStore.setState({ abandonedSession: null });
    return;
  }

  const exercises = enrichExercisesWithPR(exercisesBase, (DB.get<LogEntry[]>('logs') ?? []) as LogEntry[]);
  const all = exercises.flatMap((e) => e.sets);
  // The session ends at its last logged set — that is the day it lands on.
  const endTs = Math.max(...all.map((s) => s.timestamp));
  const volume = exercises.reduce((acc, e) => acc + e.totalVolume, 0);
  const minutes = Math.max(1, Math.floor((endTs - abandoned.sessionStart) / 60000));
  const setsPart = all.length === 1 ? `1 ${t('common.set')}` : `${all.length} ${t('common.setsPlural')}`;
  const summary: LastSessionSummary = {
    title: t('postRpe.fallbackTitle'),
    meta: t('postRpe.metaTemplate', {
      sets: setsPart,
      minutes,
      kg: volume.toLocaleString('ro-RO').replace(/\./g, ' ').replace(/,/g, '.'),
    }),
    ts: endTs,
    sets: all.length,
    durationMin: minutes,
    volumeKg: volume,
    exercises,
    ...(abandoned.deload ? { deload: true as const } : {}),
  };
  useWorkoutStore.getState().importSession(summary);
  // Cleared only once saved — a failure above keeps the sets for the next boot.
  useWorkoutStore.setState({ abandonedSession: null });
  refreshPRRecordsFromLogs();
}
