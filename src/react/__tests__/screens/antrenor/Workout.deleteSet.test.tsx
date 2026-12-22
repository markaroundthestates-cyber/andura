// "Sterge setul" in the live workout: inside the editor a done chip opens, two taps.
// Real Workout + store; only the plan and the partner's network are mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const ex = (id: string, name: string, engineName: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, engineName, sets: 3, targetReps: 8, targetKg: 60, restSec: 90, ...extra });
const PLAN = {
  workoutTitle: 'Push', exerciseCount: 2, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [ex('a', 'Inclinat cu bara', 'Incline Barbell Bench'), ex('b', 'Impins inclinat', 'Incline DB Press', { targetKg: 22 })],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));
vi.mock('../../../lib/partner', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/partner')>('../../../lib/partner')), partnerUid: () => 'me',
}));
vi.mock('../../../lib/liveSession', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/liveSession')>('../../../lib/liveSession')),
  readLive: vi.fn(async () => null), writeBeat: vi.fn(async () => true), endLive: vi.fn(async () => undefined),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { getTodayWorkout } from '../../../lib/engineWrappers';
import { writeBeat } from '../../../lib/liveSession';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const START = Date.now() - 600_000;
const st = () => useWorkoutStore.getState();
const set = (kg: number, extra: Record<string, unknown> = {}) =>
  ({ kg, reps: 8, rating: 'potrivit' as const, timestamp: Date.now() - 1000, exerciseName: 'Inclinat cu bara', engineName: 'Incline Barbell Bench', ...extra });

async function open(state: Record<string, unknown>) {
  useWorkoutStore.setState({ sessionStart: START, phase: 'logging', ...state } as never);
  const view = render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByTestId('set-history');
  return view;
}
const tap = (id: string) => fireEvent.click(screen.getByTestId(id));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(getTodayWorkout).mockResolvedValue(PLAN as never);
  vi.mocked(writeBeat).mockClear();
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
  setLocale('ro'); _resetI18nCache(); setLocale('ro');
});
afterEach(() => { _resetI18nCache(); });

describe('live workout — delete one set', () => {
  it('asks first; "Pastreaza" keeps it, "Sterge" removes it and the chips move up', async () => {
    await open({ history: { 0: [set(60), set(600)] } });
    tap('set-history-1');
    tap('set-delete-cta');
    expect(screen.getByTestId('set-delete-question').textContent).toContain('Stergi setul 2?');
    tap('set-delete-keep');
    expect(st().history[0]).toHaveLength(2);
    tap('set-delete-cta');
    tap('set-delete-accept');
    expect(st().history[0]!.map((s) => s.kg)).toEqual([60]);
    expect(screen.queryByTestId('edit-logged-set')).toBeNull();
    expect(screen.queryByTestId('set-history-1')).toBeNull();
    expect(screen.getByTestId('set-history-0')).toBeTruthy();
  });

  it('the last set deleted: the next one opens on the load that set was offered, also after a reload', async () => {
    const view = await open({ history: { 0: [set(60, { recKg: 60 }), set(80, { recKg: 62.5 })] } });
    tap('set-history-1'); tap('set-delete-cta'); tap('set-delete-accept');
    expect(st().liveRec).toMatchObject({ exIdx: 0, setIdx: 1, kg: 62.5, reps: 8 });
    await waitFor(() => expect(screen.getByTestId('log-dock').textContent).toContain('62.5'));
    view.unmount();
    await open({});
    await waitFor(() => expect(screen.getByTestId('log-dock').textContent).toContain('62.5'));
  });

  it('a bodyweight set cannot be corrected, only deleted', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValue({ ...PLAN, exercises: [ex('p', 'Flotari', 'Push-Up', { isBodyweight: true, targetKg: 0 }), PLAN.exercises[1]] } as never);
    await open({ history: { 0: [set(54, { addedKg: 0 }), set(54, { addedKg: 0 })] } });
    tap('set-history-0');
    expect(screen.queryByTestId('edit-logged-set-kg')).toBeNull();
    tap('set-delete-keep');
    expect(screen.queryByTestId('edit-logged-set')).toBeNull();
    tap('set-history-0'); tap('set-delete-accept');
    expect(st().history[0]).toHaveLength(1);
  });

  it('training together: only my own beat changes, one set back', async () => {
    await open({ history: { 0: [set(60), set(60)] }, liveSession: { host: 'me', startedAt: Date.now() - 600_000 } });
    await waitFor(() => expect(vi.mocked(writeBeat).mock.calls.at(-1)?.[1]).toMatchObject({ setIdx: 2 }));
    tap('set-history-0'); tap('set-delete-cta'); tap('set-delete-accept');
    await waitFor(() => expect(vi.mocked(writeBeat).mock.calls.at(-1)?.[1]).toMatchObject({ setIdx: 1, engineName: 'Incline Barbell Bench' }));
  });
});
