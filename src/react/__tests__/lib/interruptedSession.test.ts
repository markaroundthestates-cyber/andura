// Sets already logged are real training: none of the ways a session gets cut short may
// drop them or put them on the wrong day.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useWorkoutStore, isLiveSessionStale } from '../../stores/workoutStore';
import { installAbandonedRescue } from '../../lib/reactBoot';
import { DB, todTs } from '../../../db.js';

const H = 3_600_000;
const MON = new Date(2026, 11, 14, 18, 0, 0).getTime();
const set = (min: number) => ({
  kg: 47.5, reps: 9, rating: 'potrivit' as const, timestamp: MON + min * 60_000,
  engineName: 'Smith OHP', exerciseName: 'Smith OHP',
});

let uninstall: () => void = () => {};
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: MON, toFake: ['Date'] });
  useWorkoutStore.getState().reset();
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null, deletedSessionTs: [], abandonedSession: null, streak: 0, lastStreakDate: null });
  uninstall = installAbandonedRescue();
});
afterEach(() => { uninstall(); vi.useRealTimers(); });

const saved = () => useWorkoutStore.getState().sessionsHistory;
const rescued = () => vi.waitFor(() => expect(useWorkoutStore.getState().abandonedSession).toBeNull(), { timeout: 5000 });

describe('a paused session with logged sets', () => {
  it('is saved on its own day when another workout is started over it', async () => {
    const st = useWorkoutStore.getState();
    st.startSession(MON);
    st.logSet(0, set(4));
    st.logSet(0, set(8));
    st.pauseSession('Push');
    vi.setSystemTime(MON + 48 * H);
    st.startSession(Date.now());
    st.logSet(0, { ...set(0), timestamp: Date.now() });
    await vi.waitFor(() => expect(saved()).toHaveLength(1), { timeout: 5000 });
    await rescued();
    expect(todTs(saved()[0]!.ts)).toBe('2026-12-14');
    expect(saved()[0]!.sets).toBe(2);
    expect(DB.get<unknown[]>('logs')).toHaveLength(2);
    // The new workout is untouched.
    expect(useWorkoutStore.getState().sessionStart).toBe(MON + 48 * H);
    expect(useWorkoutStore.getState().history[0]).toHaveLength(1);
  });

  it('is dropped when he throws it away, and an empty pause saves nothing', async () => {
    const st = useWorkoutStore.getState();
    st.startSession(MON);
    st.logSet(0, set(4));
    st.pauseSession('Push');
    st.discardSession();
    st.startSession(MON + H);
    st.pauseSession('Push');
    st.startSession(MON + 2 * H);
    await Promise.resolve();
    expect(useWorkoutStore.getState().abandonedSession).toBeNull();
    expect(saved()).toHaveLength(0);
  });
});

describe('a session left open in an app the OS kept alive', () => {
  it('is stale 6 h after the last set, not while he is still logging', () => {
    const st = useWorkoutStore.getState();
    expect(isLiveSessionStale()).toBe(false);
    st.startSession(MON);
    st.logSet(0, set(4));
    vi.setSystemTime(MON + 5 * H);
    expect(isLiveSessionStale()).toBe(false);
    st.logSet(0, { ...set(0), timestamp: Date.now() });
    vi.setSystemTime(MON + 7 * H);
    expect(isLiveSessionStale()).toBe(false);
    vi.setSystemTime(MON + 12 * H);
    expect(isLiveSessionStale()).toBe(true);
  });

  it('re-reading the disk closes it and saves the sets on their day', async () => {
    const st = useWorkoutStore.getState();
    st.startSession(MON);
    st.logSet(0, set(4));
    vi.setSystemTime(MON + 48 * H);
    await useWorkoutStore.persist.rehydrate();
    expect(useWorkoutStore.getState().sessionStart).toBeNull();
    await vi.waitFor(() => expect(saved()).toHaveLength(1), { timeout: 5000 });
    expect(todTs(saved()[0]!.ts)).toBe('2026-12-14');
  });
});
