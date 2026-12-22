// Founder 2026-11-22: "când dau busy la antrenament la un aparat, iar Dan e cu mine în
// sesiune... și are același aparat... nu ar fi normal să i se sincronizeze și lui
// busy-ul meu?" — a busy mark travels in the live beat; the friend whose current
// exercise is that machine (not started) gets the same move, with a toast saying who.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const FIXTURE = {
  workoutTitle: 'Push',
  exerciseCount: 2,
  estimatedDuration: 50,
  intensityMod: 'normal' as const,
  volumeKg: 5000,
  exercises: [
    { id: 'incline-barbell-bench-0', name: 'inclinat cu bara', engineName: 'Incline Barbell Bench', sets: 3, targetReps: 8, targetKg: 60, restSec: 90 },
    { id: 'incline-db-press-1', name: 'Impins inclinat', engineName: 'Incline DB Press', sets: 3, targetReps: 10, targetKg: 22, restSec: 90 },
  ],
};

vi.mock('../../../lib/engineWrappers', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers');
  return { ...actual, getPRDelta: vi.fn(() => null), getTodayWorkout: vi.fn(async () => FIXTURE), getWhyExerciseSummary: vi.fn(() => 'x') };
});
vi.mock('../../../lib/partner', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/partner')>('../../../lib/partner');
  return { ...actual, partnerUid: () => 'me' };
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

const friendBeat = (busy?: Array<{ engineName: string; at: number }>) => ({
  hostName: 'Daniel',
  endedAt: null,
  beats: {
    host1: { name: 'Daniel', exName: 'inclinat cu bara', engineName: 'Incline Barbell Bench', setIdx: 0, sets: 3, restEndsAt: null, joinedAt: 1, ts: Date.now(), ...(busy ? { busy } : {}) },
  },
});

async function renderAndWait() {
  render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/equipment-swap" element={<div data-testid="probe-eq" />} />
      </Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument());
}

beforeEach(() => {
  readLive.mockReset();
  writeBeat.mockClear();
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'idle', history: {}, sessionStart: null, pausedSnapshot: null, lastSession: null,
    refusalTriedByEx: {}, droppedExercises: {}, deferredExercises: {}, performedExercises: {},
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

describe('live session — busy follows the friend', () => {
  it('his fresh busy mark on my current machine → it moves later here too, with who', async () => {
    readLive.mockResolvedValue(friendBeat([{ engineName: 'Incline Barbell Bench', at: Date.now() }]));
    await renderAndWait();
    await waitFor(() => expect(screen.getByTestId('wv2-exname').textContent).toContain('Impins inclinat'), { timeout: 5000 });
    expect(toast.getSnapshot().map((x) => x.message).join(' ')).toMatch(/Daniel a marcat inclinat cu bara ca ocupat/);
    expect(screen.queryByTestId('swap-pick-sheet')).not.toBeInTheDocument();
  });

  it('a mark older than 5 minutes is stale (the machine has freed up) → nothing moves', async () => {
    readLive.mockResolvedValue(friendBeat([{ engineName: 'Incline Barbell Bench', at: Date.now() - 6 * 60_000 }]));
    await renderAndWait();
    await waitFor(() => expect(readLive).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId('wv2-exname').textContent).toContain('inclinat cu bara');
  });

  it('a mark on another machine → nothing moves', async () => {
    readLive.mockResolvedValue(friendBeat([{ engineName: 'Pec Deck / Cable Fly', at: Date.now() }]));
    await renderAndWait();
    await waitFor(() => expect(readLive).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId('wv2-exname').textContent).toContain('inclinat cu bara');
  });

  it('a mark arriving between Logheaza and the rating moves nothing: the pending set stays on its lift (Codex audit 12-15)', async () => {
    readLive.mockResolvedValue(friendBeat());
    await renderAndWait();
    await waitFor(() => expect(readLive).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn')); // the set waits for its rating
    const polls = readLive.mock.calls.length;
    readLive.mockResolvedValue(friendBeat([{ engineName: 'Incline Barbell Bench', at: Date.now() }]));
    await waitFor(() => expect(readLive.mock.calls.length).toBeGreaterThan(polls), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId('wv2-exname').textContent).toContain('inclinat cu bara');
  });

  it('my own "Ocupat" goes out in my beat', async () => {
    readLive.mockResolvedValue(friendBeat());
    await renderAndWait();
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    await waitFor(() => {
      const beats = writeBeat.mock.calls.map((c) => (c as unknown[])[1] as { busy?: Array<{ engineName: string }> });
      expect(beats.some((b) => b.busy?.some((m) => m.engineName === 'Incline Barbell Bench'))).toBe(true);
    });
  });

  it('"Ocupat" is remembered for the next plans, once the session ends (dp_crowded_station_v1)', async () => {
    readLive.mockResolvedValue(friendBeat());
    await renderAndWait();
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    expect(localStorage.getItem('dp-busy-stations')).toBeNull();
    useWorkoutStore.getState().finishSession({ ts: Date.now(), exercises: [] } as unknown as Parameters<ReturnType<typeof useWorkoutStore.getState>['finishSession']>[0]);
    const kept = JSON.parse(localStorage.getItem('dp-busy-stations') ?? '{}') as Record<string, Record<string, number[]>>;
    expect(Object.values(kept)[0]?.['Incline Barbell Bench']).toHaveLength(1);
  });
});
