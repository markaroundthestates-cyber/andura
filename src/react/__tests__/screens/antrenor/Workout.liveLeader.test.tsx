// Founder 2026-12-22: whoever starts the shared session leads. The real workout screen as
// guest and as host: what the host replaces arrives, what a guest does stays with him.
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
import type { Beat } from '../../../lib/liveSession';

const hostBeat = (marks: Partial<Beat> = {}) => ({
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

type Sent = Omit<Beat, 'name' | 'ts'>;
const sent = (): Sent[] => writeBeat.mock.calls.map((c) => (c as unknown[])[1] as Sent);
const guestBeat = (marks: Partial<Beat>) => {
  const b = hostBeat(marks);
  return { ...b, beats: { guest: { ...b.beats.host1, name: 'Bob' } } };
};
const twoPolls = async (): Promise<void> => {
  const n = readLive.mock.calls.length;
  await waitFor(() => expect(readLive.mock.calls.length).toBeGreaterThan(n + 1), { timeout: 8000 });
  await new Promise((r) => setTimeout(r, 50));
};
/** "Nu vreau", then the first row of the sheet. */
const replaceCurrent = async (): Promise<void> => {
  fireEvent.click(screen.getByTestId('wv2-ex-action-nuvreau'));
  fireEvent.click(await screen.findByTestId('swap-pick-row-0'));
  await waitFor(() => expect(order()[0]).not.toBe('Lat Pulldown'));
};

afterEach(() => {
  useWorkoutStore.setState({ liveSession: null });
  toast.clear();
  _resetI18nCache();
});

describe('live session — the host leads (live_leader_v1)', () => {
  it('guest: the exercise he replaced is replaced here and I am told', async () => {
    readLive.mockResolvedValue(hostBeat({ swaps: [{ of: 'Lat Pulldown', to: 'Cable Row' }] }));
    await renderAndWait();
    await waitFor(() => expect(order()[0]).toBe('Cable Row'), { timeout: 5000 });
    expect(exName()).not.toContain('Helcometru');
    expect(useWorkoutStore.getState().performedExercises[0]?.engineName).toBe('Cable Row');
    expect(toasts()).toMatch(/Daniel a schimbat Helcometru cu/);
    // My beat still stands for the same step.
    await waitFor(() => expect(sent().at(-1)).toMatchObject({ engineName: 'Cable Row', of: 'Lat Pulldown' }));
  });

  it('guest: my own replacement and my "Fa-l acum" are not sent, my "Ocupat" is', async () => {
    readLive.mockResolvedValue(hostBeat());
    await renderAndWait();
    await replaceCurrent();
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    await waitFor(() => expect(sent().some((b) => b.busy?.some((m) => m.of === 'Lat Pulldown'))).toBe(true));
    const slot = Object.keys(useWorkoutStore.getState().deferredExercises)[0]!;
    fireEvent.click(await screen.findByTestId(`deferred-now-${slot}`));
    await waitFor(() => expect(sent().at(-1)?.of).toBe('Lat Pulldown'));
    expect(sent().some((b) => b.now !== undefined || b.swaps !== undefined)).toBe(false);
  });

  it('host: my replacement goes out, and so does putting the original back', async () => {
    who = 'host1';
    readLive.mockResolvedValue({ ...hostBeat(), beats: {} });
    await renderAndWait();
    expect(sent().every((b) => b.swaps === undefined)).toBe(true);
    await replaceCurrent();
    const to = order()[0]!;
    await waitFor(() => expect(sent().at(-1)?.swaps).toContainEqual({ of: 'Lat Pulldown', to }));
    fireEvent.click(await screen.findByTestId('swap-back-to-original'));
    await waitFor(() => expect(sent().at(-1)?.swaps).toContainEqual({ of: 'Lat Pulldown', to: 'Lat Pulldown' }));
  });

  it('host: a guest\'s "Fa-l acum" and replacements move nothing here, his "Ocupat" still does', async () => {
    who = 'host1';
    readLive.mockResolvedValue(guestBeat({ now: [{ engineName: 'Pushdown', at: Date.now() }], swaps: [{ of: 'Lat Pulldown', to: 'Cable Row' }] }));
    await renderAndWait();
    await twoPolls();
    expect(order()).toEqual(['Lat Pulldown', 'Hammer Curl', 'Incline DB Curl', 'Cable Triceps Pushdown Straight Bar']);
    readLive.mockResolvedValue(guestBeat({ busy: [{ engineName: 'Hammer Curl', at: Date.now(), after: 'Incline DB Curl' }] }));
    await waitFor(() => expect(order()).toEqual(['Lat Pulldown', 'Incline DB Curl', 'Hammer Curl', 'Cable Triceps Pushdown Straight Bar']), { timeout: 5000 });
  }, 20_000);

  it('a replaced slot still follows an order mark read in the same poll', async () => {
    readLive.mockResolvedValue(hostBeat({
      swaps: [{ of: 'Hammer Curl', to: 'Machine Preacher Curl' }],
      busy: [{ engineName: 'Machine Preacher Curl', of: 'Hammer Curl', at: Date.now(), after: 'Incline DB Curl' }],
    }));
    await renderAndWait();
    await waitFor(() => expect(order()[1]).toBe('Incline DB Curl'), { timeout: 8000 });
    expect(order()[2]).toBe('Machine Preacher Curl');
  }, 15_000);

  it('a host on an older app (no new field): nothing is replaced, the order still follows', async () => {
    readLive.mockResolvedValue(hostBeat({ now: [{ engineName: 'Pushdown', at: Date.now() }] }));
    await renderAndWait();
    await waitFor(() => expect(order()[0]).toBe('Cable Triceps Pushdown Straight Bar'), { timeout: 5000 });
    expect([...order()].sort()).toEqual(FIXTURE.exercises.map((e) => e.engineName).sort());
  });

  it('a malformed field from another phone changes nothing', async () => {
    readLive.mockResolvedValue(hostBeat({ swaps: [null, { of: 1, to: 2 }, { of: 'Lat Pulldown' }] as never }));
    await renderAndWait();
    await twoPolls();
    expect(order()[0]).toBe('Lat Pulldown');
  }, 15_000);

  it('flag off: as before, no replacement and "Fa-l acum" goes both ways', async () => {
    localStorage.setItem('_devFlags', JSON.stringify({ live_leader_v1: false }));
    who = 'host1';
    readLive.mockResolvedValue(guestBeat({ now: [{ engineName: 'Pushdown', at: Date.now() }], swaps: [{ of: 'Lat Pulldown', to: 'Cable Row' }] }));
    await renderAndWait();
    await waitFor(() => expect(order()[0]).toBe('Cable Triceps Pushdown Straight Bar'), { timeout: 5000 });
    expect(order()[1]).toBe('Lat Pulldown');
  });
});
