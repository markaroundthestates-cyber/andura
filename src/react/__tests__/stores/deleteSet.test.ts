// One logged set deleted, in the live session and in a finished one: what is left must
// agree everywhere (history, engine log, records, totals) and survive a restart.
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary, LogEntry } from '../../stores/workoutStore';
import { refreshPRRecordsFromLogs } from '../../lib/prRecordsWriteback';
import { getPRHistoryAll } from '../../lib/prHistoryAggregate';
import { targetAfterDelete } from '../../lib/setEdit';
import { formatKg } from '../../lib/format';
import { applyTombstoneFilter } from '../../../util/tombstones.js';
import { DB } from '../../../db.js';

const LIFT = 'Machine Shoulder Press';
const T1 = Date.UTC(2026, 11, 1, 10);
const T2 = T1 + 3 * 86_400_000;
const st = () => useWorkoutStore.getState();
const logs = () => DB.get<LogEntry[]>('logs')!;

function session(ts: number, kgs: number[], row: number[] = []): LastSessionSummary {
  const sets = (list: number[], at: number) => list.map((kg, i) => ({ kg, reps: 10, rating: 'potrivit' as const, timestamp: at + i * 150_000 }));
  const all = [...kgs, ...row];
  const vol = all.reduce((a, kg) => a + kg * 10, 0);
  return {
    title: 'Push', meta: `${all.length} seturi · 52 min · ${formatKg(vol)} kg`, ts, sets: all.length, durationMin: 52, volumeKg: vol,
    exercises: [
      { exerciseId: 'ex-0', exerciseName: 'Presa umeri', engineName: LIFT, sets: sets(kgs, ts - 3_000_000), totalVolume: 0, peakOneRM: 0 },
      ...(row.length ? [{ exerciseId: 'ex-1', exerciseName: 'Ramat cablu', engineName: 'Seated Cable Row', sets: sets(row, ts - 1_500_000), totalVolume: 0, peakOneRM: 0 }] : []),
    ],
  };
}
const finish = (s: LastSessionSummary) => { st().startSession(s.ts - 3_100_000); st().finishSession(s); refreshPRRecordsFromLogs(); };

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
});

describe('deleteSessionSet (live)', () => {
  const log = (kg: number, reps: number, ex = 0) => st().logSet(ex, { kg, reps, rating: 'potrivit', engineName: LIFT, exerciseName: 'Presa umeri' });

  it('the sets after it move up, other exercises are untouched', () => {
    st().startSession(Date.now());
    log(52, 10); log(520, 10); log(55, 9); log(30, 12, 1);
    st().deleteSessionSet(0, 1);
    expect(st().history[0]!.map((s) => s.kg)).toEqual([52, 55]);
    expect(st().history[1]).toHaveLength(1);
  });

  it('the only set of a slot leaves no empty slot; a wrong index changes nothing', () => {
    st().startSession(Date.now());
    log(52, 10);
    const before = st().history;
    st().deleteSessionSet(0, 4);
    st().deleteSessionSet(3, 0);
    expect(st().history).toBe(before);
    st().deleteSessionSet(0, 0);
    expect(st().history).toEqual({});
  });

  it('the record banner goes with its set, but stays while a twin set holds it', () => {
    st().startSession(Date.now());
    log(52, 10); log(60, 8); log(60, 8);
    st().markPRHit({ exercise: 'Presa umeri', deltaKg: 5, kg: 60, type: 'weight' });
    st().deleteSessionSet(0, 2);
    expect(st().prHit).toBe(true);
    st().deleteSessionSet(0, 1);
    expect(st()).toMatchObject({ prHit: false, prData: null });
  });

  it('a killed app and a pause both come back without the set', async () => {
    st().startSession(Date.now());
    log(52, 10); log(520, 10); log(55, 9);
    st().deleteSessionSet(0, 1);
    const saved = localStorage.getItem('wv2-workout-store')!;
    useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
    localStorage.setItem('wv2-workout-store', saved);
    await useWorkoutStore.persist.rehydrate();
    expect(st().history[0]!.map((s) => s.kg)).toEqual([52, 55]);
    st().pauseSession('Push');
    st().resumeSession();
    expect(st().history[0]!.map((s) => s.kg)).toEqual([52, 55]);
  });
});

describe('targetAfterDelete', () => {
  const flat = () => ({ kg: 60, reps: 10 });
  const climb = (k: number) => (k === 0 ? { kg: 40, reps: 12 } : { kg: 60, reps: 10 });
  it('last set deleted: done again on the load it was offered', () => {
    expect(targetAfterDelete(1, [{ recKg: 60 }, { recKg: 62.5 }], flat, { kg: 80, reps: 6 })).toEqual({ kg: 62.5, reps: 10 });
    expect(targetAfterDelete(1, [{}, {}], flat, { kg: 80, reps: 6 })).toEqual({ kg: 60, reps: 10 });
  });
  it('an earlier set deleted: the current target stands, unless that place is the opener', () => {
    expect(targetAfterDelete(0, [{}, {}], flat, { kg: 62.5, reps: 9 })).toEqual({ kg: 62.5, reps: 9 });
    expect(targetAfterDelete(0, [{ recKg: 40 }], climb, { kg: 60, reps: 10 })).toEqual({ kg: 40, reps: 12 });
  });
});

describe('deleteHistorySet (finished session)', () => {
  it('summary, totals, meta, engine rows and set numbers agree; the row cannot come back', () => {
    finish(session(T2, [50, 52, 55], [70, 70]));
    const gone = st().sessionsHistory[0]!.exercises![0]!.sets[0]!.timestamp;
    const row = logs().find((l) => l.ts === gone)!;
    st().deleteHistorySet(T2, 'ex-0', 0);
    const s = st().sessionsHistory[0]!;
    expect(s).toMatchObject({ sets: 4, volumeKg: 2470, durationMin: 52 });
    expect(s.meta).toBe('4 seturi · 52 min · 2 470 kg');
    expect(s.exercises![0]).toMatchObject({ totalVolume: 1070, peakOneRM: 73.3 });
    expect(s.editedAt).toBeGreaterThan(0);
    expect(st().lastSession).toEqual(s);
    const mine = logs().filter((l) => l.ex === LIFT).sort((a, b) => a.ts - b.ts);
    expect(mine.map((l) => [l.w, l.set])).toEqual([[52, 1], [55, 2]]);
    expect(logs()).toHaveLength(4);
    expect(applyTombstoneFilter([row as never])).toEqual([]);
  });

  it('the record it set goes, the older best returns, and a later set gets its PR back', () => {
    finish(session(T1, [50, 65]));
    finish(session(T2, [55, 56]));
    expect(getPRHistoryAll()[0]).toMatchObject({ kg: 65 });
    st().deleteHistorySet(T1, 'ex-0', 1);
    expect(getPRHistoryAll()).toHaveLength(1);
    expect(getPRHistoryAll()[0]).toMatchObject({ kg: 56 });
    expect(st().sessionsHistory[1]!.exercises![0]!.sets.map((s) => !!s.isPR)).toEqual([true, true]);
    expect(st().sessionsHistory[1]!.sets).toBe(2);
  });

  it('the last set of an exercise takes the exercise with it', () => {
    finish(session(T2, [50, 52], [70]));
    st().deleteHistorySet(T2, 'ex-1', 0);
    expect(st().sessionsHistory[0]!.exercises!.map((e) => e.exerciseId)).toEqual(['ex-0']);
    expect(logs().some((l) => l.ex === 'Seated Cable Row')).toBe(false);
    expect(getPRHistoryAll()).toHaveLength(1);
  });

  it('the only set of a session deletes the session, tombstone included', () => {
    finish(session(T2, [50]));
    st().deleteHistorySet(T2, 'ex-0', 0);
    expect(st()).toMatchObject({ sessionsHistory: [], deletedSessionTs: [T2], lastSession: null });
    expect(logs()).toEqual([]);
  });

  it('a wrong target changes nothing', () => {
    finish(session(T2, [50, 52]));
    const before = st().sessionsHistory;
    st().deleteHistorySet(T2, 'ex-0', 7);
    st().deleteHistorySet(T2, 'nope', 0);
    st().deleteHistorySet(1, 'ex-0', 0);
    expect(st().sessionsHistory).toBe(before);
  });
});
