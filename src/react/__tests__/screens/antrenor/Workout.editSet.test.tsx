// A logged set corrected in the live workout: the next set opens as if it had been logged
// right the first time. Compared with a twin session logged right, not with fixed numbers.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const DAY = 86_400_000;
const EN = 'Incline Barbell Bench';
const ex = (id: string, engineName: string, extra: Record<string, unknown> = {}) =>
  ({ id, name: engineName, engineName, sets: 3, targetReps: 8, targetKg: 60, restSec: 90, ...extra });
const PLAN = {
  workoutTitle: 'Push', exerciseCount: 3, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [ex('a', EN), ex('b', 'Seated Cable Row', { targetKg: 50 }), ex('c', 'Leg Press', { targetKg: 120 })],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { getTodayWorkout } from '../../../lib/engineWrappers';
import { readSetLearning } from '../../../lib/setLearning';
import { toast } from '../../../lib/toast';
import { DB } from '../../../../db.js';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

type Rating = 'usor' | 'potrivit' | 'greu';
const st = () => useWorkoutStore.getState();
const tap = (id: string) => fireEvent.click(screen.getByTestId(id));
const type = (id: string, v: string) => fireEvent.change(screen.getByTestId(id), { target: { value: v } });
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

async function fresh(state: Record<string, unknown> = {}) {
  cleanup();
  localStorage.clear();
  toast.clear();
  setLocale('ro'); _resetI18nCache(); setLocale('ro');
  DB.set('logs', [3, 7, 10].flatMap((d) => [0, 1].map((i) => ({
    ex: EN, w: 57.5, reps: 8, rpe: 8, ts: Date.now() - d * DAY + i * 180_000, session: Date.now() - d * DAY, set: i + 1,
  }))));
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 600_000, phase: 'logging', ...state } as never);
  render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}
async function log(kg: string, reps: string, rating: Rating) {
  type('setlog-tinta-kg-input', kg);
  type('setlog-tinta-reps-input', reps);
  tap('setlog-tinta-log-btn');
  fireEvent.click(document.querySelector(`[data-rating="${rating}"]`)!);
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) fireEvent.click(aa);
  await settle();
}
/** What the next set opens on, on the rest card and in the store, and what was learned. */
const next = () => {
  const { sessionStart: _s, ...rec } = st().liveRec!;
  return { rec, card: screen.getByTestId('rest-overlay').textContent!.replace(/\d+:\d\d/, ''), learned: JSON.parse(JSON.stringify(readSetLearning(), (k, v) => (/ts|at|updated/i.test(k) && typeof v === 'number' ? 0 : v))) };
};

beforeEach(() => { vi.mocked(getTodayWorkout).mockResolvedValue(PLAN as never); });
afterEach(() => { _resetI18nCache(); });

describe('live workout — correct a logged set', () => {
  it.each([
    ['the kg', ['50', '8', 'potrivit'], { kg: '60' }],
    ['the reps', ['60', '3', 'potrivit'], { reps: '8' }],
    ['the rating', ['60', '8', 'greu'], { rating: 'usor' }],
    ['everything', ['50', '4', 'greu'], { kg: '60', reps: '12', rating: 'usor' }],
  ] as const)('%s, during the rest: the next set is the one a right first entry gives', async (_what, wrong, fix) => {
    const right = { kg: wrong[0], reps: wrong[1], rating: wrong[2] as Rating, ...fix } as { kg: string; reps: string; rating: Rating };
    await fresh();
    await log(right.kg, right.reps, right.rating);
    const twin = next();

    await fresh();
    await log(wrong[0], wrong[1], wrong[2]);
    expect(next()).not.toEqual(twin);
    const rest = st().restEndsAt;
    tap('set-history-0');
    expect(screen.queryByTestId('rest-overlay')).toBeNull();
    expect(screen.getByTestId('edit-logged-set-rest').textContent).toMatch(/Pauza 1:\d\d/);
    type('edit-logged-set-kg', right.kg);
    type('edit-logged-set-reps', right.reps);
    tap(`edit-logged-set-rating-${right.rating}`);
    tap('edit-logged-set-save');
    await settle();
    expect(st().history[0]).toEqual([expect.objectContaining({ kg: Number(right.kg), reps: Number(right.reps), rating: right.rating })]);
    expect(next()).toEqual(twin);
    expect(st()).toMatchObject({ phase: 'rest', restEndsAt: rest });
  });

  it('saved without a change: nothing moves', async () => {
    await fresh();
    await log('60', '8', 'greu');
    const before = JSON.stringify(st());
    tap('set-history-0');
    tap('edit-logged-set-save');
    await settle();
    expect(JSON.stringify(st())).toBe(before);
  });

  it('the last set of a lift deleted during the rest: the rest goes on and leads back to that set', async () => {
    const done = [1, 2, 3].map((i) => ({ kg: 60, reps: 8, rating: 'potrivit', timestamp: Date.now() - (4 - i) * 200_000, engineName: EN, exerciseName: EN }));
    const restEndsAt = Date.now() + 70_000;
    await fresh({ history: { 0: done }, phase: 'rest', restEndsAt, restInitialSec: 90, pendingAdvance: true });
    tap('set-history-2'); tap('set-delete-cta'); tap('set-delete-accept');
    await settle();
    expect(st()).toMatchObject({ exIdx: 0, phase: 'rest', restEndsAt, pendingAdvance: false });
    tap('rest-skip');
    await settle();
    expect(st()).toMatchObject({ exIdx: 0, phase: 'logging' });
  });

  it('the rest runs out while he corrects the last set of a lift: the correction is kept, then he moves on', async () => {
    const done = (n: number) => Array.from({ length: n }, (_, i) => ({ kg: 60, reps: 8, rating: 'potrivit', timestamp: Date.now() - (n - i) * 200_000, engineName: EN, exerciseName: EN }));
    await fresh({ history: { 0: done(3) }, phase: 'rest', restEndsAt: Date.now() + 1200, restInitialSec: 90, pendingAdvance: true });
    tap('set-history-2');
    type('edit-logged-set-reps', '6');
    await act(async () => { await new Promise((r) => setTimeout(r, 2300)); });
    expect(st()).toMatchObject({ exIdx: 0, phase: 'rest' });
    tap('edit-logged-set-save');
    expect(st().history[0]![2]).toMatchObject({ reps: 6 });
    await act(async () => { await new Promise((r) => setTimeout(r, 1300)); });
    expect(st().phase).toBe('transition');
  });
});


describe('live workout — skip the next lift during the rest', () => {
  it('the same rest goes on and leads to the lift after it; then a second skip ends the session', async () => {
    const done = [1, 2, 3].map((i) => ({ kg: 60, reps: 8, rating: 'potrivit', timestamp: Date.now() - (4 - i) * 200_000, engineName: EN, exerciseName: EN }));
    const endsAt = Date.now() + 70_000;
    await fresh({ history: { 0: done }, phase: 'rest', restEndsAt: endsAt, restInitialSec: 90, pendingAdvance: true });
    expect(screen.getByTestId('rest-overlay').textContent).toContain('Seated Cable Row');
    tap('workout-menu-trigger');
    tap('workout-menu-skip');
    await settle();
    expect(st()).toMatchObject({ exIdx: 2, phase: 'rest', restEndsAt: endsAt, restInitialSec: 90, pendingAdvance: false });
    expect(screen.getByTestId('rest-overlay').textContent).toContain('Leg Press');
    expect(screen.getByTestId('rest-overlay').textContent).toContain('120 kg');
    expect(screen.getByTestId('rest-overlay').textContent).not.toContain('recupereaza');
    expect(Object.keys(DB.get('dp-exercise-pain') as object)).toEqual(['Seated Cable Row']);
    tap('workout-menu-trigger');
    tap('workout-menu-skip');
    await settle();
    expect(screen.getByTestId('elsewhere')).toBeTruthy();
    expect(st().restEndsAt).toBeNull();
  });
});
