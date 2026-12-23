// dp_first_back_set_v1 — first day back after weeks off, through the real plan: each main lift
// of three sets or more opens with a lighter one, in the same number of sets and with the same work.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { plannedSet } from '../../lib/sessionLoad';
import { whyForExercise } from '../../lib/whyReason';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { warmupRampFor } from '../../../engine/warmupRamp.js';
import { DP } from '../../../engine/dp.js';
import { firstBackSet, openLighter } from '../../../engine/dp/firstBackSet.js';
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
    const kept: string[] = [];
    for (const at of days) {
      const on = await plan(history(35), at, true);
      const off = await plan(history(35), at, false);
      expect(on.map((e) => [e.engineName, e.sets, e.targetKg, e.targetReps])).toEqual(off.map((e) => [e.engineName, e.sets, e.targetKg, e.targetReps]));
      on.forEach((e, i) => {
        const plain = off[i]!;
        const back = plain.recReason?.status === 'RETURN DELOAD';
        const ramped = i === 0 && warmupRampFor(e.targetKg, { exerciseName: e.engineName! }).length > 0;
        expect(!!e.firstBack, `${e.engineName} s${e.sets}`).toBe(back && isMain(e) && e.sets >= 3 && !ramped);
        if (!e.firstBack) {
          if (back) { kept.push(`${e.engineName} s${e.sets}`); expect(whyForExercise(e)).toBe('why.reason.returnDeload'); }
          return expect(e).toEqual(plain);
        }
        const [first, second] = [plannedSet(e, 0), plannedSet(e, 1)];
        seen.push(`${e.engineName} ${first.kg}x${first.reps} ${second.kg}x${second.reps} s${e.sets} was ${plannedSet(off[i]!, 0).kg}x${plannedSet(off[i]!, 0).reps}`);
        expect(first.kg).toBeLessThan(second.kg);
        expect(second.kg).toBe(e.targetKg);
        expect(work(e)).toBeGreaterThanOrEqual(work(off[i]!) * 0.98);
        expect(whyForExercise(e)).toBe('why.reason.returnFirstSet');
      });
    }
    expect(seen).toEqual(['Romanian Deadlift 50x12 60x10 s3 was 60x10']);
    expect(kept).toContain('Cable Row s2');
    expect(kept).toContain('Machine Shoulder Press s2');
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
  it('from three sets up, on the final sets; else the lift as it was, without the mark', () => {
    const lift = (sets: number, more: object = {}) => ({ sets, targetKg: 45, targetReps: 8, firstBack: true as const, ...more });
    const open = (e: ReturnType<typeof lift>, ramped = false) => openLighter(e, (k) => k - 5, ramped);
    const { firstBack: _two, ...two } = lift(2);
    const { firstBack: _three, ...three3 } = lift(3);
    expect(open(lift(2))).toEqual(two);
    expect(open(lift(3), true)).toEqual(three3);
    expect(open(lift(3))).toEqual({ ...lift(3), openKg: 40, openReps: 9 });
    const his = [{ kg: 45, reps: 8 }, { kg: 40, reps: 10 }, { kg: 35, reps: 12 }];
    expect(open(lift(3, { setTargets: his }))).toEqual(lift(3, { setTargets: [{ kg: 40, reps: 9 }, his[0], his[1]] }));
    expect(open(lift(2, { setTargets: his }))).toEqual({ ...two, setTargets: his });
  });
  it('none on the lightest pin, nor when the pin below is a big drop', () => {
    expect(firstBackSet(10, 8, (k) => k)).toBeNull();
    expect(firstBackSet(20, 8, () => 10)).toBeNull();
  });
});
