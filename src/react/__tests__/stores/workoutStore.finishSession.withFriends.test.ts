// A session trained with a friend says so in the history, however it was shared: its lifts are
// no sign of what he prefers (regularLifts.js).
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';

const T0 = new Date('2026-12-22T18:10:00').getTime();
const SUMMARY = {
  title: 'Picioare', meta: '', ts: T0 + 62 * 60000,
  exercises: [{ exerciseId: 'e0', exerciseName: 'Leg Press', engineName: 'Leg Press', sets: [{ kg: 160, reps: 10, rating: 'potrivit', timestamp: T0 + 600000 }], totalVolume: 1600, peakOneRM: 213 }],
} as LastSessionSummary;
const finish = (state: Partial<ReturnType<typeof useWorkoutStore.getState>>): LastSessionSummary => {
  useWorkoutStore.setState({ sessionStart: T0, sessionsHistory: [], lastSession: null, sessionTrainWith: [], sessionPlanOptions: null, liveSession: null, ...state });
  useWorkoutStore.getState().finishSession(SUMMARY);
  return useWorkoutStore.getState().sessionsHistory[0]!;
};

describe('finishSession marks a shared session', () => {
  beforeEach(() => localStorage.clear());

  it('a friend picked before the start, even if he never joins on his phone', () => {
    expect(finish({ sessionTrainWith: ['u1'] }).withFriends).toBe(true);
  });

  it('the friend\'s plan joined from an invitation, even after the live session ended', () => {
    expect(finish({ sessionPlanOptions: { livePlan: { host: 'u1' } } as never }).withFriends).toBe(true);
  });

  it('trained alone: nothing is written', () => {
    expect(finish({})).toEqual(SUMMARY);
  });
});
