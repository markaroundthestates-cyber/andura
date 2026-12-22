// dp_second_session_full_v1, app path: the "different group" list after a session today, and the
// workout built from the pick.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getAlternativeClusterOptions, getTodayWorkout } from '../../lib/engineWrappers';
import { useWorkoutStore } from '../../stores/workoutStore';

const MORNING = new Date(2026, 11, 7, 8, 0).getTime();
const UPPER: Array<[string, number]> = [['Lat Pulldown', 4], ['Flat Chest Press Machine', 4], ['Machine Shoulder Press', 3], ['Incline DB Curl', 3], ['Cable Overhead Triceps Extension Rope', 3]];
const logged = {
  ts: MORNING,
  exercises: UPPER.map(([name, n]) => ({ exerciseName: name, engineName: name, sets: Array.from({ length: n }, (_, i) => ({ kg: 50, reps: 10, timestamp: MORNING + i * 60_000 })) })),
};

describe('different group after a session today', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 7, 18, 0) });
    useWorkoutStore.setState({ sessionsHistory: [logged] as never });
  });
  afterEach(() => {
    vi.useRealTimers();
    useWorkoutStore.setState({ sessionsHistory: [] });
  });

  it('offers legs, not the groups he fully worked', async () => {
    const offered = (await getAlternativeClusterOptions()).map((o) => o.cluster);
    expect(offered).toContain('legs');
    for (const c of ['upper', 'push', 'pull']) expect(offered).not.toContain(c);
  });

  it('the pick reaches the workout and the coach says it is his pick', async () => {
    const w = await getTodayWorkout({ differentMuscle: true, differentMuscleCluster: 'legs' });
    const second = w?.coachAdaptations?.find((a) => a.kind === 'second-session');
    expect(['picked', 'pickedDue']).toContain(second?.cause);
    expect(w?.exercises.map((e) => e.engineName)).not.toContain('Lat Pulldown');
  });
});
