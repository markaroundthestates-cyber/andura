// dp_first_back_set_v1 — first day back after weeks off, through the real plan: each main lift
// opens with one lighter set, in the same number of sets and with the same work.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { plannedSet } from '../../lib/sessionLoad';
import { whyForExercise } from '../../lib/whyReason';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { warmupRampFor } from '../../../engine/warmupRamp.js';
import { DP } from '../../../engine/dp.js';
import { firstBackSet } from '../../../engine/dp/firstBackSet.js';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { getPrevWeightGym } from '../../../config/weights.js';
import type { LastSessionSummary } from '../../stores/workoutStore';
import type { PlannedExercise } from '../../lib/engineWrappers';

const MONDAY = new Date('2026-11-02T18:00:00');
const DAY = 86400000;
const SQUAT = 'Barbell Back Squat (High Bar)';
type SetRow = [kg: number, reps: number, rk?: number];
type Lift = [name: string, sets: SetRow[]];
const three = (kg: number, reps: number): SetRow[] => [[kg, reps], [kg, reps], [kg, reps]];

const PUSH: Lift[] = [['Flat DB Press', three(30, 9)], ['Machine Shoulder Press', three(60, 9)], ['DB Lateral Raise', three(8, 14)]];
const PULL: Lift[] = [['Lat Pulldown', three(65, 10)], ['Cable Row', three(70, 9)], ['Cable Curl', three(25, 11)]];
const LEGS: Lift[] = [[SQUAT, three(90, 8)], ['Leg Press', three(160, 10)], ['Romanian Deadlift', three(90, 9)], ['Leg Curl', three(45, 12)]];

function done(daysAgo: number, lifts: Lift[]): LastSessionSummary {
  const ts = MONDAY.getTime() - daysAgo * DAY;
  return {
    title: 'Antrenament', meta: '', ts,
    exercises: lifts.map(([engineName, sets]) => ({
      exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 0, peakOneRM: 0,
      sets: sets.map(([kg, reps, rk], i) => ({ kg, reps, rk: rk ?? kg, rating: 'potrivit' as const, timestamp: ts - (sets.length - i) * 180000 })),
    })),
  } as LastSessionSummary;
}
/** Four weeks of push / pull / legs, the last session `off` days before Monday. */
const history = (off: number): LastSessionSummary[] => [0, 7, 14, 21].flatMap((w) => [done(off + w + 4, PUSH), done(off + w + 2, PULL), done(off + w, LEGS)]);

function store(sessions: LastSessionSummary[], flags: Record<string, boolean>) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify(flags));
  const logs = sessions.flatMap((s) => s.exercises!.flatMap((e) => e.sets.map((x, i) => ({
    ex: e.engineName!, w: x.kg, kg: x.kg, reps: String(x.reps), set: i + 1, sets: 1, rpe: 7.5, rk: (x as { rk?: number }).rk, ts: x.timestamp!, session: s.ts,
  }))));
  localStorage.setItem('logs', JSON.stringify(logs.sort((a, b) => b.ts - a.ts)));
}
async function plan(sessions: LastSessionSummary[], at: Date, on: boolean): Promise<PlannedExercise[]> {
  vi.setSystemTime(at);
  store(sessions, { dp_first_back_set_v1: on });
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '5', experience: 'intermediar', weight: 84, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: MONDAY.getTime() - 90 * DAY,
  });
  useWorkoutStore.setState({ history: {}, sessionsHistory: [...sessions].sort((a, b) => a.ts - b.ts), lastSession: null, sessionTimeBudgetMin: null });
  return (await composePlannedWorkoutToday(at).catch(() => null))?.exercises ?? [];
}
const work = (e: PlannedExercise) => Array.from({ length: e.sets }, (_, k) => plannedSet(e, k)).reduce((n, s) => n + s.kg * s.reps, 0);
const isMain = (e: PlannedExercise) => getExerciseMetadata(e.engineName!)?.tier === 1;
const days = [0, 1, 2, 4, 5].map((d) => new Date(MONDAY.getTime() + d * DAY));

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('the first day back after five weeks', () => {
  it('main lifts open lighter; same sets, same working load, no less work', async () => {
    const seen: string[] = [];
    for (const at of days) {
      const on = await plan(history(35), at, true);
      const off = await plan(history(35), at, false);
      expect(on.map((e) => [e.engineName, e.sets, e.targetKg, e.targetReps])).toEqual(off.map((e) => [e.engineName, e.sets, e.targetKg, e.targetReps]));
      on.forEach((e, i) => {
        if (!e.firstBack) return expect(e).toEqual(off[i]);
        const [first, second] = [plannedSet(e, 0), plannedSet(e, 1)];
        seen.push(`${e.engineName} ${first.kg}x${first.reps} ${second.kg}x${second.reps} s${e.sets} was ${plannedSet(off[i]!, 0).kg}x${plannedSet(off[i]!, 0).reps}`);
        expect(isMain(e)).toBe(true);
        if (i === 0) expect(warmupRampFor(e.targetKg, { exerciseName: e.engineName! })).toEqual([]);
        expect(first.kg).toBeLessThan(second.kg);
        expect(second.kg).toBe(e.targetKg);
        expect(work(e)).toBeGreaterThanOrEqual(work(off[i]!) * 0.98);
        expect(whyForExercise(e)).toBe('why.reason.returnFirstSet');
      });
    }
    expect(seen).toContain('Cable Row 40x11 45x9 s2 was 45x9');
    expect(seen).toContain('Machine Shoulder Press 35x12 40x10 s2 was 40x10');
    expect(seen).toContain('Romanian Deadlift 50x12 60x10 s3 was 60x10');
  });

  it('ordinary weeks and a week off: the same plan', async () => {
    for (const off of [3, 9]) for (const at of days) {
      const on = await plan(history(off), at, true);
      expect(on.some((e) => e.firstBack)).toBe(false);
      expect(on).toEqual(await plan(history(off), at, false));
    }
  });
});

describe('that set is not read back', () => {
  /** Cable Row for weeks at 70 kg, five weeks off, then the day back and maybe one more. */
  const back = (sets: SetRow[]) => [...history(38), done(3, [['Cable Row', sets]])];
  const LIGHT: SetRow[] = [[40, 10, 40], [45, 9, 45], [45, 9, 45]];
  const PLAIN: SetRow[] = [[45, 9, 45], [45, 9, 45], [45, 9, 45]];
  const next = (sets: SetRow[], on = true) => { vi.setSystemTime(MONDAY); store(back(sets), { dp_first_back_set_v1: on }); return DP.getSmartRecommendation('Cable Row', null, null, MONDAY.getTime()); };

  it.each([3, 2])('the next session is the one straight sets would have brought (%i sets)', (n) => {
    const said = (sets: SetRow[]) => { const r = next(sets.slice(0, n)); return [r.kg, r.repsTarget, r.status, r.setsAdjust]; };
    expect(said(LIGHT)).toEqual(said(PLAIN));
  });

  it('its row is left out of what is learned, the others stay', () => {
    next(PLAIN);
    expect(DP.getLogs('Cable Row', 3).map((l: { w?: number }) => l.w)).toEqual([45, 45, 45]);
    next(LIGHT);
    expect(DP.getLogs('Cable Row', 3).map((l: { w?: number }) => l.w)).toEqual([45, 45, 70]);
    next(LIGHT, false);
    expect(DP.getLogs('Cable Row', 3).map((l: { w?: number }) => l.w)).toEqual([45, 45, 40]);
  });

  it('a first set he made lighter by himself, without being asked, still counts', () => {
    next([[40, 10, 45], [45, 9, 45], [45, 9, 45]]);
    expect(DP.getLogs('Cable Row', 3).map((l: { w?: number }) => l.w)).toEqual([45, 45, 40]);
  });
});

describe('the lighter load', () => {
  const at = (kg: number, reps: number, ex = 'Cable Row') => { localStorage.clear(); return firstBackSet(kg, reps, (k) => getPrevWeightGym(k, ex)); };
  it('about a tenth less on a real pin, with the reps that keep the work', () => {
    expect(at(45, 8)).toEqual({ kg: 40, reps: 9 });
    expect(at(65, 10, SQUAT)!.kg).toBeLessThanOrEqual(58.5);
  });
  it('none on the lightest pin, nor when the pin below is a big drop', () => {
    expect(firstBackSet(10, 8, (k) => k)).toBeNull();
    expect(firstBackSet(20, 8, () => 10)).toBeNull();
  });
});
