// The app killed between the log rows and the history reopens the same workout and saves it a
// second time: same badges as without the kill, and a set deleted in between is gone.
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import { persistSessionLogs, withoutDeletedSets } from '../../stores/workoutStore.logic';
import type { LastSessionSummary, LogEntry } from '../../stores/workoutStore';
import { enrichExercisesWithPR, refreshPRRecordsFromLogs } from '../../lib/prRecordsWriteback';
import { applyTombstoneFilter } from '../../../util/tombstones.js';
import { DB } from '../../../db.js';

const T1 = Date.parse('2026-12-07T07:00:00Z');
const T2 = T1 + 86_400_000;
const rows = () => (DB.get<LogEntry[]>('logs') ?? []).slice().sort((a, b) => a.ts - b.ts);

function summary(start: number, kgs: number[]): LastSessionSummary {
  const base = [{ exerciseId: 'ex-0', exerciseName: 'Leg Press', engineName: 'Leg Press', totalVolume: 0, peakOneRM: 0,
    sets: kgs.map((kg, i) => ({ kg, reps: 10, rating: 'potrivit' as const, timestamp: start + (i + 1) * 150_000 })) }];
  return { title: 'S', meta: '', ts: start + 900_000, sets: kgs.length, volumeKg: 0, durationMin: 15, exercises: enrichExercisesWithPR(base, DB.get<LogEntry[]>('logs') ?? []) };
}
const finish = (start: number, kgs: number[]) => {
  useWorkoutStore.setState({ sessionStart: start });
  useWorkoutStore.getState().finishSession(summary(start, kgs));
  refreshPRRecordsFromLogs();
};
const badges = () => useWorkoutStore.getState().sessionsHistory.at(-1)!.exercises![0]!.sets.map((s) => !!s.isPR);

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null, sessionStart: null, history: {}, deletedSessionTs: [] });
  finish(T1, [100]);
});

describe('a workout saved again after the app died in the first save', () => {
  it('keeps the two PR badges', () => {
    persistSessionLogs(summary(T2, [105, 110]), T2);
    finish(T2, [105, 110]);
    expect(badges()).toEqual([true, true]);
    expect(rows().map((r) => [r.w, !!r.isPR])).toEqual([[100, false], [105, true], [110, true]]);
  });

  it('a set deleted in between leaves the log and the records, for good', () => {
    persistSessionLogs(summary(T2, [105, 110, 500]), T2);
    refreshPRRecordsFromLogs();
    const typo = rows().at(-1)!;
    expect(typo.w).toBe(500);
    finish(T2, [105, 110]);
    expect(rows().map((r) => r.w)).toEqual([100, 105, 110]);
    expect((DB.get('pr-records') as Array<{ kg: number }>).map((r) => r.kg)).toEqual([110]);
    expect(badges()).toEqual([true, true]);
    // The cloud may hold the first save: neither its row nor its set comes back.
    expect(applyTombstoneFilter([typo as never])).toEqual([]);
    expect(withoutDeletedSets([summary(T2, [105, 110, 500])])[0]!.exercises![0]!.sets.map((s) => s.kg)).toEqual([105, 110]);
  });

  it('the rows of the other workouts stay', () => {
    finish(T2, [105]);
    finish(T2 + 86_400_000, [110]);
    expect(rows().map((r) => r.w)).toEqual([100, 105, 110]);
  });
});
