// dp_finisher_sets_v1 through the real log writer, the learners behind it and the real plan: six
// weeks of the same lifter, with and without what he adds after his sets of one lift.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { readLiftTrends } from '../../lib/liftTrends';
import { whyForExercise } from '../../lib/whyReason';
import { persistSessionLogs } from '../../stores/workoutStore.logic';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';
import { DB } from '../../../db.js';
import { DP } from '../../../engine/dp.js';
import { doneVolumeByGroupThisWeek } from '../../../engine/schedule/intraWeekVolume.js';

const DAY = 86400000;
const T0 = new Date('2026-06-01T18:00:00').getTime(); // a Monday
const NOW = T0 + 42 * DAY;
const SQUAT = 'Barbell Back Squat (High Bar)';
type Extra = 'pump' | 'drop' | 'side' | 'superset';
type LoggedSet = { kg: number; reps: number; rating: 'usor' | 'potrivit' | 'greu'; timestamp: number; recKg?: number };

const PROGRAM: [number, [string, number, number, number][]][] = [
  [0, [['Flat Barbell Bench', 80, 2.5, 8], ['Cable Row', 60, 5, 9], ['Cable Lateral Raise', 10, 2.5, 12], ['Cable Curl', 25, 2.5, 10]]],
  [1, [[SQUAT, 100, 5, 7], ['Leg Curl', 45, 5, 10], ['Lat Pulldown', 60, 5, 9]]],
];
/** The lift he adds light work on after `target`: one from his other day. */
const SIDE: Record<string, [string, number]> = { [SQUAT]: ['Cable Row', 35], 'Leg Curl': ['Cable Curl', 12.5] };
const r25 = (kg: number) => Math.round(kg / 2.5) * 2.5;

function train(target: string, extra: Extra | null, on = true) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_finisher_sets_v1: on }));
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 80, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: T0 - 90 * DAY,
  });
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null, sessionTimeBudgetMin: null });
  const sessions: LastSessionSummary[] = [];
  for (let week = 0; week < 6; week++) for (const half of [0, 3]) for (const [day, lifts] of PROGRAM) {
    const start = T0 + (week * 7 + half + day) * DAY;
    let t = start;
    const exercises: { name: string; sets: LoggedSet[] }[] = [];
    for (const [name, base, step, low] of lifts) {
      const kg = base + step * Math.floor(week / 3);
      const reps = low + (week % 3);
      const sets: LoggedSet[] = [[reps + 1, 'potrivit'], [reps, 'potrivit'], [reps, 'greu']].map(([n, rating]) => (
        { kg, reps: n as number, rating: rating as LoggedSet['rating'], timestamp: t += 150000, recKg: kg }));
      exercises.push({ name, sets });
      if (name !== target) continue;
      const [other, otherKg] = SIDE[target]!;
      if (extra === 'pump') sets.push({ kg: r25(kg * 0.5), reps: 30, rating: 'potrivit', timestamp: t += 170000 });
      if (extra === 'drop') for (const [q, n] of [[0.8, 8], [0.6, 10], [0.45, 10]] as const) sets.push({ kg: r25(kg * q), reps: n, rating: 'greu', timestamp: t += 35000 });
      if (extra === 'side') exercises.push({ name: other, sets: [{ kg: otherKg, reps: 20, rating: 'potrivit', timestamp: t += 150000 }] });
      if (extra === 'superset') exercises.push({ name: other, sets: sets.map((s) => ({ kg: otherKg, reps: 20, rating: 'potrivit', timestamp: s.timestamp + 60000 })) });
    }
    const summary = { title: 'x', meta: '', ts: t, durationMin: Math.round((t - start) / 60000),
      exercises: exercises.map((e) => ({ exerciseId: e.name, exerciseName: e.name, engineName: e.name, totalVolume: 0, peakOneRM: 0, sets: e.sets })) } as LastSessionSummary;
    vi.setSystemTime(t + 60000);
    persistSessionLogs(summary, start);
    sessions.push(summary);
    useWorkoutStore.setState({ sessionsHistory: [...sessions], lastSession: summary });
  }
  return sessions;
}

/** The coming week: every lift of every day, with its loads, sets, rest and reason. */
async function comingWeek() {
  const days: string[] = [];
  for (let d = 0; d < 7; d++) {
    vi.setSystemTime(NOW + d * DAY);
    const plan = await composePlannedWorkoutToday(new Date(NOW + d * DAY));
    for (const e of plan?.exercises ?? []) days.push(JSON.stringify([d, e.engineName, e.sets, e.targetKg, e.targetReps, e.restSec, e.setTargets, whyForExercise(e)]));
  }
  return days;
}
const next = (ex: string) => { vi.setSystemTime(NOW); const r = DP.getSmartRecommendation(ex, 85, undefined, NOW); return [r.kg, r.repsTarget, r.status]; };
const quads = (s: LastSessionSummary[]) => (doneVolumeByGroupThisWeek(s, T0 + 35 * DAY, NOW - 1) as Record<string, number>).quads;

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); });

describe.each([SQUAT, 'Leg Curl'])('%s', (target) => {
  it('the coming week, the next loads and what was learned are those of the same weeks without the extra work', async () => {
    const read = async () => ({ week: await comingWeek(), target: next(target), side: next(SIDE[target]![0]), trends: readLiftTrends(NOW),
      learned: ['dp-temperament', 'dp-recovery-constants', 'dp-learned-volume', 'dp-equipment-ladder', 'dp-fatigue-curve'].map((k) => DB.get(k)) });
    train(target, null);
    const plain = await read();
    expect(plain.week.length).toBeGreaterThan(10);
    for (const extra of ['pump', 'drop', 'side', 'superset'] as const) {
      train(target, extra);
      expect(await read(), extra).toEqual(plain);
    }
  }, 120000);

  it('without the rule the coming week changes for each of them', async () => {
    train(target, null, false);
    const plain = await comingWeek();
    for (const extra of ['pump', 'drop', 'side', 'superset'] as const) {
      train(target, extra, false);
      expect(await comingWeek(), extra).not.toEqual(plain);
    }
  }, 120000);
});

it('the week still counts the work he did', () => {
  const plain = quads(train(SQUAT, null))!;
  expect(quads(train(SQUAT, 'pump'))).toBeGreaterThan(plain);
  expect(DB.get('logs')).toHaveLength(6 * 2 * (4 * 3 + 3 * 3 + 1));
});
