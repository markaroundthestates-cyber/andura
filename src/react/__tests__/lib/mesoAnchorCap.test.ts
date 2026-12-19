// Audit 2026-12-20 (engine-1): the mesocycle week counts from the OLDEST session kept in
// sessionsHistory. Past the 500-session cap every finish drops the oldest one, so the anchor
// slid forward with the calendar and the mesocycle week stopped advancing: no scheduled
// deload for months, or one every week. dp_meso_anchor_cap_v1.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useWorkoutStore, type LastSessionSummary } from '../../stores/workoutStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { SESSIONS_HISTORY_MAX } from '../../stores/workoutStore.logic';
import { buildUserStateForPipeline, mesocycleWeekNow } from '../../lib/scheduleAdapterAggregate.builder';

const start = new Date(2023, 0, 2, 18, 0); // Monday
const at = (day: number, hour = 18) => { const d = new Date(start); d.setDate(d.getDate() + day); d.setHours(hour, 0, 0, 0); return d; };
const session = (ts: number): LastSessionSummary => ({ title: 'x', meta: '', ts, exercises: [] }) as LastSessionSummary;

/** Four sessions a week for `weeks`, through the real finish action; the meso week each Monday. */
function train(weeks: number): number[] {
  const seen: number[] = [];
  for (let w = 0; w < weeks; w++) {
    vi.setSystemTime(at(w * 7, 8));
    seen.push(mesocycleWeekNow(useWorkoutStore.getState().sessionsHistory, 'masa'));
    for (const d of [0, 1, 3, 4]) {
      vi.setSystemTime(at(w * 7 + d));
      useWorkoutStore.getState().finishSession(session(Date.now()));
    }
  }
  return seen;
}

describe('the mesocycle keeps its rhythm past the 500-session cap', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    useWorkoutStore.getState().reset();
    useWorkoutStore.setState({ sessionsHistory: [], deletedSessionTs: [] });
    useOnboardingStore.setState({ completedAt: null });
  });
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

  it('three years of 4 sessions a week: every 4th week is week 4', () => {
    const seen = train(156);
    expect(useWorkoutStore.getState().sessionsHistory.length).toBe(SESSIONS_HISTORY_MAX);
    expect(seen).toEqual(seen.map((_, w) => (w % 4) + 1));
    expect(buildUserStateForPipeline().meta.weeksElapsed).toBe(155);
  });

  it('a phone that pulled a full history from the cloud counts from the end of onboarding', () => {
    const history = Array.from({ length: SESSIONS_HISTORY_MAX }, (_, i) => session(at(41 * 7 + i).getTime()));
    useOnboardingStore.setState({ completedAt: start.getTime() });
    vi.setSystemTime(at(150 * 7));
    expect(mesocycleWeekNow(history, 'masa')).toBe((150 % 4) + 1);
  });

  it('below the cap the first session stays the anchor, whatever is stored', () => {
    localStorage.setItem('training-start-ts', JSON.stringify(at(-21).getTime()));
    useOnboardingStore.setState({ completedAt: at(-14).getTime() });
    vi.setSystemTime(at(7));
    expect(mesocycleWeekNow([session(start.getTime())], 'masa')).toBe(2);
  });
});
