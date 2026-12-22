// Founder 2026-12-21, live with Dan: he marked DB Hammer Curl busy so they'd do Incline
// DB Curl first; Dan's app kept Hammer Curl current and they logged each other's sets.
// Training together, the ORDER follows both ways: a friend's "Ocupat" defers the same
// exercise here, his "Fa-l acum" pulls it forward here — matched by the lift, not by its
// exact name, on any exercise not started yet — with a toast naming who.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const FIXTURE = {
  workoutTitle: 'Arms',
  exerciseCount: 4,
  estimatedDuration: 50,
  intensityMod: 'normal' as const,
  volumeKg: 3000,
  exercises: [
    { id: 'lat-0', name: 'Helcometru', engineName: 'Lat Pulldown', sets: 3, targetReps: 10, targetKg: 50, restSec: 90 },
    { id: 'hammer-1', name: 'Ciocan', engineName: 'Hammer Curl', sets: 3, targetReps: 10, targetKg: 12, restSec: 90 },
    { id: 'incline-2', name: 'Flexii inclinat', engineName: 'Incline DB Curl', sets: 3, targetReps: 10, targetKg: 10, restSec: 90 },
    { id: 'push-3', name: 'Extensii triceps', engineName: 'Cable Triceps Pushdown Straight Bar', sets: 3, targetReps: 12, targetKg: 25, restSec: 60 },
  ],
};

let plan: typeof FIXTURE = FIXTURE;
let who = 'me';

vi.mock('../../../lib/engineWrappers', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers');
  return { ...actual, getPRDelta: vi.fn(() => null), getTodayWorkout: vi.fn(async () => plan), getWhyExerciseSummary: vi.fn(() => 'x') };
});
vi.mock('../../../lib/partner', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/partner')>('../../../lib/partner');
  return { ...actual, partnerUid: () => who };
});
const readLive = vi.fn();
const writeBeat = vi.fn(async () => undefined);
vi.mock('../../../lib/liveSession', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/liveSession')>('../../../lib/liveSession');
  return { ...actual, readLive: (...a: unknown[]) => readLive(...a), writeBeat: (...a: unknown[]) => writeBeat(...(a as [])), endLive: vi.fn(async () => undefined) };
});

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { toast } from '../../../lib/toast';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';
import type { OrderMark } from '../../../lib/liveSession';

const hostBeat = (marks: { busy?: OrderMark[]; now?: OrderMark[] } = {}) => ({
  hostName: 'Daniel',
  endedAt: null,
  beats: {
    host1: { name: 'Daniel', exName: 'Ciocan', engineName: 'DB Hammer Curl Standing', setIdx: 0, sets: 3, restEndsAt: null, joinedAt: 1, ts: Date.now(), ...marks },
  },
});

const exName = (): string => screen.getByTestId('wv2-exname').textContent ?? '';
const order = (): string[] => (useWorkoutStore.getState().sessionExercises?.list ?? []).map((e) => e.engineName ?? e.name);
const toasts = (): string => toast.getSnapshot().map((x) => x.message).join(' ');

async function renderAndWait() {
  const view = render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/equipment-swap" element={<div data-testid="probe-eq" />} />
      </Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument());
  return view;
}

/** The app dies: only what was persisted comes back. */
async function killAndReopen(view: { unmount: () => void }) {
  view.unmount();
  const disk = localStorage.getItem('wv2-workout-store')!;
  useWorkoutStore.getState().reset();
  localStorage.setItem('wv2-workout-store', disk);
  await useWorkoutStore.persist.rehydrate();
  return renderAndWait();
}

beforeEach(() => {
  plan = FIXTURE;
  who = 'me';
  readLive.mockReset();
  writeBeat.mockClear();
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'idle', history: {}, sessionStart: null, pausedSnapshot: null, lastSession: null,
    refusalTriedByEx: {}, droppedExercises: {}, deferredExercises: {}, performedExercises: {}, sessionExercises: null,
    liveSession: { host: 'host1', startedAt: Date.now() },
  });
  localStorage.clear();
  setLocale('ro');
  _resetI18nCache();
  setLocale('ro');
  toast.clear();
});

afterEach(() => {
  useWorkoutStore.setState({ liveSession: null });
  toast.clear();
  _resetI18nCache();
});

describe('live session — the order follows the friend (live_order_sync_v1)', () => {
  it('his "Ocupat" on DB Hammer Curl Standing defers MY Hammer Curl (same lift, other name) even before I reach it', async () => {
    readLive.mockResolvedValue(hostBeat({ busy: [{ engineName: 'DB Hammer Curl Standing', at: Date.now(), after: 'Incline DB Curl' }] }));
    await renderAndWait();
    await waitFor(() => expect(order()).toEqual(['Lat Pulldown', 'Incline DB Curl', 'Hammer Curl', 'Cable Triceps Pushdown Straight Bar']), { timeout: 5000 });
    expect(exName()).toContain('Helcometru'); // my current exercise is untouched
    expect(toasts()).toMatch(/Daniel a mutat Ciocan mai tarziu/);
  });

  it('on my current exercise, not started: Incline DB Curl becomes current here too', async () => {
    plan = { ...FIXTURE, exerciseCount: 3, exercises: FIXTURE.exercises.slice(1) };
    readLive.mockResolvedValue(hostBeat({ busy: [{ engineName: 'DB Hammer Curl Standing', at: Date.now(), after: 'Incline DB Curl' }] }));
    await renderAndWait();
    await waitFor(() => expect(exName()).toContain('Flexii inclinat'), { timeout: 5000 });
  });

  it('his "Fa-l acum" pulls the same exercise forward here: it becomes my current, with who', async () => {
    readLive.mockResolvedValue(hostBeat({ now: [{ engineName: 'Pushdown', at: Date.now() }] }));
    await renderAndWait();
    await waitFor(() => expect(exName()).toContain('Extensii triceps'), { timeout: 5000 });
    expect(toasts()).toMatch(/Daniel face acum Extensii triceps/);
  });

  it('each mark is followed once: the next polls do not move it again', async () => {
    readLive.mockResolvedValue(hostBeat({ busy: [{ engineName: 'Hammer Curl', at: Date.now(), after: 'Incline DB Curl' }] }));
    await renderAndWait();
    await waitFor(() => expect(order()[2]).toBe('Hammer Curl'), { timeout: 5000 });
    const polls = readLive.mock.calls.length;
    await waitFor(() => expect(readLive.mock.calls.length).toBeGreaterThan(polls), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(order()).toEqual(['Lat Pulldown', 'Incline DB Curl', 'Hammer Curl', 'Cable Triceps Pushdown Straight Bar']);
  });

  it.each([['reopened', false], ['killed and reopened', true]])('a mark landing after an exercise I do not have moves mine once, also when the workout is %s; a new mark still works', async (_how, kill) => {
    const old = { engineName: 'Hammer Curl', at: Date.now(), after: 'Leg Press' };
    const once = ['Lat Pulldown', 'Incline DB Curl', 'Hammer Curl', 'Cable Triceps Pushdown Straight Bar'];
    readLive.mockResolvedValue(hostBeat({ busy: [old] }));
    const view = await renderAndWait();
    await waitFor(() => expect(order()).toEqual(once), { timeout: 5000 });

    const polls = readLive.mock.calls.length;
    if (kill) await killAndReopen(view);
    else { view.unmount(); await renderAndWait(); }
    await waitFor(() => expect(readLive.mock.calls.length).toBeGreaterThan(polls + 1), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(order()).toEqual(once);

    readLive.mockResolvedValue(hostBeat({ busy: [old, { ...old, at: old.at + 1 }] }));
    await waitFor(() => expect(order()).toEqual(['Lat Pulldown', 'Incline DB Curl', 'Cable Triceps Pushdown Straight Bar', 'Hammer Curl']), { timeout: 5000 });
  }, 20_000);

  it('notes once who is in the session with me', async () => {
    readLive.mockResolvedValue(hostBeat());
    await renderAndWait();
    await waitFor(() => expect(useWorkoutStore.getState().liveSession?.friends).toEqual(['host1']));
    const noted = useWorkoutStore.getState().liveSession;
    const polls = readLive.mock.calls.length;
    await waitFor(() => expect(readLive.mock.calls.length).toBeGreaterThan(polls + 1), { timeout: 8000 });
    expect(useWorkoutStore.getState().liveSession).toBe(noted);
  }, 10_000);

  it('my "Ocupat" carries where it landed, and my "Fa-l acum" goes out in my beat when I lead', async () => {
    who = 'host1';
    readLive.mockResolvedValue({ ...hostBeat(), beats: {} });
    await renderAndWait();
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    type Sent = { busy?: OrderMark[]; now?: OrderMark[] };
    const sent = (): Sent[] => writeBeat.mock.calls.map((c) => (c as unknown[])[1] as Sent);
    await waitFor(() => expect(sent().some((b) => b.busy?.some((m) => m.engineName === 'Lat Pulldown' && typeof m.after === 'string'))).toBe(true));
    const slot = Object.keys(useWorkoutStore.getState().deferredExercises)[0]!;
    fireEvent.click(await screen.findByTestId(`deferred-now-${slot}`));
    await waitFor(() => expect(sent().some((b) => b.now?.some((m) => m.engineName === 'Lat Pulldown'))).toBe(true));
  });

  it('flag off: the old rule — exact name on my current machine only', async () => {
    localStorage.setItem('_devFlags', JSON.stringify({ live_order_sync_v1: false }));
    readLive.mockResolvedValue(hostBeat({ busy: [{ engineName: 'DB Hammer Curl Standing', at: Date.now(), after: 'Incline DB Curl' }] }));
    await renderAndWait();
    await waitFor(() => expect(readLive).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(order()).toEqual(['Lat Pulldown', 'Hammer Curl', 'Incline DB Curl', 'Cable Triceps Pushdown Straight Bar']);
  });
});
