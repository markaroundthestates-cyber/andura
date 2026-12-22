// dp_short_rest_v1 — the mark is put when the set is logged, from the time since the set before.
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore, buildLogEntriesFromSummary } from '../../stores/workoutStore';
import type { ExerciseHistoryEntry } from '../../stores/workoutStore';

const T0 = Date.parse('2026-12-22T18:00:00Z');
const st = () => useWorkoutStore.getState();
const at = (sec: number, exIdx = 0, over: Partial<ExerciseHistoryEntry> = {}) =>
  st().logSet(exIdx, { kg: 60, reps: 10, rating: 'potrivit', timestamp: T0 + sec * 1000, ...over } as ExerciseHistoryEntry);
const marks = (exIdx = 0) => (st().history[exIdx] ?? []).map((s) => s.shortRest === true);

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
  const ex = (id: string, name: string, restSec: number) => ({ id, name, engineName: name, sets: 3, targetReps: 10, targetKg: 60, restSec });
  useWorkoutStore.setState({ sessionStart: T0 });
  st().setSessionExercises(T0, [ex('a', 'Lat Pulldown', 120), ex('b', 'Cable Curl', 90)] as never);
});

describe('logSet marks a short rest', () => {
  it('2 minutes, then 40 seconds', () => {
    at(60); at(60 + 150); at(60 + 150 + 40 + 21, 0, { reps: 7, rating: 'greu' });
    expect(marks()).toEqual([false, false, true]);
  });

  it('two lifts done in turns, or two sets typed in at once: no mark', () => {
    at(60); at(110, 1); at(190); at(240, 1); at(243, 1);
    expect(marks(0)).toEqual([false, false]);
    expect(marks(1)).toEqual([false, false, false]);
  });

  it('a kept list of another session says nothing about this rest', () => {
    useWorkoutStore.setState({ sessionStart: T0 + 5000 });
    at(60); at(130);
    expect(marks()).toEqual([false, false]);
  });

  it('the mark reaches the log row, and the set still counts there', () => {
    at(60); at(60 + 40 + 21, 0, { reps: 7, rating: 'greu' });
    const sets = st().history[0]!.map((s) => ({ kg: s.kg, reps: s.reps, rating: s.rating, timestamp: s.timestamp!, ...(s.shortRest ? { shortRest: true as const } : {}) }));
    const rows = buildLogEntriesFromSummary({ exercises: [{ exerciseId: 'a', exerciseName: 'Lat Pulldown', sets }] } as never, T0);
    expect(rows.map((r) => [r.reps, r.sr])).toEqual([['10', undefined], ['7', true]]);
  });
});
