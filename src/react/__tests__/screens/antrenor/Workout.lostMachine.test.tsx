// The machine is lost after some sets are done: the replacement takes only the sets left, the
// done ones stay on their own lift, and going back finds them. Real Workout + store + swap list.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const BENCH = {
  id: 'bench-0', name: 'Incline Barbell Bench', engineName: 'Incline Barbell Bench', sets: 4, targetReps: 8, targetKg: 60, restSec: 90,
  setTargets: [{ kg: 55, reps: 10 }, { kg: 60, reps: 8 }, { kg: 60, reps: 8 }, { kg: 55, reps: 10 }],
};
const ROW = { id: 'row-1', name: 'Seated Cable Row', engineName: 'Seated Cable Row', sets: 3, targetReps: 10, targetKg: 50, restSec: 90 };
const PLAN = { workoutTitle: 'Upper', exerciseCount: 2, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000, exercises: [BENCH, ROW] };
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { getTodayWorkout } from '../../../lib/engineWrappers';
import { toast } from '../../../lib/toast';
import { DB } from '../../../../db.js';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const st = () => useWorkoutStore.getState();
const list = () => st().sessionExercises!.list;
const done = (n: number, kg = 60, extra: Record<string, unknown> = {}) => Array.from({ length: n }, (_, i) => ({
  kg, reps: 8, rating: 'potrivit' as const, timestamp: Date.now() - (n - i) * 200_000, engineName: 'Incline Barbell Bench', exerciseName: 'Incline Barbell Bench', ...extra,
}));
const tap = (id: string) => fireEvent.click(screen.getByTestId(id));
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const allSets = () => Object.values(st().history).flat();
/** Sets done + sets still planned on the lifts for the chest slot. */
const slotTotal = () => allSets().filter((s) => s.engineName !== 'Seated Cable Row').length + list()[0]!.sets - (st().history[0]?.length ?? 0);

async function open(state: Record<string, unknown> = {}) {
  useWorkoutStore.setState({ sessionStart: Date.now() - 1_200_000, phase: 'logging', ...state } as never);
  render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByTestId('log-dock');
  await settle();
}
async function swap(action: string) {
  tap(action);
  tap('swap-pick-row-0');
  await settle();
}
async function logOne() {
  tap('setlog-tinta-log-btn');
  fireEvent.click(document.querySelector('[data-rating="potrivit"]')!);
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) fireEvent.click(aa);
  await settle();
  act(() => st().setRestState({ restEndsAt: null, restInitialSec: 0, pendingAdvance: false, phase: 'logging' }));
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  toast.clear();
  vi.mocked(getTodayWorkout).mockResolvedValue(PLAN as never);
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
  setLocale('ro'); _resetI18nCache(); setLocale('ro');
});
afterEach(() => { _resetI18nCache(); });

describe('live workout — the machine is lost mid-exercise', () => {
  it.each(['wv2-ex-action-ocupat', 'wv2-ex-action-nuvreau'])('%s after 1 of 4 sets: the replacement takes the other 3', async (action) => {
    await open({ history: { 0: done(1) } });
    await swap(action);
    expect(list()[0]!.engineName).not.toBe('Incline Barbell Bench');
    expect(list()[0]!.sets).toBe(3);
    expect(allSets().map((s) => s.engineName)).toEqual(['Incline Barbell Bench']);
    expect(slotTotal()).toBe(4);
  });

  it('the list never offers a lift of today under its other name', async () => {
    const CABLE = { ...ROW, name: 'Cable Row', engineName: 'Cable Row' };
    const PULLDOWN = { ...ROW, id: 'pull-1', name: 'Lat Pulldown', engineName: 'Lat Pulldown' };
    const names = (): Array<string | null> => screen.getAllByTestId(/^swap-pick-row-/).map((r) => r.textContent);
    vi.mocked(getTodayWorkout).mockResolvedValue({ ...PLAN, exercises: [CABLE, BENCH] } as never);
    // Done today, then left for another machine: in no slot of the plan any more.
    const pulled = [{ kg: 55, reps: 10, rating: 'potrivit', timestamp: Date.now() - 400_000, engineName: 'Lat Pulldown', exerciseName: 'Lat Pulldown' }];
    await open({ history: { 1000: pulled } });
    tap('wv2-ex-action-nuvreau');
    expect(names().length).toBeGreaterThan(2);
    expect(names().filter((n) => /^(Wide-Grip )?Lat Pulldown/.test(n!))).toEqual([]);
    cleanup();
    // Planned later today.
    vi.mocked(getTodayWorkout).mockResolvedValue({ ...PLAN, exercises: [CABLE, PULLDOWN] } as never);
    useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
    await open({ history: {} });
    tap('wv2-ex-action-nuvreau');
    expect(names().length).toBeGreaterThan(2);
    expect(names().filter((n) => /^(Wide-Grip )?Lat Pulldown/.test(n!))).toEqual([]);
  });

  it('the list says the kg he last used, only on the lifts he has done', async () => {
    const session = Date.now() - 4 * 86_400_000;
    DB.set('logs', [22.5, 24].map((w, i) => ({ ex: 'Incline DB Press', w, reps: 9, rpe: 7.5, ts: session + i * 180_000, session, set: i + 1 })));
    await open({ history: {} });
    tap('wv2-ex-action-nuvreau');
    const rows = screen.getAllByTestId(/^swap-pick-row-/).map((r) => r.textContent!);
    expect(rows.filter((r) => /Ultima data/.test(r))).toEqual([expect.stringMatching(/Incline.*Ultima data 24 kg\/mana/)]);
    expect(rows.length).toBeGreaterThan(2);
  });

  it('nothing done yet (a warm-up is not a set): the replacement takes all of them', async () => {
    await open({ history: {} });
    await swap('wv2-ex-action-nuvreau');
    expect(allSets()).toEqual([]);
    expect(list()[0]!.sets).toBe(4);
  });

  it('an accidental swap taken back: the same lift, its sets, its load and the coach\'s last correction', async () => {
    const liveRec = { sessionStart: 0, exIdx: 0, ex: 'Incline Barbell Bench', setIdx: 1, base: 60, kg: 57.5, reps: 9, msg: null };
    const start = Date.now() - 1_200_000;
    await open({ sessionStart: start, history: { 0: done(1) }, liveRec: { ...liveRec, sessionStart: start } });
    const before = { history: st().history, shown: screen.getByTestId('setlog-tinta-target-display').textContent };
    expect(before.shown).toContain('57.5');
    await swap('wv2-ex-action-ocupat');
    tap('swap-back-to-original');
    await settle();
    expect(st().history).toEqual(before.history);
    expect(list()[0]).toMatchObject({ engineName: 'Incline Barbell Bench', sets: 4, setTargets: BENCH.setTargets });
    expect(screen.getByTestId('setlog-tinta-target-display').textContent).toBe(before.shown);
  });

  it('the machine frees up after a set elsewhere: back on it for what is left, 4 sets in all', async () => {
    await open({ history: { 0: done(1) } });
    await swap('wv2-ex-action-ocupat');
    await logOne();
    expect(slotTotal()).toBe(4);
    tap('swap-back-to-original');
    await settle();
    expect(list()[0]).toMatchObject({ engineName: 'Incline Barbell Bench', sets: 3 });
    expect(st().history[0]).toHaveLength(1);
    expect(allSets()).toHaveLength(2);
    expect(slotTotal()).toBe(4);
  });

  it('a second replacement with a set done on the first, then back: still 4 sets in all', async () => {
    await open();
    await swap('wv2-ex-action-nuvreau');
    await logOne();
    await swap('wv2-ex-action-nuvreau');
    expect(slotTotal()).toBe(4);
    tap('swap-back-to-original');
    await settle();
    expect(list()[0]).toMatchObject({ engineName: 'Incline Barbell Bench', sets: 3 });
    expect(slotTotal()).toBe(4);
  });

  it('a session already shortened for lack of time stays as short', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValue({ ...PLAN, exercises: [{ ...BENCH, sets: 2, timeCutFrom: 4 }, ROW] } as never);
    await open({ history: { 0: done(1) } });
    await swap('wv2-ex-action-ocupat');
    expect(list()[0]).toMatchObject({ sets: 1, timeCutFrom: 3 });
    tap('swap-back-to-original');
    await settle();
    expect(list()[0]).toMatchObject({ sets: 2, timeCutFrom: 4 });
  });

  it('the pulley is busy: the list opens on lifts that do not need it, and the busy one never comes back today', async () => {
    const PUSHDOWN = { ...ROW, id: 'push-0', name: 'Cable Triceps Pushdown Rope', engineName: 'Cable Triceps Pushdown Rope', targetKg: 25 };
    const CURL = { ...ROW, id: 'over-1', name: 'Overhead Triceps', engineName: 'Overhead Triceps', targetKg: 20 };
    vi.mocked(getTodayWorkout).mockResolvedValue({ ...PLAN, exercises: [CURL, PUSHDOWN] } as never);
    await open({ exIdx: 1, history: { 0: done(3, 20, { engineName: 'Overhead Triceps' }) } });
    const offered = () => screen.getAllByTestId(/^swap-pick-row-\d+$/).map((r) => r.textContent!);
    tap('wv2-ex-action-ocupat');
    const names = st().sessionExercises!.list.map((e) => e.engineName);
    expect(names).toContain('Cable Triceps Pushdown Rope');
    expect(offered()[0]).not.toMatch(/Cable|Rope|Pushdown/);
    tap('swap-pick-row-0');
    await settle();
    tap('wv2-ex-action-ocupat');
    expect(offered().some((r) => r.startsWith('Cable Triceps Pushdown Rope'))).toBe(false);
  });

  it('skipped after a set, then added back: the done set is still there', async () => {
    await open({ history: { 0: done(1) } });
    tap('wv2-ex-action-nuvreau');
    tap('swap-pick-drop');
    await settle();
    expect(st().history[0]).toBeUndefined();
    act(() => st().restoreExercise(0));
    await settle();
    expect(st().history).toEqual({ 0: expect.arrayContaining([expect.objectContaining({ kg: 60 })]) });
    expect(slotTotal()).toBe(4);
  });
});
