// A set logged on the wrong lift, moved to the right one: compared with the same workout logged right.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const DAY = 86_400_000;
const MIN = 60_000;
const BENCH = 'Incline Barbell Bench';
const ROW = 'Seated Cable Row';
const ex = (id: string, engineName: string, targetKg: number, extra = {}) => ({ id, name: engineName, engineName, sets: 3, targetKg, targetReps: 8, restSec: 120, ...extra });
const PLAN = {
  workoutTitle: 'Upper', exerciseCount: 4, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [
    ex('a', BENCH, 60), ex('b', ROW, 50), ex('c', 'Leg Press', 120),
    ex('d', 'Plank', 0, { isBodyweight: true, metricType: 'time', targetSec: 40, targetReps: 0 }),
  ],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { todayLifts } from '../../../lib/lateSet';
import { moveSet } from '../../../lib/moveSet';
import { toast } from '../../../lib/toast';
import { DB } from '../../../../db.js';
import { allEvents, clearEvents } from '../../../../storage/behaviorStore.js';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const st = () => useWorkoutStore.getState();
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const tap = async (id: string) => { fireEvent.click(screen.getByTestId(id)); await settle(); };
const field = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const shown = () => [field('setlog-tinta-kg-input').value, field('setlog-tinta-reps-input').value];
const goTo = async (i: number) => { act(() => st().advanceExercise(i)); await settle(); };
/** What the engine wrote down, without the moment it did. */
const learned = () => {
  const { ts: _ts, ...bias } = DB.get<Record<string, unknown>>('session-bias') ?? {};
  return { bias, cal: DB.get('dp-cal-factors'), quarantine: DB.get('dp-log-quarantine') };
};
const sets = (name: string, kg: number, ts: number[]) => ts.map((timestamp) => ({ kg, reps: 8, rating: 'potrivit' as const, timestamp, engineName: name, exerciseName: name }));

function reset() {
  cleanup();
  toast.clear?.();
  localStorage.clear();
  _resetI18nCache(); setLocale('ro');
  DB.set('logs', [3, 7, 10].flatMap((d) => [[BENCH, 60], [ROW, 47.5]].map(([name, w]) => ({ ex: name, w, reps: 8, rpe: 7.5, ts: Date.now() - d * DAY, session: Date.now() - d * DAY, set: 1 }))));
  DB.set('session-bias', {}); DB.set('dp-cal-factors', { [ROW]: { kgFactor: 1.02, n: 4 } }); DB.set('dp-log-quarantine', {});
}
async function open(state: Record<string, unknown> = {}) {
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 20 * MIN, phase: 'logging', ...state } as never);
  render(<MemoryRouter><Workout /></MemoryRouter>);
  await screen.findByTestId('workout-menu-trigger');
  await settle();
}
async function log(kg: string, reps: string, rating: string) {
  fireEvent.change(field('setlog-tinta-kg-input'), { target: { value: kg } });
  fireEvent.change(field('setlog-tinta-reps-input'), { target: { value: reps } });
  await tap('setlog-tinta-log-btn');
  fireEvent.click(document.querySelector(`[data-rating="${rating}"]`)!);
  await settle();
  const aa = screen.queryByTestId('aa-friction-continue');
  if (aa) { fireEvent.click(aa); await settle(); }
  const flash = screen.queryByTestId('pr-flash');
  if (flash) { fireEvent.click(flash); await settle(); }
  clock += 3 * MIN;
}

// Three minutes between one set and the next.
let clock = 0;
const realNow = Date.now.bind(Date);
beforeEach(async () => { clock = 0; vi.spyOn(Date, 'now').mockImplementation(() => realNow() + clock); reset(); await clearEvents(); });
afterEach(() => { vi.mocked(Date.now).mockRestore(); _resetI18nCache(); });

describe('a set moved to the lift it was done on', () => {
  it('the engine, the record and the next set of both lifts are as if it had been logged there', async () => {
    // Logged right: the row's set on the row.
    await open();
    await log('60', '8', 'potrivit');
    await goTo(1);
    await log('52.5', '10', 'usor');
    const right = { learned: learned(), prData: st().prData, rowNext: st().liveRec!, row: st().history[1]![0]! };
    expect(right.prData).toMatchObject({ exercise: ROW, kg: 52.5 });

    // Logged on the bench by mistake, then moved.
    reset(); await clearEvents();
    await open();
    await log('60', '8', 'potrivit');
    await tap('rest-skip');
    const benchNext = shown();
    await log('52.5', '10', 'usor');
    expect(learned()).not.toEqual(right.learned);
    await tap('set-history-1');
    await tap('set-move-cta');
    expect(screen.getByTestId('set-move-targets').textContent).toContain('Leg Press');
    expect(screen.queryByTestId('set-move-to-Plank')).toBeNull();
    await tap(`set-move-to-${ROW}`);

    expect(st().history[0]).toHaveLength(1);
    const { timestamp: _a, recKg: _b, recReps: _c, ...row } = right.row;
    expect(st().history[1]).toEqual([{ ...row, timestamp: expect.any(Number) }]);
    expect(learned()).toEqual(right.learned);
    expect(st().prData).toEqual(right.prData);
    await tap('rest-skip');
    expect(shown()).toEqual(benchNext);
    await goTo(1);
    expect(shown()).toEqual([String(right.rowNext.kg), String(right.rowNext.reps)]);

    await waitFor(async () => {
      const rows = (await allEvents() as unknown as Array<{ kind: string; exEngine: string; payload: { kg: number } }>).filter((r) => r.kind !== 'rec' && r.kind !== 'tap');
      expect(rows.filter((r) => r.kind === 'log').map((r) => [r.exEngine, r.payload.kg]).sort()).toEqual([[BENCH, 60], [ROW, 52.5]]);
      expect(rows.filter((r) => r.kind === 'adjust')).toHaveLength(1);
    });
  });

  it('the set that finished the lift moved away: the lift asks for it again', async () => {
    const now = Date.now();
    await open({ history: { 0: sets(BENCH, 60, [now - 9 * MIN, now - 6 * MIN, now - MIN]) }, phase: 'rest', restEndsAt: now + 60_000, restInitialSec: 120, pendingAdvance: true });
    await tap('set-history-2');
    await tap('set-move-cta');
    await tap(`set-move-to-${ROW}`);
    expect(st()).toMatchObject({ pendingAdvance: false, phase: 'rest', restEndsAt: now + 60_000 });
    await tap('rest-skip');
    expect(st()).toMatchObject({ exIdx: 0, phase: 'logging' });
    expect(st().history[0]).toHaveLength(2);
  });

  it('a plank goes only where seconds go; with nowhere to go there is no button', async () => {
    await open({ exIdx: 3, history: { 3: [{ ...sets('Plank', 0, [Date.now() - MIN])[0]!, reps: 0, durationSec: 40, addedKg: 0 }] } });
    await tap('set-history-0');
    expect(screen.getByTestId('set-delete-question')).toBeTruthy();
    expect(screen.queryByTestId('set-move-cta')).toBeNull();
  });

  it('the rests are measured again on both lifts, and the set takes its place by time', () => {
    const now = Date.now();
    const sessionStart = now - 30 * MIN;
    useWorkoutStore.setState({
      ...useWorkoutStore.getInitialState(), sessionStart, exIdx: 0, phase: 'logging',
      sessionExercises: { sessionStart, list: PLAN.exercises as never },
      history: {
        0: [...sets(BENCH, 60, [now - 10 * MIN, now - 7 * MIN]), { ...sets(BENCH, 60, [now - 6 * MIN])[0]!, shortRest: true }],
        1: sets(ROW, 50, [now - 8 * MIN - 5000, now - 2 * MIN]),
      },
    } as never);
    const lifts = todayLifts(st(), PLAN.exercises as never);
    const at = (n: string) => lifts.find((l) => l.engineName === n)!;
    moveSet(PLAN.exercises as never, at(BENCH), 1, at(ROW));
    // The bench now rested 4 minutes; the row's middle set came 65 s after the one before.
    expect(st().history[0]!.map((h) => h.shortRest)).toEqual([undefined, undefined]);
    expect(st().history[1]!.map((h) => [Math.round((now - h.timestamp!) / 1000), h.shortRest])).toEqual([[485, undefined], [420, true], [120, undefined]]);
  });
});

it('a rehearsal answers from what it wrote and leaves the storage alone', () => {
  DB.set('dp-cal-factors', { a: 1 });
  const seen = DB.rehearse(() => { DB.set('dp-cal-factors', { a: 2 }); return DB.get('dp-cal-factors'); });
  expect(seen).toEqual({ a: 2 });
  expect(DB.get('dp-cal-factors')).toEqual({ a: 1 });
});
