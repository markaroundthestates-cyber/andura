// The 48 ordinary histories of dp.stackTop.test.js through the real plan: with the assisted-to-free
// question, the lighter first set after a break or the milder cut for a lift left out on or off,
// the whole workout is the same.

import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { ordinaryHistories } from '../../../engine/__tests__/helpers/ordinaryHistories.js';
import type { LastSessionSummary } from '../../stores/workoutStore';

const DAY = 86400000;
type History = ReturnType<typeof ordinaryHistories>[number];
type Row = { ts: number; w: number; reps: number; session: number };

async function plan(h: History, at: number, flags: Record<string, boolean>) {
  h.setup();
  vi.setSystemTime(at);
  localStorage.setItem('_devFlags', JSON.stringify(flags));
  localStorage.setItem('logs', JSON.stringify(h.rows));
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '5', experience: 'intermediar', weight: 80, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: h.now - 90 * DAY,
  });
  const rows = h.rows as Row[];
  const sessions = [...new Set(rows.map((r) => r.session))].map((id) => {
    const sets = rows.filter((r) => r.session === id).reverse();
    return {
      title: 'Antrenament', meta: '', ts: sets.at(-1)!.ts,
      exercises: [{ exerciseId: h.ex, exerciseName: h.ex, engineName: h.ex, totalVolume: 0, peakOneRM: 0,
        sets: sets.map((r) => ({ kg: r.w, reps: r.reps, rating: 'potrivit' as const, timestamp: r.ts })) }],
    } as LastSessionSummary;
  }).sort((a, b) => a.ts - b.ts);
  useWorkoutStore.setState({ history: {}, sessionsHistory: sessions, lastSession: null, sessionTimeBudgetMin: null });
  return composePlannedWorkoutToday(new Date(at));
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

const FLAGS = ['dp_assisted_to_free_v1', 'dp_first_back_set_v1', 'dp_return_lift_only_v1', 'dp_return_sibling_loaded_v1', 'dp_transfer_isolation_wall_v1', 'dp_pregap_top_set_v1', 'dp_return_ramp_shown_v1', 'dp_finisher_sets_v1', 'dp_no_bar_no_bar_lifts_v1', 'dp_bodyweight_ladder_v1'];
const OFF = Object.fromEntries(FLAGS.map((f) => [f, false]));

it('48 histories, the first day that plans their lift (else the first training day): the same workout with each flag', async () => {
  let compared = 0;
  let withLift = 0;
  const differ: string[] = [];
  for (const h of ordinaryHistories()) {
    let day: { at: number; off: NonNullable<Awaited<ReturnType<typeof plan>>> } | null = null;
    for (let d = 0; d < 7; d++) {
      const at = h.now + d * DAY;
      const off = await plan(h, at, OFF);
      if (!off?.exercises.length) continue;
      const his = off.exercises.some((e) => e.engineName === h.ex);
      if (his || !day) day = { at, off };
      if (his) { withLift++; break; }
    }
    if (!day) continue;
    for (const flag of FLAGS) {
      const on = await plan(h, day.at, { ...OFF, [flag]: true });
      if (JSON.stringify(on) !== JSON.stringify(day.off)) differ.push(`${flag} ${h.ex} ${JSON.stringify(h.sessions)}`);
    }
    compared++;
  }
  expect(differ).toEqual([]);
  expect(compared).toBe(48);
  expect(withLift).toBeGreaterThanOrEqual(40);
}, 120000);
