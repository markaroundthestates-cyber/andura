// ══ workoutStore — mid-workout reload RESUMES live sets (08.063) ════════════
// Pre-fix partialize persisted only pausedSnapshot/lastSession/history-summary;
// an ACTIVE session (user logging sets live) lost ALL logged sets + position on
// an accidental reload (mobile swipe-refresh, tab crash, PWA OS-kill). The fix
// persists the in-progress live fields (sessionStart/exIdx/setIdx/phase/history/
// prHit/prData) so a reload resumes the session. These tests assert the persist
// payload carries those fields and that the restored state reads as 'active'.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useWorkoutStore, getCurrentMode } from '../../stores/workoutStore';

const PERSIST_KEY = 'wv2-workout-store';

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'idle', prHit: false, prData: null, history: {},
    sessionStart: null, lastRating: null, pausedSnapshot: null, lastSession: null,
    sessionsHistory: [], streak: 0, lastStreakDate: null, sessionContext: null,
    refusalTriedByEx: {},
  });
});

/** Read the zustand-persist snapshot's `state` object from localStorage. */
function persistedState(): Record<string, unknown> {
  const raw = localStorage.getItem(PERSIST_KEY);
  if (!raw) return {};
  return (JSON.parse(raw).state ?? {}) as Record<string, unknown>;
}

describe('workoutStore live-session persistence (08.063)', () => {
  it('persists the in-progress live session fields after logging a set', () => {
    const store = useWorkoutStore.getState();
    store.startSession(123456);
    store.logSet(0, { kg: 80, reps: 8, rating: 'potrivit' });
    store.logSet(0, { kg: 80, reps: 7, rating: 'greu' });
    store.setPhase('rest');

    const ps = persistedState();
    expect(ps.sessionStart).toBe(123456);
    expect(ps.phase).toBe('rest');
    // The logged sets survive (history persisted, not just the summary).
    const history = ps.history as Record<string, unknown[]>;
    expect(history['0']).toHaveLength(2);
  });

  it('restored state reads as an ACTIVE session (resume, not fresh start)', () => {
    // Simulate the post-reload rehydration by setting the live fields back.
    useWorkoutStore.setState({
      sessionStart: 999, exIdx: 1, setIdx: 2, phase: 'logging',
      history: { 0: [{ kg: 60, reps: 10, rating: 'usor' }] },
    });
    const s = useWorkoutStore.getState();
    const mode = getCurrentMode({
      phase: s.phase, sessionStart: s.sessionStart,
      pausedSnapshot: s.pausedSnapshot, lastSession: s.lastSession, exIdx: s.exIdx,
    });
    expect(mode.kind).toBe('active');
    // Logged sets intact for resume.
    expect(useWorkoutStore.getState().history[0]).toHaveLength(1);
  });

  it('a finished session persists as idle (reload after finish does not resume)', () => {
    const store = useWorkoutStore.getState();
    store.startSession(111);
    store.logSet(0, { kg: 50, reps: 5, rating: 'potrivit' });
    store.finishSession({ title: 'Done', meta: '', ts: 222 });

    const ps = persistedState();
    expect(ps.sessionStart).toBeNull();
    expect(ps.phase).toBe('idle');
    expect(ps.history).toEqual({});
  });

  it('discardSession clears the persisted live session (no stale resume)', () => {
    const store = useWorkoutStore.getState();
    store.startSession(333);
    store.logSet(0, { kg: 70, reps: 6, rating: 'greu' });
    store.discardSession();

    const ps = persistedState();
    expect(ps.sessionStart).toBeNull();
    expect(ps.history).toEqual({});
  });
});

// ── APP-LIFECYCLE-01 — stale live session discarded on rehydrate (merge hook) ──
// The 08.063 resume is correct for an accidental refresh, but a session
// abandoned hours ago (tab closed overnight, PWA OS-killed mid-set) would
// rehydrate a ghost "live session" pill (getCurrentMode reads it as 'active').
// The persist `merge` hook resets the in-progress fields when the rehydrated
// last set is older than MAX_LIVE_SESSION_MS (6h), KEEPING sessionsHistory /
// streak / lastSession. Re-importing the module re-runs create()+merge against
// the localStorage snapshot we plant first.
describe('workoutStore stale-session discard on rehydrate (APP-LIFECYCLE-01)', () => {
  /** Plant a persisted snapshot then re-import the store so merge() runs against it. */
  async function rehydrateWith(state: Record<string, unknown>) {
    localStorage.setItem(PERSIST_KEY, JSON.stringify({ state, version: 0 }));
    vi.resetModules();
    const mod = await import('../../stores/workoutStore');
    return mod.useWorkoutStore.getState();
  }

  it('discards an in-progress session older than 6h (ghost pill fix)', async () => {
    const stale = Date.now() - 7 * 60 * 60 * 1000; // 7h ago
    const s = await rehydrateWith({
      sessionStart: stale, exIdx: 2, setIdx: 3, phase: 'logging',
      history: { 0: [{ kg: 80, reps: 8, rating: 'potrivit' }] },
      prHit: true, prData: { exName: 'Bench', kg: 100 },
      // Durable history MUST survive the discard.
      sessionsHistory: [{ title: 'Old', meta: '', ts: 111 }],
      streak: 5, lastStreakDate: '2026-06-10',
      lastSession: { title: 'Old', meta: '', ts: 111 },
    });
    // In-progress fields reset to idle defaults.
    expect(s.sessionStart).toBeNull();
    expect(s.exIdx).toBe(0);
    expect(s.setIdx).toBe(0);
    expect(s.phase).toBe('idle');
    expect(s.history).toEqual({});
    expect(s.prHit).toBe(false);
    expect(s.prData).toBeNull();
    // Durable fields preserved.
    expect(s.sessionsHistory).toHaveLength(1);
    expect(s.streak).toBe(5);
    expect(s.lastStreakDate).toBe('2026-06-10');
    expect(s.lastSession).toEqual({ title: 'Old', meta: '', ts: 111 });
    // The logged sets are parked for boot to save, not dropped (2026-12-02).
    expect(s.abandonedSession).toEqual({
      sessionStart: stale,
      history: { 0: [{ kg: 80, reps: 8, rating: 'potrivit' }] },
    });
  });

  it('a stale session with no logged set leaves nothing to save', async () => {
    const stale = Date.now() - 7 * 60 * 60 * 1000;
    const s = await rehydrateWith({ sessionStart: stale, phase: 'logging', history: {} });
    expect(s.sessionStart).toBeNull();
    expect(s.abandonedSession).toBeNull();
  });

  it('KEEPS a fresh in-progress session (younger than 6h resumes normally)', async () => {
    const fresh = Date.now() - 30 * 60 * 1000; // 30min ago
    const s = await rehydrateWith({
      sessionStart: fresh, exIdx: 1, setIdx: 2, phase: 'logging',
      history: { 0: [{ kg: 60, reps: 10, rating: 'usor' }] },
    });
    expect(s.sessionStart).toBe(fresh);
    expect(s.exIdx).toBe(1);
    expect(s.phase).toBe('logging');
    expect(s.history[0]).toHaveLength(1);
  });

  it('KEEPS a session begun over 6h ago whose last set is recent (paused at noon, resumed in the evening)', async () => {
    const start = Date.now() - 7 * 60 * 60 * 1000;
    const history = { 0: [{ kg: 60, reps: 10, rating: 'usor', timestamp: start }, { kg: 60, reps: 9, rating: 'usor', timestamp: Date.now() - 60_000 }] };
    const s = await rehydrateWith({ sessionStart: start, exIdx: 0, setIdx: 2, phase: 'logging', history });
    expect(s.sessionStart).toBe(start);
    expect(s.history).toEqual(history);
    expect(s.abandonedSession).toBeNull();
  });

  it('clears droppedExercises + performedExercises on a stale (>6h) reset', async () => {
    const stale = Date.now() - 7 * 60 * 60 * 1000; // 7h ago
    const s = await rehydrateWith({
      sessionStart: stale, exIdx: 1, setIdx: 0, phase: 'logging',
      history: { 0: [{ kg: 80, reps: 8, rating: 'potrivit' }] },
      droppedExercises: { 2: { id: 'leg-press', name: 'Leg Press', engineName: 'Leg Press' } },
      performedExercises: { 1: { id: 'incline-db', name: 'Incline DB Press', engineName: 'Incline DB Press' } },
    });
    // Stale session discarded → structural-decision maps reset to idle defaults.
    expect(s.droppedExercises).toEqual({});
    expect(s.performedExercises).toEqual({});
  });
});

// ── In-session structural decisions survive a mid-session reload (cycle15) ────
// dropExercise + swapExercise record the user's explicit in-session structural
// decisions in two index-keyed maps. Pre-fix partialize OMITTED them, so a
// mid-session reload resumed 'active' but reset both to {} → a DROPPED exercise
// resurrected as pending and a SWAPPED slot reverted to the original plan (while
// the substitute's sets stayed in history under that slot → engine-key mixing on
// continued logging). The fix persists both maps alongside the in-progress
// fields; the >6h stale-reset clears them to {} (covered above). These tests run
// the REAL partialize (persistedState) and the REAL merge (rehydrateWith).
describe('workoutStore in-session structural decisions persist (cycle15)', () => {
  /** Plant a persisted snapshot then re-import the store so merge() runs against it. */
  async function rehydrateWith(state: Record<string, unknown>) {
    localStorage.setItem(PERSIST_KEY, JSON.stringify({ state, version: 0 }));
    vi.resetModules();
    const mod = await import('../../stores/workoutStore');
    return mod.useWorkoutStore.getState();
  }

  it('persists droppedExercises + performedExercises after a drop + swap', () => {
    const store = useWorkoutStore.getState();
    store.startSession(123456);
    store.logSet(0, { kg: 80, reps: 8, rating: 'potrivit' });
    // User swaps the slot they are on (substitute actually performed) ...
    store.swapExercise(0, { id: 'incline-db', name: 'Incline DB Press', engineName: 'Incline DB Press' });
    // ... and drops a later slot they don't want (busy machine, "nu vreau").
    store.dropExercise(2, { id: 'leg-press', name: 'Leg Press', engineName: 'Leg Press' });

    const ps = persistedState();
    const dropped = ps.droppedExercises as Record<string, unknown>;
    const performed = ps.performedExercises as Record<string, unknown>;
    expect(dropped['2']).toEqual({ id: 'leg-press', name: 'Leg Press', engineName: 'Leg Press' });
    expect(performed['0']).toEqual({ id: 'incline-db', name: 'Incline DB Press', engineName: 'Incline DB Press' });
  });

  it('a fresh reload restores the drop marker + swap substitute (no resurrect/revert)', async () => {
    const fresh = Date.now() - 20 * 60 * 1000; // 20min ago — within the resume window
    const s = await rehydrateWith({
      sessionStart: fresh, exIdx: 0, setIdx: 1, phase: 'logging',
      history: { 0: [{ kg: 80, reps: 8, rating: 'potrivit' }] },
      droppedExercises: { 2: { id: 'leg-press', name: 'Leg Press', engineName: 'Leg Press' } },
      performedExercises: { 0: { id: 'incline-db', name: 'Incline DB Press', engineName: 'Incline DB Press' } },
    });
    // Session resumes active AND the structural decisions survive.
    expect(s.sessionStart).toBe(fresh);
    expect(s.droppedExercises[2]).toEqual({ id: 'leg-press', name: 'Leg Press', engineName: 'Leg Press' });
    expect(s.performedExercises[0]).toEqual({ id: 'incline-db', name: 'Incline DB Press', engineName: 'Incline DB Press' });
  });
});

// ── "Alta grupa" plan options ride the session (founder 2026-10-14) ───────────
// The picked group reached the preview only; Workout re-derived the scheduled
// plan ("am zis ca vreau picioare si a inceput antrenamentul de umeri piept").
// The options persist with the in-progress session (a reload / pause resumes the
// SAME plan the logged sets are index-aligned to) and clear on teardown.
describe('workoutStore sessionPlanOptions lifecycle', () => {
  const LEGS = { differentMuscle: true, differentMuscleCluster: 'legs' };
  async function rehydrateWith(state: Record<string, unknown>) {
    localStorage.setItem(PERSIST_KEY, JSON.stringify({ state, version: 0 }));
    vi.resetModules();
    const mod = await import('../../stores/workoutStore');
    return mod.useWorkoutStore.getState();
  }

  it('persists with the live session; finish and discard clear it', () => {
    const store = useWorkoutStore.getState();
    store.setSessionPlanOptions(LEGS);
    store.startSession(444);
    expect(persistedState().sessionPlanOptions).toEqual(LEGS);
    store.finishSession({ title: 'Picioare', meta: '', ts: 555 });
    expect(useWorkoutStore.getState().sessionPlanOptions).toBeNull();
    store.setSessionPlanOptions(LEGS);
    store.startSession(666);
    store.discardSession();
    expect(useWorkoutStore.getState().sessionPlanOptions).toBeNull();
  });

  it('a fresh reload resumes on the picked plan', async () => {
    const s = await rehydrateWith({
      sessionStart: Date.now() - 20 * 60 * 1000, phase: 'logging', sessionPlanOptions: LEGS,
    });
    expect(s.sessionPlanOptions).toEqual(LEGS);
  });

  it('time budget + intensity/pain picks persist with the live session', async () => {
    const store = useWorkoutStore.getState();
    store.setSessionTimeBudgetMin(35);
    store.setSessionContext({ intensityMod: 'minus', painContext: null, userIntensity: 'minus' });
    store.startSession(777);
    const ps = persistedState();
    expect(ps.sessionTimeBudgetMin).toBe(35);
    expect(ps.sessionContext).toEqual({ intensityMod: 'minus', painContext: null, userIntensity: 'minus' });
    const s = await rehydrateWith({
      sessionStart: Date.now() - 10 * 60 * 1000, phase: 'logging',
      sessionTimeBudgetMin: 35, sessionContext: { intensityMod: 'minus', painContext: { region: 'umar', intensity: 2 } },
    });
    expect(s.sessionTimeBudgetMin).toBe(35);
    expect(s.sessionContext?.painContext).toEqual({ region: 'umar', intensity: 2 });
  });

  it('with no session in flight or paused, leftover picks are dropped on load', async () => {
    const s = await rehydrateWith({
      sessionStart: null, pausedSnapshot: null, phase: 'idle',
      sessionPlanOptions: LEGS, sessionTimeBudgetMin: 35, sessionContext: { intensityMod: 'plus', painContext: null },
    });
    expect(s.sessionPlanOptions).toBeNull();
    expect(s.sessionTimeBudgetMin).toBeNull();
    expect(s.sessionContext).toBeNull();
  });

  it('a stale (>6h) reset drops it — unless a pause survives to resume', async () => {
    const stale = Date.now() - 7 * 60 * 60 * 1000;
    const gone = await rehydrateWith({ sessionStart: stale, phase: 'logging', sessionPlanOptions: LEGS });
    expect(gone.sessionPlanOptions).toBeNull();
    const kept = await rehydrateWith({
      sessionStart: stale, phase: 'logging', sessionPlanOptions: LEGS,
      pausedSnapshot: { title: 'Picioare', meta: 'ex 2', exIdx: 1, setIdx: 0, phase: 'logging', history: {}, sessionStart: stale },
    });
    expect(kept.sessionPlanOptions).toEqual(LEGS);
  });
});
