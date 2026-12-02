// A session left open past the 6h resume window keeps its sets (founder
// 2026-12-02: the friend's Monday push — sets logged, Finish never pressed —
// vanished, and the coach planned his week as if he had not trained).
// Values are his real Monday sets (11-30, 14:23 start).

import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import { rescueAbandonedSession } from '../../lib/abandonedSession';
import { DB } from '../../../db.js';

const START = new Date(2026, 10, 30, 14, 23, 10).getTime();
const at = (min: number) => START + min * 60_000;

function park(history: Record<number, unknown[]>) {
  useWorkoutStore.setState({
    sessionsHistory: [], lastSession: null, streak: 3, lastStreakDate: '2026-11-27',
    deletedSessionTs: [],
    abandonedSession: { sessionStart: START, history: history as never },
  });
}

beforeEach(() => {
  localStorage.clear();
  DB.set('logs', []);
});

describe('rescueAbandonedSession', () => {
  it('saves the parked sets as a session on the day they were lifted', () => {
    park({
      0: [
        { kg: 47, reps: 11, rating: 'usor', timestamp: at(3), engineName: 'Smith OHP', exerciseName: 'Smith OHP' },
        { kg: 52, reps: 9, rating: 'potrivit', timestamp: at(6), engineName: 'Smith OHP', exerciseName: 'Smith OHP' },
      ],
      1: [
        { kg: 42, reps: 7, rating: 'potrivit', timestamp: at(18), engineName: 'Smith Incline Bench', exerciseName: 'Smith Incline Bench' },
      ],
      2: [
        { kg: 27, reps: 13, rating: 'potrivit', timestamp: at(32), engineName: 'Cable Triceps Kickback Rope', exerciseName: 'Cable Triceps Kickback Rope' },
      ],
    });

    rescueAbandonedSession();

    const s = useWorkoutStore.getState();
    expect(s.abandonedSession).toBeNull();
    expect(s.sessionsHistory).toHaveLength(1);
    const saved = s.sessionsHistory[0]!;
    expect(saved.ts).toBe(at(32));
    expect(saved.sets).toBe(4);
    expect(saved.durationMin).toBe(32);
    expect(saved.exercises?.map((e) => e.engineName)).toEqual([
      'Smith OHP', 'Smith Incline Bench', 'Cable Triceps Kickback Rope',
    ]);
    expect(s.lastSession?.ts).toBe(at(32));
    // The engine reads these rows — dated Monday, under the engine keys.
    const logs = DB.get<Array<{ date: string; ex: string; w: number }>>('logs') ?? [];
    expect(logs).toHaveLength(4);
    expect(new Set(logs.map((l) => l.date))).toEqual(new Set(['2026-11-30']));
    expect(logs.some((l) => l.ex === 'Smith OHP' && l.w === 52)).toBe(true);
    // Monday follows Friday on his calendar — the streak moves forward.
    expect(s.lastStreakDate).toBe('2026-11-30');
  });

  it('runs once — a second boot adds nothing', () => {
    park({ 0: [{ kg: 50, reps: 9, rating: 'potrivit', timestamp: at(8), engineName: 'Smith OHP', exerciseName: 'Smith OHP' }] });
    rescueAbandonedSession();
    rescueAbandonedSession();
    expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(1);
    expect(DB.get<unknown[]>('logs')).toHaveLength(1);
  });

  it('does nothing when no session was left open', () => {
    useWorkoutStore.setState({ abandonedSession: null, sessionsHistory: [] });
    rescueAbandonedSession();
    expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(0);
    expect(DB.get<unknown[]>('logs')).toEqual([]);
  });
});
