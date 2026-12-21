// dp_pr_flags_recompute_v1 (probe istoric1221) — a set corrected in Istoric or a deleted
// session re-stamps the per-set PR flags of that lift in the OTHER sessions too, with the
// finish-path rule (enrichExercisesWithPR / detectPR), so Istoric, the desktop feed and the
// "record recent" signal stop reading a stale PR.
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary, LogEntry } from '../../stores/workoutStore';
import { refreshPRRecordsFromLogs } from '../../lib/prRecordsWriteback';
import { DB } from '../../../db.js';

const LIFT = 'Machine Shoulder Press';
const DAY = 86_400_000;
const T1 = Date.UTC(2026, 11, 1, 10);
const T2 = T1 + 3 * DAY;
const T3 = T2 + 3 * DAY;

function session(ts: number, kgs: number[], pr: boolean[] = []): LastSessionSummary {
  const sets = kgs.map((kg, i) => ({ kg, reps: 10, rating: 'potrivit' as const, timestamp: ts + i * 1000, ...(pr[i] ? { isPR: true } : {}) }));
  return {
    title: 'Push', meta: '', ts, sets: sets.length,
    volumeKg: sets.reduce((a, s) => a + s.kg * s.reps, 0),
    exercises: [{ exerciseId: 'msp', exerciseName: 'Presa umeri', engineName: LIFT, sets, totalVolume: 0, peakOneRM: 0 }],
  } as LastSessionSummary;
}

const flag = (ts: number, i = 0) =>
  !!useWorkoutStore.getState().sessionsHistory.find((x) => x.ts === ts)!.exercises![0]!.sets[i]!.isPR;
const logRow = (ts: number) => (DB.get('logs') as LogEntry[]).find((l) => l.ts === ts)!;
const sess = (ts: number) => useWorkoutStore.getState().sessionsHistory.find((x) => x.ts === ts)!;

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'logging', prHit: false, prData: null, history: {},
    sessionStart: null, lastRating: null, pausedSnapshot: null,
    lastSession: null, streak: 0, sessionsHistory: [], deletedSessionTs: [],
  });
});

describe('PR flags follow an Istoric correction', () => {
  it('B: an earlier set corrected upwards takes the flag; the later 105 loses it', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T0(), [90]));
    st.finishSession(session(T1, [100], [true]));
    st.finishSession(session(T2, [105], [true]));
    refreshPRRecordsFromLogs();

    useWorkoutStore.getState().editHistorySet(T1, 'msp', 0, { kg: 110, reps: 10 });

    expect(flag(T1)).toBe(true);
    expect(flag(T2)).toBe(false);
    expect(logRow(T2).isPR).toBeUndefined();
    expect(logRow(T1).isPR).toBe(true);
    // The later session changed: it carries its own edit time so other devices take it.
    expect(sess(T2).editedAt).toBeGreaterThan(0);
    expect(logRow(T2).editedAt).toBeGreaterThan(0);
    expect((DB.get('pr-records') as Array<{ kg: number }>).map((r) => r.kg)).toEqual([110]);
  });

  it('C: a typo PR corrected downwards gives the later real 105 its flag', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T0(), [90]));
    st.finishSession(session(T1, [200], [true]));
    st.finishSession(session(T2, [105]));
    refreshPRRecordsFromLogs();

    useWorkoutStore.getState().editHistorySet(T1, 'msp', 0, { kg: 100, reps: 10 });

    expect(flag(T1)).toBe(true); // 100 > 90: still a record over the first session
    expect(flag(T2)).toBe(true);
    expect(logRow(T2).isPR).toBe(true);
    expect(useWorkoutStore.getState().lastSession!.exercises![0]!.sets[0]!.isPR).toBe(true);
  });

  it('an untouched session is not rewritten', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T0(), [90]));
    st.finishSession(session(T1, [100], [true]));
    st.finishSession(session(T2, [80]));
    const before = sess(T2);
    useWorkoutStore.getState().editHistorySet(T1, 'msp', 0, { kg: 101, reps: 10 });
    expect(sess(T2)).toBe(before);
    expect(sess(T2).editedAt).toBeUndefined();
    expect(sess(T0())).toBe(useWorkoutStore.getState().sessionsHistory[0]);
  });

  it('a calibration set is never flagged and never the bar', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T0(), [90]));
    const cal = session(T1, [200]);
    (cal.exercises![0]!.sets[0] as { calibration?: boolean }).calibration = true;
    st.finishSession(cal);
    st.finishSession(session(T2, [95]));
    st.finishSession(session(T3, [96], [true]));
    // Correcting S2 (95 -> 94) re-judges S2 and S3 against 90 only (the 200 is calibration).
    useWorkoutStore.getState().editHistorySet(T2, 'msp', 0, { kg: 94, reps: 10 });
    expect(flag(T1)).toBe(false);
    expect(flag(T2)).toBe(true);
    expect(flag(T3)).toBe(true);
  });
});

describe('PR flags follow a delete', () => {
  it('deleting the PR session gives the later best its flag back', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T0(), [90]));
    st.finishSession(session(T1, [200], [true]));
    st.finishSession(session(T2, [105]));
    refreshPRRecordsFromLogs();

    useWorkoutStore.getState().deleteSession(T1);

    expect(flag(T2)).toBe(true);
    expect(logRow(T2).isPR).toBe(true);
    expect(sess(T2).editedAt).toBeGreaterThan(0);
  });

  it('deleting the session before a flagged one can take the flag off', () => {
    const st = useWorkoutStore.getState();
    st.finishSession(session(T0(), [110]));
    st.finishSession(session(T1, [90]));
    st.finishSession(session(T2, [100]));
    // A stale flag on S2 (e.g. set before an older 110 arrived by sync) is re-judged
    // only when its lift is touched: delete S1 (90) → S2 judged vs 110 → not a PR.
    useWorkoutStore.setState((s) => ({
      sessionsHistory: s.sessionsHistory.map((x) => (x.ts === T2 ? session(T2, [100], [true]) : x)),
    }));
    useWorkoutStore.getState().deleteSession(T1);
    expect(flag(T2)).toBe(false);
  });
});

function T0(): number { return T1 - 3 * DAY; }
