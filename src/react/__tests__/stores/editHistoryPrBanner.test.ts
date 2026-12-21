// Audit 12-21: correcting in Istoric the typo set that raised the record banner takes the
// banner down (the live in-session edit already did; the Istoric edit did not).
import { it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';
import { DB } from '../../../db.js';

const DAY = 86_400_000;
const T1 = Date.UTC(2026, 11, 1, 10);
const T2 = T1 + 3 * DAY;
function session(ts: number, kgs: number[]): LastSessionSummary {
  const sets = kgs.map((kg, i) => ({ kg, reps: 10, rating: 'potrivit' as const, timestamp: ts + i * 1000 }));
  return { title: 'Push', meta: '', ts, sets: sets.length, volumeKg: sets.reduce((a, s) => a + s.kg * s.reps, 0),
    exercises: [{ exerciseId: 'msp', exerciseName: 'Presa umeri', engineName: 'Machine Shoulder Press', sets, totalVolume: 0, peakOneRM: 0 }] } as LastSessionSummary;
}
beforeEach(() => {
  localStorage.clear();
  DB.set('logs', []);
  useWorkoutStore.setState({ exIdx: 0, setIdx: 0, phase: 'logging', prHit: false, prData: null, history: {},
    sessionStart: null, lastSession: null, streak: 0, sessionsHistory: [], deletedSessionTs: [] } as never);
});

it('the typo record corrected in Istoric takes its banner down', () => {
  const st = useWorkoutStore.getState();
  st.finishSession(session(T1, [50]));
  useWorkoutStore.setState({ prHit: true, prData: { exercise: 'Presa umeri', kg: 200 } as never });
  st.finishSession(session(T2, [200]));
  useWorkoutStore.getState().editHistorySet(T2, 'msp', 0, { kg: 52, reps: 10 });
  expect(useWorkoutStore.getState()).toMatchObject({ prHit: false, prData: null });
});

it('a correction to another set, or an older session, leaves a real banner up', () => {
  const st = useWorkoutStore.getState();
  st.finishSession(session(T1, [50]));
  useWorkoutStore.setState({ prHit: true, prData: { exercise: 'Presa umeri', kg: 60 } as never });
  st.finishSession(session(T2, [60, 55]));
  useWorkoutStore.getState().editHistorySet(T2, 'msp', 1, { kg: 54, reps: 10 });
  useWorkoutStore.getState().editHistorySet(T1, 'msp', 0, { kg: 48, reps: 10 });
  expect(useWorkoutStore.getState().prHit).toBe(true);
});
