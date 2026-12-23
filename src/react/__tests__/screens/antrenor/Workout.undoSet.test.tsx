// "Set 2 salvat · Anuleaza": the last set is taken back whole. The session, the storage and
// the coach's own log are compared as a whole, before the set and after the undo.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const DAY = 86_400_000;
const ex = (id: string, name: string, engineName: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, engineName, sets: 2, targetReps: 8, targetKg: 60, restSec: 90, ...extra });
const PLAN = {
  workoutTitle: 'Push', exerciseCount: 2, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [ex('a', 'Inclinat cu bara', 'Incline Barbell Bench'), ex('b', 'Triceps', 'Overhead Triceps', { targetKg: 22 })],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { ToastViewport } from '../../../components/Toast';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { getTodayWorkout } from '../../../lib/engineWrappers';
import { toast } from '../../../lib/toast';
import { DB } from '../../../../db.js';
import { allEvents, clearEvents } from '../../../../storage/behaviorStore.js';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const st = () => useWorkoutStore.getState();
const tap = (id: string) => fireEvent.click(screen.getByTestId(id));
const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
/** Everything a set can touch. Sync stamps (_lww_, sync-lww-ts) are newer on purpose: the account must take the old value back. */
// Not the state of the workout: the notes it started from, and the typed numbers (written a moment later).
const ASIDE = ['sync-lww-ts', 'wv2-workout-store', 'set-learning-base', 'typed-set'];
const whole = async () => ({
  store: JSON.parse(JSON.stringify(st())),
  storage: Object.fromEntries(Object.keys(localStorage).filter((k) => !k.startsWith('_lww_') && !ASIDE.includes(k)).sort().map((k) => [k, localStorage.getItem(k)])),
  coachLog: (await allEvents() as unknown as Array<{ id: string; kind: string }>).filter((r) => r.kind !== 'tap').map((r) => `${r.id} ${r.kind}`).sort(),
  shown: screen.queryByTestId('log-dock')?.textContent,
});

async function open(state: Record<string, unknown> = {}) {
  useWorkoutStore.setState({ sessionStart: Date.now() - 600_000, phase: 'logging', ...state } as never);
  const view = render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/post-rpe" element={<div data-testid="post-rpe" />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
      <ToastViewport />
    </MemoryRouter>,
  );
  await screen.findByTestId('log-dock');
  await settle();
  return view;
}
async function log(rating: 'usor' | 'potrivit' | 'greu') {
  tap('setlog-tinta-log-btn');
  await settle();
  const before = await whole();
  fireEvent.click(document.querySelector(`[data-rating="${rating}"]`)!);
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) fireEvent.click(aa);
  await settle();
  return before;
}
const press = async (label: string) => { fireEvent.click(screen.getByText(label)); await settle(); };

beforeEach(async () => {
  toast.clear?.();
  localStorage.clear();
  await clearEvents();
  vi.mocked(getTodayWorkout).mockResolvedValue(PLAN as never);
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
  setLocale('ro'); _resetI18nCache(); setLocale('ro');
  const past = [3, 7, 10].flatMap((d) => [0, 1].map((i) => ({
    ex: 'Incline Barbell Bench', w: 57.5, reps: 8, rpe: 8, ts: Date.now() - d * DAY + i * 180_000, session: Date.now() - d * DAY, set: i + 1,
  })));
  DB.set('logs', past);
  DB.set('session-bias', { 'Leg Press': { v: 1 } });
  DB.set('dp-cal-factors', {});
  DB.set('dp-log-quarantine', {});
});
afterEach(() => { _resetI18nCache(); });

describe('live workout — undo the last set', () => {
  it.each(['usor', 'greu'] as const)('a set rated "%s": one tap and everything is as before it', async (rating) => {
    await open();
    const before = await log(rating);
    expect(st()).toMatchObject({ phase: 'rest' });
    expect(st().history[0]).toHaveLength(1);
    expect(DB.get('session-bias')).not.toEqual({ 'Leg Press': { v: 1 } });
    expect(screen.getByText('Set 1 salvat')).toBeTruthy();
    await press('Anuleaza');
    await waitFor(async () => expect(await whole()).toEqual(before));
  });

  it('a record set, typed by hand: the record and the typed numbers come back too', async () => {
    await open();
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value: '65' } });
    fireEvent.change(screen.getByTestId('setlog-tinta-reps-input'), { target: { value: '9' } });
    tap('setlog-tinta-log-btn');
    await settle();
  const before = await whole();
    fireEvent.click(document.querySelector(`[data-rating="potrivit"]`)!);
    const aa = screen.queryByTestId('aa-friction-continue');
    if (aa) fireEvent.click(aa);
    await settle();
    expect(st().prHit).toBe(true);
    await press('Anuleaza');
    await waitFor(async () => expect(await whole()).toEqual(before));
    tap('setlog-postlog-edit');
    expect(screen.getByTestId('log-dock').textContent).toBeTruthy();
    expect([...document.querySelectorAll('[data-testid=log-dock] input')].map((i) => (i as HTMLInputElement).value)).toEqual(expect.arrayContaining(['65', '9']));
  });

  it.each(['usor', 'greu'] as const)('an assisted lift rated "%s", where the kg is help', async (rating) => {
    const EN = 'Assisted Dip Machine';
    vi.mocked(getTodayWorkout).mockResolvedValue({ ...PLAN, exercises: [ex('a', EN, EN, { targetKg: 35, sets: 3 })] } as never);
    DB.set('logs', [3, 7, 10].map((d) => ({ ex: EN, w: 35, reps: 8, rpe: 8, ts: Date.now() - d * DAY, session: Date.now() - d * DAY, set: 1 })));
    await open();
    const before = await log(rating);
    const after = await whole();
    expect(st().liveRec!.kg !== 35 || st().liveRec!.reps !== 8).toBe(true);
    await press('Anuleaza');
    await waitFor(async () => expect(await whole()).toEqual(before));
    await press('Pune-l la loc');
    await waitFor(async () => expect(await whole()).toEqual(after));
  });

  it('a double tap on a rating saves one set, and the undo is still there', async () => {
    await open();
    tap('setlog-tinta-log-btn');
    await settle();
    const easy = document.querySelector<HTMLElement>('[data-rating="usor"]')!;
    // The phone is busy: the second touch lands before the screen has moved on.
    act(() => { easy.click(); easy.click(); });
    await settle();
    expect(st().history[0]).toHaveLength(1);
    expect(st()).toMatchObject({ exIdx: 0, phase: 'rest' });
    await press('Anuleaza');
    expect(st().history[0] ?? []).toHaveLength(0);
    // The same set again, on purpose.
    fireEvent.click(document.querySelector('[data-rating="usor"]')!);
    await settle();
    expect(st().history[0]).toHaveLength(1);
  });

  it('a double tap on "Set done" does not rate the set; a finger that moves to a rating is not held back', async () => {
    await open();
    const touch = (x: number, y: number) => fireEvent(screen.getByTestId('log-dock').firstElementChild!, new MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }));
    touch(180, 700);
    tap('setlog-tinta-log-btn');
    touch(182, 698);
    fireEvent.click(document.querySelector('[data-rating="potrivit"]')!);
    expect(st().history[0] ?? []).toHaveLength(0);
    touch(60, 700);
    fireEvent.click(document.querySelector('[data-rating="usor"]')!);
    expect(st().history[0]).toEqual([expect.objectContaining({ rating: 'usor' })]);
  });

  it('confirming a set leaves the field, so the keyboard closes', async () => {
    await open();
    screen.getByTestId('setlog-tinta-kg-input').focus();
    expect(document.activeElement?.tagName).toBe('INPUT');
    tap('setlog-tinta-log-btn');
    expect(document.activeElement?.tagName).not.toBe('INPUT');
  });

  it('a mistaken undo: "Pune-l la loc" brings the same set and the same rest back', async () => {
    await open();
    await log('usor');
    const after = await whole();
    await press('Anuleaza');
    expect(st().history[0] ?? []).toHaveLength(0);
    expect(screen.getByText('Set 1 scos')).toBeTruthy();
    await press('Pune-l la loc');
    await waitFor(async () => expect(await whole()).toEqual(after));
  });

  it('the last set of a lift: back on that lift, no move to the next one', async () => {
    const done = { kg: 60, reps: 8, rating: 'potrivit', timestamp: Date.now() - 200_000, engineName: 'Incline Barbell Bench', exerciseName: 'Inclinat cu bara' };
    await open({ history: { 0: [done] }, setIdx: 1 });
    const before = await log('potrivit');
    expect(st().pendingAdvance).toBe(true);
    await press('Anuleaza');
    await waitFor(async () => expect(await whole()).toEqual(before));
  });

  it('the last set of the workout: from the rating screen back to the set, and forward again', async () => {
    const done = (engineName: string) => ({ kg: 22, reps: 8, rating: 'potrivit', timestamp: Date.now() - 200_000, engineName, exerciseName: engineName });
    await open({ exIdx: 1, setIdx: 1, history: { 0: [done('Incline Barbell Bench'), done('Incline Barbell Bench')], 1: [done('Overhead Triceps')] } });
    const before = await log('potrivit');
    expect(screen.getByTestId('post-rpe')).toBeTruthy();
    await press('Anuleaza');
    await waitFor(() => expect(screen.getByTestId('log-dock')).toBeTruthy());
    expect((await whole()).store).toEqual(before.store);
    expect((await whole()).shown).toBe(before.shown);
    await press('Pune-l la loc');
    await waitFor(() => expect(screen.getByTestId('post-rpe')).toBeTruthy());
    expect(st().history[1]).toHaveLength(2);
  });

  it('once anything else happens to the session the offer is gone', async () => {
    await open();
    await log('potrivit');
    act(() => st().editSessionSet(0, 0, { kg: 57.5, reps: 8 }));
    await settle();
    expect(screen.queryByText('Anuleaza')).toBeNull();
  });

  it('the app closed right after the set: the set is there once, with nothing to press', async () => {
    const view = await open();
    await log('potrivit');
    view.unmount();
    toast.clear?.();
    await useWorkoutStore.persist.rehydrate();
    expect(st().history[0]).toHaveLength(1);
  });
});
