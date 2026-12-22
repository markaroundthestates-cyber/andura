// dp_no_limit_full_session_v1 (founder 2026-12-22) — no minutes picked = the whole planned
// session. Real plan path, first session of the week.

import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const MONDAY = new Date('2026-11-02T10:00:00');
const FULLBODY_2D = { age: 35, sex: 'm', goal: 'masa', frequency: '2', experience: 'intermediar', weight: 85, height: 180 };
const SENIOR_3D = { age: 63, sex: 'f', goal: 'mentenanta', frequency: '3', experience: 'incepator', weight: 70, height: 163 };
const BEGINNER_3D = { age: 28, sex: 'm', goal: 'masa', frequency: '3', experience: 'incepator', weight: 78, height: 178 };

async function day(data: object, on: boolean, minutes: number | null) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_no_limit_full_session_v1: on }));
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null, sessionTimeBudgetMin: minutes });
  useOnboardingStore.setState({
    data: { trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null, refusedPatterns: [], ...data } as never,
    completed: true,
    completedAt: MONDAY.getTime(),
  });
  const plan = await composePlannedWorkoutToday(MONDAY);
  const rows = (plan?.exercises ?? []).map((e) => `${e.engineName}|${e.sets}`);
  const sets = (plan?.exercises ?? []).reduce((n, e) => n + e.sets, 0);
  return { rows, sets, min: plan?.estimatedDuration ?? 0 };
}

describe('dp_no_limit_full_session_v1', () => {
  beforeEach(() => useWorkoutStore.setState({ sessionTimeBudgetMin: null }));

  it('no limit: the sets the 75-minute cap took are back, no exercise is added', async () => {
    const off = await day(FULLBODY_2D, false, null);
    const on = await day(FULLBODY_2D, true, null);
    expect(off.min).toBeLessThanOrEqual(75);
    expect(on.sets).toBeGreaterThan(off.sets);
    expect(on.rows).toHaveLength(off.rows.length);
  });

  it('45 minutes picked: the same trimmed day as before', async () => {
    const off = await day(FULLBODY_2D, false, 45);
    const on = await day(FULLBODY_2D, true, 45);
    expect(on).toEqual(off);
    expect(on.min).toBeLessThanOrEqual(45);
  });

  it('60+ and beginner days were under the cap: identical', async () => {
    for (const p of [SENIOR_3D, BEGINNER_3D]) {
      expect(await day(p, true, null)).toEqual(await day(p, false, null));
    }
  });
});
