// The whole session on the real web screens (Workout + PostRpe) and the real store: a set,
// a swap, a busy machine, a missing one, the page killed after every step, then Save. The
// native twin, with the disk and the cloud, is mobile/lib/__tests__/offlineSession.native.test.tsx.
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const ex = (id: string, engineName: string, sets: number, targetKg: number) =>
  ({ id, name: engineName, engineName, sub: '', sets, targetKg, targetReps: 10, restSec: 90 });
const PLAN = {
  workoutTitle: 'T', sessionType: 'PULL', estimatedDuration: 45, exerciseCount: 4, volumeKg: 1000, intensityMod: 'normal' as const,
  exercises: [ex('a', 'Wide-Grip Lat Pulldown', 2, 60), ex('b', 'Leg Press', 2, 100), ex('c', 'DB Hammer Curl', 1, 12), ex('d', 'Leg Extension', 1, 40)],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { PostRpe } from '../../../routes/screens/antrenor/PostRpe';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { DB } from '../../../../db.js';
import { setLocale } from '../../../../i18n/index.js';

const KEY = 'wv2-workout-store';
const live = () => useWorkoutStore.getState();
const flat = () => Object.values(live().history).flat();
const lift = () => live().sessionExercises!.list[live().exIdx]!.engineName!;
const settle = async (ms = 300) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const tap = async (id: string, ms?: number) => { fireEvent.click(screen.getByTestId(id)); await settle(ms); };

async function open(): Promise<void> {
  render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/post-rpe" element={<PostRpe />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
  await settle();
}
async function killAndReopen(): Promise<void> {
  const before = { sets: flat(), lift: lift() };
  cleanup();
  const disk = localStorage.getItem(KEY)!;
  useWorkoutStore.setState(useWorkoutStore.getInitialState(), true);
  localStorage.setItem(KEY, disk);
  await useWorkoutStore.persist.rehydrate();
  await open();
  expect({ sets: flat(), lift: lift() }).toEqual(before);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 14, 18), shouldAdvanceTime: true });
  localStorage.clear();
  setLocale('en');
  useWorkoutStore.setState(useWorkoutStore.getInitialState(), true);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('swap, busy, missing machine, a kill after every step, Save: every set is saved once', async () => {
  const logged: Array<{ ts: number; ex: string; kg: number; reps: number }> = [];
  const done = () => screen.queryByTestId('post-rpe') !== null;
  const logSet = async (): Promise<void> => {
    const on = lift();
    const had = new Set(flat().map((s) => s.timestamp));
    await settle(30_000);
    await tap('setlog-tinta-log-btn');
    fireEvent.click(screen.getByRole('button', { name: /^Just right$/i }));
    await settle();
    const s = flat().filter((x) => !had.has(x.timestamp));
    expect(s.map((x) => x.engineName)).toEqual([on]);
    logged.push({ ts: s[0]!.timestamp!, ex: on, kg: s[0]!.kg, reps: s[0]!.reps });
  };
  const skipRest = async (): Promise<void> => { if (screen.queryByTestId('rest-skip')) await tap('rest-skip', 2500); };

  await open();
  await logSet();
  await killAndReopen();
  await skipRest();
  await tap('wv2-ex-action-ocupat');
  await tap('swap-pick-row-0');
  expect(lift()).not.toBe('Wide-Grip Lat Pulldown');
  await killAndReopen();
  let moved = false;
  let missing = false;
  for (let i = 0; i < 12 && !done(); i++) {
    if (!moved && lift() === 'Leg Press') {
      await tap('wv2-ex-action-ocupat', 2500);
      expect(lift()).not.toBe('Leg Press');
      moved = true;
      await killAndReopen();
    }
    if (!missing && lift() === 'Leg Extension') {
      await tap('wv2-ex-action-lipsa');
      await tap('missing-confirm-yes', 2500);
      expect(lift()).not.toBe('Leg Extension');
      missing = true;
      await killAndReopen();
    }
    await logSet();
    if (done()) break;
    await killAndReopen();
    await skipRest();
  }
  expect([moved, missing, done()]).toEqual([true, true, true]);
  fireEvent.click(document.querySelector('[data-rating="normala"]')!);
  await tap('post-rpe-save');

  const byTs = (a: { ts: number }, b: { ts: number }) => a.ts - b.ts;
  await waitFor(() => expect(live().sessionsHistory).toHaveLength(1));
  expect(live().sessionsHistory[0]!.exercises!.flatMap((e) => e.sets.map((s) => ({ ts: s.timestamp, ex: e.engineName, kg: s.kg, reps: s.reps }))).sort(byTs)).toEqual(logged);
  const rows = DB.get('logs') as Array<{ ts: number; ex: string; w: number; reps: string }>;
  expect(rows.map((r) => ({ ts: r.ts, ex: r.ex, kg: r.w, reps: Number(r.reps) })).sort(byTs)).toEqual(logged);
  expect(live().sessionStart).toBeNull();
});
