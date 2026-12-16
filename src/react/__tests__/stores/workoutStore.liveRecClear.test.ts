// Codex fix-review 12-16 ww #5 — the persisted in-session rec (liveRec) belongs to its
// session: start / discard / finish / reset clear it.
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';

const rec = { sessionStart: 1_797_400_000_000, exIdx: 0, ex: 'Lat Pulldown', setIdx: 1, base: 50, kg: 50, reps: 10, msg: null };

describe('workoutStore — liveRec is cleared with the session', () => {
  beforeEach(() => { useWorkoutStore.setState({ liveRec: rec }); });

  it('startSession', () => {
    useWorkoutStore.getState().startSession(Date.now());
    expect(useWorkoutStore.getState().liveRec).toBeNull();
  });
  it('discardSession', () => {
    useWorkoutStore.getState().discardSession();
    expect(useWorkoutStore.getState().liveRec).toBeNull();
  });
  it('finishSession', () => {
    useWorkoutStore.getState().finishSession({ title: 'Pull', meta: '', ts: 1 });
    expect(useWorkoutStore.getState().liveRec).toBeNull();
  });
  it('reset', () => {
    useWorkoutStore.getState().reset();
    expect(useWorkoutStore.getState().liveRec).toBeNull();
  });
});
