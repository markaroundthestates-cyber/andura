// "Am uitat un set": added afterwards, it counts like the others and leaves everything else alone.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const BENCH = 'Incline Barbell Bench';
const ROW = 'Seated Cable Row';
const ex = (id: string, engineName: string, targetKg: number) => ({ id, name: engineName, engineName, sets: 3, targetKg, targetReps: 8, restSec: 120 });
const PLAN = {
  workoutTitle: 'Push', exerciseCount: 3, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [ex('a', BENCH, 60), ex('b', ROW, 50), ex('c', 'Leg Press', 120)],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { ToastViewport } from '../../../components/Toast';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { buildLogEntriesFromSummary } from '../../../stores/workoutStore.logic';
import { toast } from '../../../lib/toast';
import { DB } from '../../../../db.js';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const MIN = 60_000;
const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const tap = async (id: string) => { fireEvent.click(screen.getByTestId(id)); await settle(); };
const rate = async (r: string) => { fireEvent.click(document.querySelector(`[data-rating="${r}"]`)!); await settle(); };
const sets = (name: string, kg: number, ts: number[]) => ts.map((timestamp) => ({ kg, reps: 8, rating: 'potrivit' as const, timestamp, engineName: name, exerciseName: name }));
const plan = (sessionStart: number) => ({ sessionStart, list: PLAN.exercises });

async function open(state: Record<string, unknown>) {
  const sessionStart = Date.now() - 40 * MIN;
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart, phase: 'logging', ...state } as never);
  render(<MemoryRouter><Workout /><ToastViewport /></MemoryRouter>);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}

beforeEach(() => {
  toast.clear?.();
  localStorage.clear();
  _resetI18nCache(); setLocale('ro');
  DB.set('logs', [2, 5].map((d) => ({ ex: BENCH, w: 60, reps: 8, rpe: 7.5, ts: Date.now() - d * 86_400_000, session: Date.now() - d * 86_400_000, set: 1 })));
  DB.set('session-bias', {}); DB.set('dp-cal-factors', {});
});
afterEach(() => { _resetI18nCache(); });

describe('a forgotten set', () => {
  it('three taps in Romanian; a record is a record; "Anuleaza" takes it back', async () => {
    const now = Date.now();
    await open({ history: { 0: sets(BENCH, 60, [now - 20 * MIN, now - 17 * MIN, now - 14 * MIN]), 1: sets(ROW, 50, [now - 2 * MIN]) }, exIdx: 1 });
    const before = st().history;
    await tap('workout-menu-trigger');
    expect(screen.getByTestId('workout-menu-late-set').textContent).toContain('Am uitat un set');
    await tap('workout-menu-late-set');
    fireEvent.change(screen.getByTestId('kg-input'), { target: { value: '65' } });
    await rate('potrivit');
    expect(st().history[0]!.at(-1)).toMatchObject({ kg: 65, late: true, timestamp: now - 14 * MIN + 165_000 });
    expect(st()).toMatchObject({ prHit: true, prData: { kg: 65 } });
    expect(DB.get('dp-cal-factors')).toEqual({});
    fireEvent.click(screen.getByText('Anuleaza'));
    await settle();
    expect(st()).toMatchObject({ history: before, prHit: false });
  });

  it('a double tap adds it once', async () => {
    const now = Date.now();
    await open({ history: { 0: sets(BENCH, 60, [now - 20 * MIN]), 1: sets(ROW, 50, [now - 9 * MIN, now - 6 * MIN, now - 3 * MIN]) }, exIdx: 2 });
    await tap('workout-menu-trigger');
    await tap('workout-menu-late-set');
    const right = document.querySelector<HTMLElement>('[data-rating="potrivit"]')!;
    act(() => { right.click(); right.click(); });
    await settle();
    expect(st().history[1]).toHaveLength(4);
  });

  it('a typo is asked about once, as on the workout', async () => {
    const now = Date.now();
    await open({ history: { 0: sets(BENCH, 60, [now - 20 * MIN]) , 1: sets(ROW, 50, [now - 9 * MIN, now - 6 * MIN, now - 3 * MIN]) }, exIdx: 2 });
    await tap('workout-menu-trigger');
    await tap('workout-menu-late-set');
    fireEvent.change(screen.getByTestId('kg-input'), { target: { value: '500' } });
    await rate('potrivit');
    expect(screen.getByTestId('late-set-error')).toBeTruthy();
    expect(st().history[1]).toHaveLength(3);
  });

  it('the sets around it keep their rest: none is marked as rushed because of its guessed time', () => {
    const now = Date.now();
    const sessionStart = now - 30 * MIN;
    const run = (late: boolean) => {
      useWorkoutStore.setState({
        ...useWorkoutStore.getInitialState(), sessionStart, sessionExercises: plan(sessionStart),
        history: {
          0: [...sets(BENCH, 60, [now - 12 * MIN]), ...(late ? [{ ...sets(BENCH, 60, [now - 50_000])[0]!, late: true as const }] : [])],
          1: sets(ROW, 50, [now - 8 * MIN]),
        },
      } as never);
      st().logSet(0, { ...sets(BENCH, 60, [now])[0]! });
      return st().history[0]!.at(-1)!.shortRest;
    };
    expect(run(true)).toBeUndefined();
    // Without the mark on it, the same time does read as a rushed set.
    useWorkoutStore.setState({ history: { 0: sets(BENCH, 60, [now - 60_000]) } });
    st().logSet(0, { ...sets(BENCH, 60, [now])[0]! });
    expect(st().history[0]!.at(-1)!.shortRest).toBe(true);
  });

  it('reaches the durable log like any other set, in its place', async () => {
    const now = Date.now();
    await open({ history: { 0: sets(BENCH, 60, [now - 20 * MIN, now - 17 * MIN]), 1: sets(ROW, 50, [now - 2 * MIN]) }, exIdx: 1 });
    await tap('workout-menu-trigger');
    await tap('workout-menu-late-set');
    await rate('greu');
    const rows = buildLogEntriesFromSummary({
      exercises: Object.values(st().history).map((h) => ({ exerciseId: h[0]!.engineName!, exerciseName: h[0]!.engineName!, engineName: h[0]!.engineName!, sets: h })),
    } as never, st().sessionStart!);
    expect(rows.map((r) => [r.ex, r.set, r.w, r.rpe])).toEqual([[BENCH, 1, 60, 7.5], [BENCH, 2, 60, 7.5], [BENCH, 3, 60, 8.5], [ROW, 1, 50, 7.5]]);
    expect(rows.map((r) => r.ts)).toEqual([...rows.map((r) => r.ts)].sort((a, b) => a - b));
  });
});
