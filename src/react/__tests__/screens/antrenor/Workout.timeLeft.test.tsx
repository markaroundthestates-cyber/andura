// "Plec in cateva minute" on the real workout screen: menu, preview, cut, undo.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const row = (engineName: string, name: string, sets: number, restSec: number) =>
  ({ id: engineName, name, engineName, sets, targetReps: 10, targetKg: 40, restSec });
const LIST = [
  row('Flat Barbell Bench', 'Bench Press', 3, 180),
  row('Cable Curl', 'Cable Curl', 3, 60),
  row('Wide-Grip Lat Pulldown', 'Lat Pulldown', 3, 120),
  row('Tricep Pushdown', 'Tricep Pushdown', 3, 60),
];

vi.mock('../../../lib/engineWrappers', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers');
  return {
    ...actual,
    getPRDelta: vi.fn(() => null),
    getTodayWorkout: vi.fn(async () => ({
      workoutTitle: 'Full', exerciseCount: 4, estimatedDuration: 55, intensityMod: 'normal' as const, volumeKg: 5000, exercises: LIST,
    })),
    getWhyExerciseSummary: vi.fn(() => 'x'),
  };
});

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { ToastViewport } from '../../../components/Toast';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { toast } from '../../../lib/toast';
import { DB } from '../../../../db.js';
import { getRefusalCounter } from '../../../../engine/schedule/scheduleAdapter.js';
import { setLocale } from '../../../../i18n/index.js';

const start = Date.now() - 30 * 60_000;
const benchSet = { kg: 60, reps: 8, rating: 'potrivit' as const, engineName: 'Flat Barbell Bench', exerciseName: 'Bench Press', timestamp: start + 60_000 };

async function openScreen(over: Record<string, unknown>): Promise<void> {
  useWorkoutStore.setState({
    phase: 'logging', sessionStart: start, pausedSnapshot: null, lastSession: null, exIdx: 1, setIdx: 0,
    history: { 0: [benchSet, benchSet, benchSet] }, sessionsHistory: [],
    sessionExercises: { sessionStart: start, list: LIST } as never,
    droppedExercises: {}, deferredExercises: {}, performedExercises: {}, refusalTriedByEx: {},
    restEndsAt: null, restInitialSec: 0, pendingAdvance: false,
    ...over,
  });
  render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/post-rpe" element={<div data-testid="probe-postrpe" />} />
      </Routes>
      <ToastViewport />
    </MemoryRouter>,
  );
  await screen.findByTestId('workout-menu-trigger');
}
const tap = async (id: string): Promise<void> => { await act(async () => { fireEvent.click(screen.getByTestId(id)); }); };
async function choose(min: number): Promise<void> {
  await tap('workout-menu-trigger');
  await tap('workout-menu-leave-soon');
  await tap(`time-left-${min}`);
}
const kept = (): number[] => useWorkoutStore.getState().sessionExercises!.list.map((e) => e.sets);

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  toast.clear();
});
afterEach(() => toast.clear());

describe('Workout: "Plec in cateva minute"', () => {
  it('says what stays and what goes, then the session goes on with what stays', async () => {
    await openScreen({});
    await choose(10);
    const text = screen.getByTestId('time-left-preview').textContent;
    expect(text).toContain('Raman: Lat Pulldown (3 seturi).');
    expect(text).toContain('Renunti la: Cable Curl, Tricep Pushdown.');
    expect(kept()).toEqual([3, 3, 3, 3]); // nothing moves before he confirms
    await tap('time-left-apply');
    expect(screen.queryByTestId('time-left-sheet')).toBeNull();
    expect(screen.getByTestId('wv2-exname').textContent).toContain('Lat Pulldown');
    expect(screen.getByTestId('workout-progress-sets').textContent).toBe('4/6 seturi');
    expect(screen.getByTestId('workout-progress-ex').textContent).toBe('2/2 exercitii');
    expect(kept()).toEqual([3, 0, 3, 0]);
  });

  it('leaves no refusal, no skip and no "sarite" chip behind', async () => {
    await openScreen({});
    await choose(10);
    await tap('time-left-apply');
    expect(getRefusalCounter()).toEqual({});
    expect(DB.get('dp-exercise-pain')).toBeNull();
    expect(useWorkoutStore.getState().droppedExercises).toEqual({});
    expect(screen.queryByTestId('skipped-strip')).toBeNull();
    expect(useWorkoutStore.getState().history[0]).toHaveLength(3);
  });

  it('"Anuleaza" puts everything back and returns to the exercise he was on', async () => {
    await openScreen({});
    await choose(10);
    await tap('time-left-apply');
    await act(async () => { fireEvent.click(screen.getByText('Anuleaza')); });
    expect(kept()).toEqual([3, 3, 3, 3]);
    expect(screen.getByTestId('wv2-exname').textContent).toContain('Cable Curl');
  });

  it('later, the same sheet puts the workout back', async () => {
    await openScreen({});
    await choose(10);
    await tap('time-left-apply');
    act(() => toast.clear());
    await tap('workout-menu-trigger');
    await tap('workout-menu-leave-soon');
    await tap('time-left-undo');
    expect(kept()).toEqual([3, 3, 3, 3]);
  });

  it('cut during a rest: the rest now ends on the next exercise, and undo takes that back', async () => {
    await openScreen({ exIdx: 0, history: { 0: [benchSet] }, phase: 'rest', restEndsAt: Date.now() + 120_000, restInitialSec: 180 });
    DB.set('logs', Array.from({ length: 12 }, () => ({ ex: 'Flat Barbell Bench', w: 60, reps: '8', ts: Date.now() })));
    await choose(5);
    await tap('time-left-apply');
    const s = useWorkoutStore.getState();
    expect(s.phase).toBe('rest');
    expect(kept()[0]).toBe(1);
    expect(s.pendingAdvance).toBe(true);
    await act(async () => { fireEvent.click(screen.getByText('Anuleaza')); });
    expect(useWorkoutStore.getState().pendingAdvance).toBe(false);
    expect(kept()).toEqual([3, 3, 3, 3]);
  });

  it('counts the rest that is running on the screen', async () => {
    const bench = [{ ...LIST[0]!, sets: 5 }];
    await openScreen({
      exIdx: 0, history: { 0: [benchSet, benchSet] }, phase: 'rest', restEndsAt: Date.now() + 180_000, restInitialSec: 180,
      sessionExercises: { sessionStart: start, list: bench },
    });
    await choose(5);
    expect(screen.getByTestId('time-left-preview').textContent).toContain('Raman: Bench Press (inca 1 set).');
  });

  it('an exercise replaced after the cut comes back with all its sets on undo', async () => {
    await openScreen({ exIdx: 2 });
    await choose(5);
    await tap('time-left-apply');
    const short = kept()[2]!;
    expect(short).toBeLessThan(3);
    await tap('wv2-ex-action-nuvreau');
    await tap('swap-pick-row-0');
    expect(useWorkoutStore.getState().sessionExercises!.list[2]!.engineName).not.toBe('Wide-Grip Lat Pulldown');
    expect(kept()[2]).toBe(short);
    act(() => toast.clear());
    await tap('workout-menu-trigger');
    await tap('workout-menu-leave-soon');
    await tap('time-left-undo');
    expect(kept()[2]).toBe(3);
  });

  it('switched off, the menu is as it was', async () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_time_left_v1: false }));
    await openScreen({});
    await tap('workout-menu-trigger');
    expect(screen.getByTestId('workout-menu-finish-early')).toBeInTheDocument();
    expect(screen.queryByTestId('workout-menu-leave-soon')).toBeNull();
  });

  it('everything fits: it says so and offers nothing to cut', async () => {
    await openScreen({ exIdx: 3, history: { 0: [benchSet, benchSet, benchSet] } });
    await choose(20);
    expect(screen.getByTestId('time-left-preview').textContent).toBe('Ai timp pentru tot ce a ramas.');
    expect(screen.queryByTestId('time-left-apply')).toBeNull();
  });
});
