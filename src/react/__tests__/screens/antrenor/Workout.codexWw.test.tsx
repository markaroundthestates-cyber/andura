// Codex fix-review 12-16 ww — live session screen: progress bar after a swap (#2), the
// rest preview of a lift already started and on a minus day (#3), the live PR check
// (#4), a reps-only set-shape step (#5), and the swap row while a set waits for its
// rating (#6). Real Workout + store; only getTodayWorkout / partner / live beat mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const ex = (id: string, name: string, engineName: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, engineName, sets: 3, targetReps: 8, targetKg: 40, restSec: 90, ...extra });

const BASE = {
  workoutTitle: 'Push', exerciseCount: 2, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [
    ex('incline-barbell-bench-0', 'inclinat cu bara', 'Incline Barbell Bench', { targetKg: 60 }),
    ex('incline-db-press-1', 'Impins inclinat', 'Incline DB Press', { targetReps: 10, targetKg: 22 }),
  ],
};

vi.mock('../../../lib/engineWrappers', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers');
  return { ...actual, getTodayWorkout: vi.fn(async () => BASE), getWhyExerciseSummary: vi.fn(() => 'x') };
});
vi.mock('../../../lib/partner', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/partner')>('../../../lib/partner');
  return { ...actual, partnerUid: () => 'me' };
});
vi.mock('../../../lib/liveSession', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/liveSession')>('../../../lib/liveSession');
  return { ...actual, readLive: vi.fn(async () => null), writeBeat: vi.fn(async () => undefined), endLive: vi.fn(async () => undefined) };
});

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { DB } from '../../../../db.js';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { getTodayWorkout } from '../../../lib/engineWrappers';
import { toast } from '../../../lib/toast';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

function renderWorkout() {
  return render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/post-rpe" element={<div data-testid="probe-rpe" />} />
        <Route path="/app/antrenor/equipment-swap" element={<div data-testid="probe-eq" />} />
        <Route path="/app/antrenor" element={<div data-testid="probe-antrenor" />} />
      </Routes>
    </MemoryRouter>,
  );
}
async function waitLoaded() {
  await waitFor(() => expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.queryByTestId('wv2-exname')).not.toBeNull());
}
// The rating buttons render a tick after the log tap; under the full suite's load
// that tick can come late, so wait for them instead of reading the DOM at once.
const rate = async (r: 'usor' | 'potrivit' | 'greu') => {
  const b = await waitFor(() => {
    const el = document.querySelector(`button[data-rating="${r}"]`) as HTMLButtonElement | null;
    if (!el) throw new Error('no rating button ' + r);
    return el;
  });
  fireEvent.click(b);
};
const set = (kg: number, reps = 8, extra: Record<string, unknown> = {}) =>
  ({ kg, reps, rating: 'potrivit' as const, timestamp: Date.now() - 1000, ...extra });
/** Prior session logs (one week back) for `name` at `w` x 8. */
const seedLogs = (name: string, w: number) => {
  const weekAgo = Date.now() - 7 * 86_400_000;
  DB.set('logs', [0, 1, 2].map((k) => ({ ex: name, w, kg: w, reps: '8', rpe: 7.5, set: k + 1, sets: 1, ts: weekAgo + k * 150_000, session: weekAgo })));
};

beforeEach(() => {
  vi.mocked(getTodayWorkout).mockResolvedValue(BASE as never);
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'idle', history: {}, sessionStart: null, pausedSnapshot: null, lastSession: null,
    refusalTriedByEx: {}, droppedExercises: {}, deferredExercises: {}, performedExercises: {}, sessionExercises: null,
    restEndsAt: null, restInitialSec: 0, pendingAdvance: false, liveSession: null, liveRec: null,
    prHit: false, prData: null, sessionContext: null,
  });
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify({ dp_rep_class_v1: false, dp_load_model_v1: false }));
  setLocale('ro'); _resetI18nCache(); setLocale('ro');
  toast.clear();
});
afterEach(() => { vi.useRealTimers(); toast.clear(); _resetI18nCache(); });

describe('#2 progress bar after a mid-exercise swap', () => {
  it('2 sets kept from the swapped lift count in the total: 4/6, not 4/4 with 3 sets left', async () => {
    renderWorkout();
    await waitLoaded();
    act(() => { useWorkoutStore.setState({ history: { 0: [set(60), set(60)] } }); });
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    fireEvent.click(await screen.findByTestId('swap-pick-row-0'));
    await waitFor(() => expect(screen.getByTestId('wv2-exname').textContent).not.toContain('inclinat cu bara'));
    const hist = useWorkoutStore.getState().history;
    act(() => { useWorkoutStore.setState({ history: { ...hist, 0: [set(50)] }, exIdx: 1, phase: 'logging' }); });
    await waitFor(() => expect(screen.getByTestId('wv2-exname').textContent).toContain('Impins inclinat'));
    expect(screen.getByTestId('workout-progress-sets').textContent).toMatch(/4\D+6/);
  });
});

describe('fixing a set already logged', () => {
  it('0 reps: says why and stays open; nothing changes until it is valid', async () => {
    renderWorkout();
    await waitLoaded();
    act(() => { useWorkoutStore.setState({ history: { 0: [set(60)] } }); });
    fireEvent.click(await screen.findByTestId('set-history-0'));
    fireEvent.change(screen.getByTestId('edit-logged-set-reps'), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('edit-logged-set-save'));
    expect(screen.getByTestId('edit-logged-set-error').textContent).toBe('Repetari intre 1 si 100.');
    expect(useWorkoutStore.getState().history[0]![0]).toMatchObject({ kg: 60, reps: 8 });
    fireEvent.change(screen.getByTestId('edit-logged-set-reps'), { target: { value: '7' } });
    fireEvent.click(screen.getByTestId('edit-logged-set-save'));
    expect(useWorkoutStore.getState().history[0]![0]).toMatchObject({ kg: 60, reps: 7 });
    expect(screen.queryByTestId('edit-logged-set')).toBeNull();
  });
});

describe('#3 rest preview of the next lift', () => {
  it('a lift already started previews the slot it resumes on (24), not its opener (16)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValue({
      ...BASE,
      exercises: [
        ex('incline-barbell-bench-0', 'inclinat cu bara', 'Incline Barbell Bench', { sets: 1, targetKg: 60 }),
        ex('incline-db-press-1', 'Impins inclinat', 'Incline DB Press', { sets: 3, targetKg: 24, targetReps: 8, setTargets: [{ kg: 16, reps: 10 }, { kg: 24, reps: 8 }, { kg: 24, reps: 8 }] }),
      ],
    } as never);
    renderWorkout();
    await waitLoaded();
    act(() => { useWorkoutStore.setState({ history: { 1: [set(16, 10, { engineName: 'Incline DB Press' })] } }); });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    await rate('potrivit');
    const upNext = (await screen.findByTestId('rest-up-next')).textContent ?? '';
    fireEvent.click(screen.getByTestId('rest-skip'));
    await waitFor(() => expect(screen.getByTestId('wv2-exname').textContent).toContain('Impins inclinat'), { timeout: 4000 });
    expect(screen.getByTestId('setlog-tinta-kg').textContent).toContain('24');
    expect(upNext).toContain('24 kg');
    expect(upNext).not.toContain('16 kg');
  }, 10000);

  it('on a minus day the preview applies the same history floor as the lift on arrival', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValue({
      ...BASE,
      intensityMod: 'minus',
      exercises: [
        ex('incline-barbell-bench-0', 'inclinat cu bara', 'Incline Barbell Bench', { sets: 1, targetKg: 60 }),
        ex('db-lateral-raise-1', 'Ridicari laterale', 'DB Lateral Raise', { sets: 3, targetKg: 10, targetReps: 12 }),
      ],
    } as never);
    seedLogs('DB Lateral Raise', 10);
    renderWorkout();
    await waitLoaded();
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    await rate('potrivit');
    const upNext = (await screen.findByTestId('rest-up-next')).textContent ?? '';
    fireEvent.click(screen.getByTestId('rest-skip'));
    await waitFor(() => expect(screen.getByTestId('wv2-exname').textContent).toContain('Ridicari laterale'), { timeout: 4000 });
    const kg = (screen.getByTestId('setlog-tinta-kg').textContent ?? '').match(/[\d.]+/)?.[0];
    expect(kg).toBeTruthy();
    expect(upNext).toContain(`${kg} kg`);
  }, 10000);

  it('on a minus day a body lift waits with its first plate, at the reps he does without it', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValue({
      ...BASE,
      intensityMod: 'minus',
      exercises: [
        ex('incline-barbell-bench-0', 'inclinat cu bara', 'Incline Barbell Bench', { sets: 1, targetKg: 60 }),
        ex('pull-up-1', 'Tractiuni', 'Pull-up', { sets: 3, targetKg: 2.5, targetReps: 6, isBodyweight: true, lighterDay: { kg: 0, reps: 10 } }),
      ],
    } as never);
    renderWorkout();
    await waitLoaded();
    await act(async () => {}); // the effects of the plan's arrival, before the tap
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    await rate('potrivit');
    const upNext = (await screen.findByTestId('rest-up-next')).textContent ?? '';
    expect(upNext).toContain('10');
    expect(upNext).not.toContain('2.5');
    fireEvent.click(screen.getByTestId('rest-skip'));
    await waitFor(() => expect(screen.getByTestId('wv2-exname').textContent).toContain('Tractiuni'), { timeout: 4000 });
    expect(screen.getByTestId('setlog-tinta-reps').textContent).toContain('10');
    expect(document.body.textContent).not.toContain('2.5');
  }, 10000);
});

describe('#4 live PR check', () => {
  const legPress = () => vi.mocked(getTodayWorkout).mockResolvedValue({
    ...BASE,
    exercises: [
      ex('leg-press-0', 'Presa picioare', 'Leg Press', { sets: 3, targetKg: 55 }),
      ex('incline-db-press-1', 'Impins inclinat', 'Incline DB Press', { targetReps: 10, targetKg: 22 }),
    ],
  } as never);

  it('60 kept from a swapped-away slot of the same lift, then 55: no PR', async () => {
    legPress();
    seedLogs('Leg Press', 50);
    renderWorkout();
    await waitLoaded();
    act(() => { useWorkoutStore.setState({ history: { 1000: [set(60, 8, { engineName: 'Leg Press' }), set(60, 8, { engineName: 'Leg Press' })] } }); });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    await rate('potrivit');
    await waitFor(() => expect(useWorkoutStore.getState().history[0]?.length).toBe(1));
    expect(useWorkoutStore.getState().prHit).toBe(false);
  });

  it('a 90 kg calibration set today does not hide a real PR over last week', async () => {
    legPress();
    seedLogs('Leg Press', 50);
    renderWorkout();
    await waitLoaded();
    act(() => { useWorkoutStore.setState({ history: { 0: [set(90, 8, { engineName: 'Leg Press', calibration: true, timestamp: Date.now() - 180_000 })] } }); });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    await rate('potrivit');
    await waitFor(() => expect(useWorkoutStore.getState().history[0]?.length).toBe(2));
    expect(useWorkoutStore.getState().prHit).toBe(true);
  });
});

describe('#5 a reps-only set-shape step', () => {
  it('50x10 → 50x8 → 60x8: after set 1 the next set is 50 x 8', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValue({
      ...BASE,
      exercises: [
        ex('lat-pulldown-0', 'Tractiuni la helcometru', 'Lat Pulldown', { sets: 3, targetKg: 60, targetReps: 8, setTargets: [{ kg: 50, reps: 10 }, { kg: 50, reps: 8 }, { kg: 60, reps: 8 }] }),
        ex('incline-db-press-1', 'Impins inclinat', 'Incline DB Press', { targetReps: 10, targetKg: 22 }),
      ],
    } as never);
    renderWorkout();
    await waitLoaded();
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    await rate('potrivit');
    const next = (await screen.findByTestId('rest-next-set')).textContent ?? '';
    expect(next).toMatch(/50 kg\D+8/);
    expect(useWorkoutStore.getState().liveRec).toMatchObject({ kg: 50, reps: 8 });
  });
});

describe('#6 the swap row while a set waits for its rating', () => {
  it('Ocupat / Lipsa / Nu vreau are disabled after Logheaza until the set is rated', async () => {
    renderWorkout();
    await waitLoaded();
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    expect(screen.getByTestId('wv2-ex-action-ocupat')).toBeDisabled();
    expect(screen.getByTestId('wv2-ex-action-lipsa')).toBeDisabled();
    expect(screen.getByTestId('wv2-ex-action-nuvreau')).toBeDisabled();
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    expect(screen.getByTestId('wv2-exname').textContent).toContain('inclinat cu bara');
    expect(document.querySelector('button[data-rating="greu"]')).not.toBeNull();
  });
});
