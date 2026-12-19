// One tier per plan (dp_behavioral_tier_v1). The first plan that resolves a behavioral
// tier different from the self-report writes the hysteresis stamp; every later compose
// reads it. On a young account (2-3 sessions) the hysteresis then holds the seed, so the
// stamping compose used to run on the behavioral tier while its own MRV sibling days and
// every later surface ran on the seed: the first card showed one plan, the workout
// started another. The stamping compose now decides the way every later one will.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as sched from '../../../engine/schedule/scheduleAdapter.js';
import { getTodayWorkout } from '../../lib/engineWrappers';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useProgresStore } from '../../stores/progresStore';
import { useScheduleStore } from '../../stores/scheduleStore';
import { DB } from '../../../db.js';
import { DEV_FLAGS_KEY } from '../../../util/featureFlags';

const KEY = 'profileTier_lastChange_ts';
// Wednesday, a training day of a Mon/Wed/Fri week → today + two MRV sibling days.
const TODAY = new Date(2026, 11, 16, 8, 0);

// A self-reported intermediate (85 kg) lifting beginner loads: squat 60x8, bench 55x8,
// row 45x10, RDL 60x10 all sit under the intermediate strength band → behavioral T0.
// [engineName, kg, reps, sets, rpe]
type Row = [string, number, number, number, number];
const SESSIONS: Array<{ day: Date; ex: Row[] }> = [
  { day: new Date(2026, 11, 9, 18, 0), ex: [['Barbell Back Squat (High Bar)', 60, 8, 3, 7.5], ['Flat Barbell Bench', 55, 8, 3, 8], ['Cable Row', 45, 10, 3, 7.5], ['DB Lateral Raise', 8, 12, 2, 8]] },
  { day: new Date(2026, 11, 11, 18, 0), ex: [['Romanian Deadlift', 60, 10, 3, 7.5], ['Lat Pulldown', 50, 10, 3, 8], ['Incline DB Press', 20, 10, 3, 8], ['Leg Press', 100, 10, 3, 7.5]] },
  { day: new Date(2026, 11, 12, 11, 0), ex: [['Barbell Back Squat (High Bar)', 62.5, 8, 3, 7.5], ['Flat Barbell Bench', 57.5, 8, 3, 8], ['Cable Row', 50, 10, 3, 7.5], ['DB Lateral Raise', 8, 12, 2, 8]] },
  { day: new Date(2026, 11, 14, 18, 0), ex: [['Romanian Deadlift', 62.5, 10, 3, 7.5], ['Lat Pulldown', 52.5, 10, 3, 8], ['Incline DB Press', 22, 10, 3, 8], ['Leg Press', 110, 10, 3, 7.5]] },
];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function loadAccount(nSessions: number): void {
  const logs: Array<Record<string, unknown>> = [];
  const history = SESSIONS.slice(0, nSessions).map(({ day, ex }) => {
    const start = day.getTime();
    let ts = start + 60_000;
    let sets = 0;
    let volumeKg = 0;
    const exercises = ex.map(([name, kg, reps, n, rpe], i) => {
      const done = [];
      for (let k = 1; k <= n; k++) {
        ts += 120_000;
        logs.push({ date: iso(day), ex: name, kg, reps: String(reps), rpe, session: start, set: k, sets: 1, ts, w: kg });
        done.push({ kg, rating: 'potrivit', recKg: kg, reps, timestamp: ts });
        sets++;
        volumeKg += kg * reps;
      }
      return { engineName: name, exerciseId: `ex-${i}`, exerciseName: name, sets: done, totalVolume: kg * reps * n };
    });
    return { durationMin: Math.round((ts - start) / 60_000), energyEmoji: 'green', exercises, meta: '', sets, title: 'Sesiune', ts: start, volumeKg };
  });
  DB.set('logs', logs.reverse()); // newest first, as the app stores them
  useOnboardingStore.setState({
    completed: true,
    completedAt: new Date(2026, 11, 8, 9).getTime(),
    data: { age: 29, experience: 'intermediar', focusPreset: 'balanced', frequency: '3', goal: 'masa', height: 180, sex: 'm', trainingType: 'gym', weight: 85 },
  } as never);
  useWorkoutStore.setState({
    sessionsHistory: history,
    lastSession: { ...history[history.length - 1], rating: 'normala' },
    exIdx: 0, setIdx: 0, phase: 'idle', history: {}, sessionStart: null,
  } as never);
  useProgresStore.setState({ weightLog: [], bodyData: [] } as never);
  useScheduleStore.setState({ days: ['training', 'rest', 'training', 'rest', 'training', 'rest', 'rest'], weekStartISO: '2026-12-14', editMode: false });
}

let composes: Array<{ day: string; tier: unknown; sibling: boolean }> = [];

beforeEach(() => {
  localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_behavioral_tier_v1: true, dp_mrv_ceiling_v1: true, plan_cache_v1: true }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TODAY);
  composes = [];
  const real = sched.getDailyWorkout;
  vi.spyOn(sched, 'getDailyWorkout').mockImplementation(async (userState, now, options) => {
    composes.push({
      day: iso(now as Date),
      tier: (userState as { profileTier?: unknown }).profileTier,
      sibling: (options as { _mrvRecompute?: boolean } | undefined)?._mrvRecompute === true,
    });
    return real(userState, now, options);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const shape = (p: Awaited<ReturnType<typeof getTodayWorkout>>) =>
  p?.exercises.map((e) => `${e.engineName ?? e.name}x${e.sets}`);

describe('behavioral tier: one decision per plan', () => {
  it('young account: the stamping plan, its sibling days and the next surface share one tier', async () => {
    loadAccount(2);
    expect(DB.get(KEY)).toBeNull();

    const first = await getTodayWorkout({});
    const firstBuild = composes;
    composes = [];
    expect(DB.get<number>(KEY)).toBe(TODAY.getTime()); // the stamp is still written once
    expect(firstBuild.some((c) => c.sibling)).toBe(true); // the MRV week recompose ran
    // Hysteresis holds the self-report until 4 sessions: every day of the week agrees.
    expect([...new Set(firstBuild.map((c) => c.tier))]).toEqual(['T1']);

    // The stamp changed storage → the next surface (workout screen) recomposes.
    const next = await getTodayWorkout({});
    expect(composes.length).toBeGreaterThan(0);
    expect([...new Set(composes.map((c) => c.tier))]).toEqual(['T1']);
    expect(shape(next)).toEqual(shape(first));
  });

  it('past the hysteresis window the first plan still takes the behavioral tier', async () => {
    loadAccount(4);
    await getTodayWorkout({});
    expect(DB.get<number>(KEY)).toBe(TODAY.getTime());
    expect(composes.some((c) => c.sibling)).toBe(true);
    expect([...new Set(composes.map((c) => c.tier))]).toEqual(['T0']);
  });
});
