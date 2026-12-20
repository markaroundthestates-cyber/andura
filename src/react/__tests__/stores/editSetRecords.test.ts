// A typo corrected after the fact must take its false record with it: the record wall,
// the Records count and the summary banner all read what was really lifted.
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';
import { refreshPRRecordsFromLogs } from '../../lib/prRecordsWriteback';
import { getPRHistoryAll } from '../../lib/prHistoryAggregate';
import { DB } from '../../../db.js';

const LIFT = 'Machine Shoulder Press';
const DAY = 86_400_000;
const T1 = Date.UTC(2026, 11, 1, 10);
const T2 = T1 + 3 * DAY;

function session(ts: number, kgs: number[]): LastSessionSummary {
  const sets = kgs.map((kg, i) => ({ kg, reps: 10, rating: 'potrivit' as const, timestamp: ts + i * 1000 }));
  return {
    title: 'Push', meta: '', ts, sets: sets.length,
    volumeKg: sets.reduce((a, s) => a + s.kg * s.reps, 0),
    exercises: [{ exerciseId: 'msp', exerciseName: 'Presa umeri', engineName: LIFT, sets, totalVolume: 0, peakOneRM: 0 }],
  } as LastSessionSummary;
}

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'logging', prHit: false, prData: null, history: {},
    sessionStart: null, lastRating: null, pausedSnapshot: null,
    lastSession: null, streak: 0, sessionsHistory: [], deletedSessionTs: [],
  });
});

describe('editHistorySet and the records', () => {
  it('a corrected typo takes its false record off the wall, the true best comes back', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T1, [50, 52]));
    refreshPRRecordsFromLogs();
    st.finishSession(session(T2, [55, 65]));
    refreshPRRecordsFromLogs();
    expect(getPRHistoryAll()[0]).toMatchObject({ kg: 65 });

    useWorkoutStore.getState().editHistorySet(T2, 'msp', 1, { kg: 56, reps: 10 });

    expect(getPRHistoryAll()).toHaveLength(1);
    expect(getPRHistoryAll()[0]).toMatchObject({ kg: 56, reps: 10, sessionTs: T2 + 1000 });
  });

  it('a set corrected upwards becomes the record at once', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T1, [50, 52]));
    refreshPRRecordsFromLogs();
    useWorkoutStore.getState().editHistorySet(T1, 'msp', 0, { kg: 54, reps: 10 });
    expect(getPRHistoryAll()[0]).toMatchObject({ kg: 54 });
  });

  it('records with no log left in the window survive the correction', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T2, [50, 52]));
    DB.set('pr-records', [
      { ex: LIFT, kg: 70, reps: 8, date: '2024-01-01', ts: T1 - 400 * DAY, score: 560 },
      { ex: 'Barbell Row', kg: 80, reps: 8, date: '2024-01-01', ts: T1 - 400 * DAY, score: 640 },
    ]);
    useWorkoutStore.getState().editHistorySet(T2, 'msp', 1, { kg: 51, reps: 10 });
    expect(getPRHistoryAll().map((r) => r.kg).sort()).toEqual([70, 80]);
  });
});

// pr-records holds one entry per lift, so a typo record REPLACED the true old one. When that
// old set has also left the logs window, only the session history still has it.
describe('a typo record over a true record older than the logs window', () => {
  const OLD = T1 - 400 * DAY;
  function trueOldThenTypo(): void {
    const st = useWorkoutStore.getState();
    st.finishSession(session(OLD, [68, 70]));
    refreshPRRecordsFromLogs();
    st.finishSession(session(T1, [50, 52]));
    st.finishSession(session(T2, [51, 500]));
    refreshPRRecordsFromLogs();
    // A typo that stands alone is held back; one repeated near it is a record.
    DB.set('pr-records', [
      { ex: LIFT, kg: 500, reps: 10, date: '2026-12-04', ts: T2 + 1000, score: 5000 },
      { ex: 'Barbell Row', kg: 80, reps: 8, date: '2024-01-01', ts: OLD, score: 640 },
    ]);
    DB.set('logs', DB.get<Array<{ ts: number }>>('logs')!.filter((l) => l.ts >= T1));
  }
  const wall = () => getPRHistoryAll().map((r) => r.kg).sort();

  it('correcting the typo brings back the old best, above the corrected set', () => {
    trueOldThenTypo();
    useWorkoutStore.getState().editHistorySet(T2, 'msp', 1, { kg: 50, reps: 10 });
    expect(wall()).toEqual([70, 80]);
    expect(DB.get<Array<{ ex: string; ts: number }>>('pr-records')!.find((r) => r.ex === LIFT)!.ts).toBe(OLD + 1000);
  });

  it('deleting the typo session brings it back too', () => {
    trueOldThenTypo();
    useWorkoutStore.getState().deleteSession(T2);
    expect(wall()).toEqual([70, 80]);
  });
});

describe('editSessionSet and the record banner', () => {
  it('correcting the set that raised the banner clears it', () => {
    const st = useWorkoutStore.getState();
    st.logSet(0, { kg: 50, reps: 10, rating: 'potrivit', engineName: LIFT, exerciseName: 'Presa umeri' });
    st.logSet(0, { kg: 500, reps: 10, rating: 'potrivit', engineName: LIFT, exerciseName: 'Presa umeri' });
    st.markPRHit({ exercise: 'Presa umeri', deltaKg: 440, kg: 500, type: 'weight' });
    useWorkoutStore.getState().editSessionSet(0, 0, { kg: 51, reps: 10 });
    expect(useWorkoutStore.getState().prHit).toBe(true);
    useWorkoutStore.getState().editSessionSet(0, 1, { kg: 50, reps: 10 });
    expect(useWorkoutStore.getState()).toMatchObject({ prHit: false, prData: null });
  });
});
