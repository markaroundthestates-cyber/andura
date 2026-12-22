// Crimson Athlete widget snapshot: built from values the app already has, never
// invented; each day state handled; signed out = nothing to show.

const mockAuth = { uid: 'u1' as string | null };
jest.mock('../../../src/auth.js', () => ({ getAuthState: () => (mockAuth.uid ? { uid: mockAuth.uid } : null) }));

const mockPlan = {
  sessionType: 'PUSH',
  exercises: [
    { engineName: 'Flat Barbell Bench', sets: 4 },
    { engineName: 'DB Shoulder Press', sets: 4 },
    { engineName: 'Pushdown', sets: 2 },
  ],
};
const mockGetTodayWorkout = jest.fn(async () => mockPlan as unknown);
jest.mock('../../../src/react/lib/engineWrappers', () => {
  const actual = jest.requireActual('../../../src/react/lib/engineWrappers');
  return {
    ...actual,
    getTodayWorkout: (...a: unknown[]) => mockGetTodayWorkout(...(a as [])),
    getUserReadinessScore: () => 85,
    getNutritionTargetsToday: async () => ({ kcalTarget: 1788, proteinTargetG: 160 }),
  };
});
const mockSetSnapshot = jest.fn(async (_json: string) => {});
jest.mock('../../modules/athlete-widget', () => ({
  athleteWidgetAvailable: () => true,
  setAthleteWidgetSnapshot: (json: string) => mockSetSnapshot(json),
  clearAthleteWidget: async () => {},
  getAthleteWidgetSnapshot: () => null,
  ensureAthleteWidgetMidnight: () => mockEnsureMidnight(),
}));
const mockEnsureMidnight = jest.fn(async () => {});
jest.mock('../../../src/react/lib/displayTargetGuard', () => ({ guardDisplayTarget: (k: number) => ({ kcal: k }) }));
jest.mock('../../../src/react/lib/userTdee', () => ({ readUserMaintenanceTDEE: () => 2300 }));
jest.mock('../../../src/react/lib/nutritionObservations', () => ({ readBayesianNutritionContext: () => ({}) }));

import {
  buildAthleteWidgetSnapshot,
  refreshAthleteWidget,
  refreshAthleteWidgetLight,
  markAthleteWidgetActive,
  resetAthleteWidget,
  installAthleteWidget,
} from '../athleteWidget';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { useNutritionStore } from '../../../src/react/stores/nutritionStore';
import { useProgresStore } from '../../../src/react/stores/progresStore';
import { useScheduleStore } from '../../../src/react/stores/scheduleStore';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { tod } from '../../../src/db.js';

const todayIdx = (new Date().getDay() + 6) % 7;
function days(todayKind: 'training' | 'rest') {
  return Array.from({ length: 7 }, (_, i) => (i === todayIdx ? todayKind : 'training'));
}

beforeEach(() => {
  mockAuth.uid = 'u1';
  mockGetTodayWorkout.mockClear();
  useWorkoutStore.setState({ sessionStart: null, sessionsHistory: [] } as never);
  useNutritionStore.setState({ dailyLog: [] } as never);
  useProgresStore.setState({ weightLog: [] } as never);
  useScheduleStore.setState({ days: days('training') } as never);
});

describe('buildAthleteWidgetSnapshot', () => {
  it('classes only → no gym workout and no rest day', async () => {
    const before = useOnboardingStore.getState().data;
    useOnboardingStore.setState({ data: { ...before, trainingType: 'aerobic' } });
    expect((await buildAthleteWidgetSnapshot())?.workout).toEqual({ state: 'unknown' });
    useScheduleStore.setState({ days: days('rest') } as never);
    expect((await buildAthleteWidgetSnapshot())?.workout).toEqual({ state: 'unknown' });
    useOnboardingStore.setState({ data: before });
  });

  it('signed out → nothing (the widget is cleared)', async () => {
    mockAuth.uid = null;
    expect(await buildAthleteWidgetSnapshot()).toBeNull();
  });

  it('planned day: short title, focus groups, real numbers, today\'s date', async () => {
    useNutritionStore.setState({ dailyLog: [{ dateISO: tod(), kcal: 1400 }] } as never);
    useProgresStore.setState({ weightLog: [
      { kg: 78.1, date: '2026-12-01', ts: 1 },
      { kg: 77.43, date: '2026-12-15', ts: 2 },
    ] } as never);
    const s = await buildAthleteWidgetSnapshot();
    expect(s).toMatchObject({
      uid: 'u1',
      date: tod(),
      readiness: 85,
      workout: { state: 'planned', title: 'Push' },
      weight: { kg: 77.4, date: '2026-12-15' },
      kcal: { consumed: 1400, target: 1788 },
    });
    expect(s?.workout.sub).toMatch(/Chest/);
    expect(s?.labels.remaining).toContain('{n}');
  });

  it('missing values stay null (rendered as —), never a fallback number', async () => {
    const s = await buildAthleteWidgetSnapshot();
    expect(s?.kcal.consumed).toBeNull();
    expect(s?.weight).toEqual({ kg: null, date: null });
  });

  it('rest day: rest state, no re-plan', async () => {
    useScheduleStore.setState({ days: days('rest') } as never);
    const s = await buildAthleteWidgetSnapshot();
    expect(s?.workout).toEqual({ state: 'rest' });
    expect(mockGetTodayWorkout).not.toHaveBeenCalled();
  });

  it('session saved today: done, titled from what was trained', async () => {
    useWorkoutStore.setState({ sessionsHistory: [{
      ts: Date.now(), title: 'Workout', sets: 2,
      exercises: [{ exerciseName: 'Leg Press', engineName: 'Leg Press', sets: [{ kg: 100, reps: 10 }] }],
    }] } as never);
    const s = await buildAthleteWidgetSnapshot();
    expect(s?.workout.state).toBe('done');
    expect(mockGetTodayWorkout).not.toHaveBeenCalled();
  });

  it('session under way: active', async () => {
    useWorkoutStore.setState({ sessionStart: Date.now() - 60_000 } as never);
    const s = await buildAthleteWidgetSnapshot();
    expect(s?.workout).toMatchObject({ state: 'active', title: 'Push' });
  });
});

describe('handing the snapshot to the widget', () => {
  beforeEach(async () => {
    await resetAthleteWidget();
    mockSetSnapshot.mockClear();
  });

  it('an account that signed out while the snapshot was being built is never written back', async () => {
    let release: (v: unknown) => void = () => {};
    mockGetTodayWorkout.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const pending = refreshAthleteWidget();
    await Promise.resolve();
    mockAuth.uid = null; // sign-out lands mid-build
    release(mockPlan);
    await pending;
    expect(mockSetSnapshot).not.toHaveBeenCalled();
  });

  it('after a session start, the next sync patch rebuilds in full (a pause/discard leaves no stale "In session")', async () => {
    await refreshAthleteWidget();
    expect(mockSetSnapshot).toHaveBeenCalledTimes(1);
    markAthleteWidgetActive();
    mockGetTodayWorkout.mockClear();
    await refreshAthleteWidgetLight();
    expect(mockGetTodayWorkout).toHaveBeenCalled();
    const last = JSON.parse(mockSetSnapshot.mock.calls[mockSetSnapshot.mock.calls.length - 1]![0]);
    expect(last.workout.state).toBe('planned');
  });
});

it('app start re-arms the midnight redraw (a force-stop drops the alarm)', () => {
  installAthleteWidget();
  expect(mockEnsureMidnight).toHaveBeenCalledTimes(1);
});
