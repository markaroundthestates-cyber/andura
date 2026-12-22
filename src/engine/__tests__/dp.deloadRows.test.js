// dp_deload_rows_apart_v1: the load after a deload week starts from the training weeks,
// not from the lighter loads the deload itself prescribed (probe sim12w 2026-12-22).
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { useWorkoutStore } from '../../react/stores/workoutStore';
import { rescueAbandonedSession } from '../../react/lib/abandonedSession';

const DAY = 86400000;
const NOW = Date.UTC(2026, 9, 5, 16);
const EX = 'Machine Shrug';
const session = (ago, sets, extra = {}) => sets.map(([w, reps, rpe], k) => ({
  ex: EX, w, reps: String(reps), rpe, session: NOW - ago * DAY, ts: NOW - ago * DAY + (3 - k) * 180000, ...extra,
}));
const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));
const block = session(12, [[70, 12, 7.5], [70, 12, 7.5]]);
const deload = (w, rpe = 6.5, rk = w) => [
  ...session(3, [[w, 13, rpe], [w, 12, rpe]], { dl: true, rk }),
  ...session(6, [[w, 12, rpe], [w, 12, rpe]], { dl: true, rk }),
  ...session(8, [[w, 12, rpe], [w, 12, rpe]], { dl: true, rk }),
];

beforeEach(() => { localStorage.clear(); DB.set('logs', []); });

describe('DP after a deload week', () => {
  it('goes on from the 70 kg of the block, not from the 60 of the deload', () => {
    DB.set('logs', [...deload(60, 7.5), ...block]);
    flags({ dp_deload_rows_apart_v1: false });
    expect(DP.getState(EX).lastW).toBe(60);
    expect(DP.recommend(EX, NOW).kg).toBeLessThan(70);
    flags({});
    expect(DP.getState(EX).lastW).toBe(70);
    expect(DP.recommend(EX, NOW).kg).toBeGreaterThanOrEqual(70);
  });
  it('a deload set that was hard, or heavier than shown, still counts', () => {
    DB.set('logs', [...deload(60, 8.5), ...block]);
    expect(DP.getState(EX).lastW).toBe(60);
    DB.set('logs', [...deload(75, 7.5, 60), ...block]);
    expect(DP.getState(EX).lastW).toBe(75);
  });
  it('with only deload sets logged, those are read', () => {
    DB.set('logs', deload(60));
    expect(DP.getLogs(EX, 12)).toHaveLength(6);
  });
  it('the deload week is training, not a break', () => {
    const older = session(20, [[70, 12, 7.5]]);
    DB.set('logs', [...deload(60), ...older]);
    expect(DP._returnDeload(EX, NOW)).toBeNull();
  });
});

describe('workoutStore.finishSession', () => {
  const finish = (load) => {
    const start = NOW - 3600000;
    useWorkoutStore.setState({ sessionStart: start, sessionsHistory: [] });
    useWorkoutStore.getState().setSessionExercises(start, [], load);
    useWorkoutStore.getState().finishSession({
      title: 'Pull', meta: '', ts: NOW,
      exercises: [{ exerciseId: 'x', exerciseName: EX, engineName: EX, totalVolume: 720, peakOneRM: 84, sets: [{ kg: 60, reps: 12, rating: 'usor', timestamp: NOW - 60000, recKg: 60 }] }],
    });
    return DB.get('logs')[0];
  };
  it('marks the sets of a deload session only', () => {
    expect(finish({ intensityMod: 'minus', energyAdjustment: null, deloadPctDecrement: 12.5 }).dl).toBe(true);
    expect(useWorkoutStore.getState().sessionsHistory[0].deload).toBe(true);
    expect(finish({ intensityMod: 'normal', energyAdjustment: null, deloadPctDecrement: null }).dl).toBeUndefined();
  });
  it('"harder today" in a deload week is not a deload, unless pain lightened it', () => {
    const load = { intensityMod: 'minus', energyAdjustment: null, deloadPctDecrement: 12.5 };
    useWorkoutStore.setState({ sessionContext: { intensityMod: 'normal', userIntensity: 'plus' } });
    expect(finish(load).dl).toBeUndefined();
    useWorkoutStore.setState({ sessionContext: { intensityMod: 'minus', userIntensity: 'plus', painContext: { region: 'umar-drept', intensity: 1 } } });
    expect(finish(load).dl).toBe(true);
  });
  it('a deload session left open keeps its mark when it is saved later', async () => {
    const load = { intensityMod: 'minus', energyAdjustment: null, deloadPctDecrement: 12.5 };
    const start = Date.now() - 9 * 3600000;
    const history = { 0: [{ kg: 60, reps: 12, rating: 'usor', timestamp: start + 60000, recKg: 60, exerciseName: EX, engineName: EX }] };
    const open = { sessionsHistory: [], deletedSessionTs: [], sessionContext: null, abandonedSession: null, sessionExercises: { sessionStart: start, list: [], load } };
    // Another workout started over the paused one.
    useWorkoutStore.setState({ ...open, sessionStart: null, pausedSnapshot: { sessionStart: start, history } });
    useWorkoutStore.getState().startSession(Date.now());
    rescueAbandonedSession();
    expect(DB.get('logs')[0].dl).toBe(true);
    // The app reopened hours after it was killed.
    DB.set('logs', []);
    useWorkoutStore.setState({ ...open, sessionStart: start, pausedSnapshot: null, history });
    await useWorkoutStore.persist.rehydrate();
    rescueAbandonedSession();
    expect(DB.get('logs')[0].dl).toBe(true);
  });
});
