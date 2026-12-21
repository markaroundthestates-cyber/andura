// ══ SESSION PILL TESTS — task_13 conditional render + tap navigate ═══════
// MemoryRouter jsdom paradigm per D020. workoutStore reset beforeEach.

import type { JSX } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

// Phase 6 task_02 Option C — mock async getTodayWorkout returns Phase 5
// fixture preserve existing exercise-name assertions. Per DECISIONS.md §D027.
const PHASE_5_FIXTURE = {
  workoutTitle: 'Push (piept si umeri)',
  exerciseCount: 5,
  estimatedDuration: 50,
  intensityMod: 'normal' as const,
  volumeKg: 12450,
  exercises: [
    { id: 'bench-press', name: 'Bench Press', sets: 4, targetReps: 10, targetKg: 22.5, restSec: 90 },
    { id: 'overhead-press', name: 'Overhead Press', sets: 4, targetReps: 8, targetKg: 17.5, restSec: 120 },
    { id: 'incline-db', name: 'Incline DB', sets: 3, targetReps: 12, targetKg: 14, restSec: 75 },
    { id: 'lateral-raise', name: 'Lateral Raise', sets: 3, targetReps: 15, targetKg: 6, restSec: 60 },
    { id: 'tricep-pushdown', name: 'Tricep Pushdown', sets: 3, targetReps: 12, targetKg: 25, restSec: 60 },
  ],
};

vi.mock('../../lib/engineWrappers', () => ({
  getTodayWorkout: vi.fn(async () => PHASE_5_FIXTURE),
}));

import { SessionPill } from '../../components/SessionPill';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { getTodayWorkout } from '../../lib/engineWrappers';

function LocationProbe(): JSX.Element {
  const loc = useLocation();
  return <div data-testid="probe" data-pathname={loc.pathname} />;
}

function renderPill(initialPath: string = '/app/antrenor') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="*" element={<><SessionPill /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>
  );
}

function resetStore(): void {
  useWorkoutStore.setState({
    exIdx: 0,
    setIdx: 0,
    phase: 'idle',
    prHit: false,
    prData: null,
    history: {},
    sessionStart: null,
    lastRating: null,
    pausedSnapshot: null,
    lastSession: null,
    sessionExercises: null,
    streak: 0,
  });
  localStorage.clear();
}

describe('SessionPill — conditional render', () => {
  beforeEach(() => {
    resetStore();
  });

  it('NU render cand phase=idle + NU paused snapshot', () => {
    renderPill();
    expect(screen.queryByTestId('session-pill')).not.toBeInTheDocument();
  });

  it('renders cand phase=logging + sessionStart set + route NU workout', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/antrenor');
    expect(screen.getByTestId('session-pill')).toBeInTheDocument();
  });

  it('names the exercise of the running session, not the one the plan has in that slot', async () => {
    const start = Date.now();
    useWorkoutStore.setState({
      phase: 'logging',
      sessionStart: start,
      exIdx: 1,
      sessionExercises: { sessionStart: start, list: [{ name: 'Bench Press' }, { name: 'Arnold Press' }] as never },
    });
    renderPill('/app/antrenor');
    await act(async () => {});
    expect(screen.getByTestId('session-pill').textContent).toMatch(/^Arnold Press/);
  });

  it('a list kept from another session is ignored: the plan names the exercise', async () => {
    const start = Date.now();
    useWorkoutStore.setState({
      phase: 'logging',
      sessionStart: start,
      exIdx: 1,
      sessionExercises: { sessionStart: start - 1, list: [{ name: 'Bench Press' }, { name: 'Arnold Press' }] as never },
    });
    renderPill('/app/antrenor');
    expect(await screen.findByText(/^Overhead Press/)).toBeInTheDocument();
  });

  it('NU render cand route=workout (anti-duplicate)', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/antrenor/workout');
    expect(screen.queryByTestId('session-pill')).not.toBeInTheDocument();
  });

  it('NU render pe post-rpe (overlap cu Continue — Daniel 2026-06-02)', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/antrenor/post-rpe');
    expect(screen.queryByTestId('session-pill')).not.toBeInTheDocument();
  });

  it('NU render pe post-summary (overlap cu CTA completion flow)', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/antrenor/post-summary');
    expect(screen.queryByTestId('session-pill')).not.toBeInTheDocument();
  });

  it('renders pe alt tab (progres / istoric / cont) cand active session', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/progres');
    expect(screen.getByTestId('session-pill')).toBeInTheDocument();
  });

  it('renders paused state cand pausedSnapshot present + phase=idle', () => {
    useWorkoutStore.setState({
      phase: 'idle',
      sessionStart: null,
      pausedSnapshot: {
        title: 'Push',
        meta: 'ex 2',
        exIdx: 1,
        setIdx: 0,
        phase: 'logging',
        history: {},
        sessionStart: Date.now() - 60000,
      },
    });
    renderPill('/app/antrenor');
    const pill = screen.getByTestId('session-pill');
    expect(pill).toBeInTheDocument();
    expect(pill).toHaveAttribute('data-state', 'paused');
    expect(pill.textContent).toMatch(/Resume current session/i);
  });

  it('data-state=active cand sessionStart set', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/cont');
    expect(screen.getByTestId('session-pill')).toHaveAttribute('data-state', 'active');
  });
});

describe('SessionPill — aerobic mode-gate', () => {
  beforeEach(() => {
    resetStore();
  });
  afterEach(() => {
    useOnboardingStore.getState().setField('trainingType', 'gym');
  });

  it('NU render pentru user pure aerobic (active session)', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    useOnboardingStore.getState().setField('trainingType', 'aerobic');
    renderPill('/app/progres');
    expect(screen.queryByTestId('session-pill')).not.toBeInTheDocument();
  });

  it('render pentru user both (gym access pastrat)', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    useOnboardingStore.getState().setField('trainingType', 'both');
    renderPill('/app/progres');
    expect(screen.getByTestId('session-pill')).toBeInTheDocument();
  });
});

describe('SessionPill — content render', () => {
  beforeEach(() => {
    resetStore();
  });

  it('renders exercise name + elapsed min for active session', async () => {
    useWorkoutStore.setState({
      phase: 'logging',
      sessionStart: Date.now() - 5 * 60 * 1000, // 5 min ago
      exIdx: 0,
    });
    renderPill('/app/antrenor');
    // Phase 6 task_02 Option C async: await getTodayWorkout resolve
    await waitFor(() => {
      const pill = screen.getByTestId('session-pill');
      expect(pill.textContent).toMatch(/Bench Press/i);
    });
    expect(screen.getByTestId('session-pill').textContent).toMatch(/5 min/);
  });

  it('exIdx advance reflects in pill exercise name', async () => {
    useWorkoutStore.setState({
      phase: 'logging',
      sessionStart: Date.now(),
      exIdx: 1, // Overhead Press
    });
    renderPill('/app/antrenor');
    await waitFor(() => {
      expect(screen.getByTestId('session-pill').textContent).toMatch(/Overhead Press/i);
    });
  });

  it('aria-label localized to "Resume current session" under EN default', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/antrenor');
    expect(
      screen.getByRole('button', { name: /Resume current session/i })
    ).toBeInTheDocument();
  });
});

describe('SessionPill — tap navigation', () => {
  beforeEach(() => {
    resetStore();
  });

  it('tap navigates la /app/antrenor/workout', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/antrenor');
    fireEvent.click(screen.getByTestId('session-pill'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/workout'
    );
  });

  it('tap din paused state navigates workout', () => {
    useWorkoutStore.setState({
      phase: 'idle',
      sessionStart: null,
      pausedSnapshot: {
        title: 'Push',
        meta: 'ex 1',
        exIdx: 0,
        setIdx: 0,
        phase: 'logging',
        history: {},
        sessionStart: Date.now() - 60000,
      },
    });
    renderPill('/app/cont');
    fireEvent.click(screen.getByTestId('session-pill'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/workout'
    );
  });

  it('tap din paused resumes the snapshot (the logged sets survive)', () => {
    const start = Date.now() - 600000;
    const history = { 0: [{ kg: 60, reps: 8, rating: 'potrivit' as const, timestamp: start + 60000 }] };
    useWorkoutStore.setState({
      phase: 'idle',
      sessionStart: null,
      pausedSnapshot: { title: 'Push', meta: 'ex 1', exIdx: 1, setIdx: 0, phase: 'logging', history, sessionStart: start },
    });
    renderPill('/app/antrenor');
    fireEvent.click(screen.getByTestId('session-pill'));
    const st = useWorkoutStore.getState();
    expect(st.pausedSnapshot).toBeNull();
    expect(st.sessionStart).toBe(start);
    expect(st.exIdx).toBe(1);
    expect(st.history).toEqual(history);
  });
});

describe('SessionPill — live elapsed update (fake timers)', () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('elapsed updates per second visible la min crossover (60s → 1 min)', () => {
    useWorkoutStore.setState({
      phase: 'logging',
      sessionStart: Date.now(),
    });
    renderPill('/app/antrenor');
    expect(screen.getByTestId('session-pill').textContent).toMatch(/0 min/);
    act(() => {
      vi.advanceTimersByTime(61000);
    });
    expect(screen.getByTestId('session-pill').textContent).toMatch(/1 min/);
  });
});

describe('SessionPill — Romanian no-diacritics rule (D-LEGACY-064)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('no diacritics in active label', () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    const { container } = renderPill('/app/antrenor');
    expect(/[ăâîșțĂÂÎȘȚ]/.test(container.textContent ?? '')).toBe(false);
  });

  it('no diacritics in paused label', () => {
    useWorkoutStore.setState({
      phase: 'idle',
      pausedSnapshot: {
        title: 'Push',
        meta: 'ex 1',
        exIdx: 0,
        setIdx: 0,
        phase: 'logging',
        history: {},
        sessionStart: Date.now() - 60000,
      },
    });
    const { container } = renderPill('/app/antrenor');
    expect(/[ăâîșțĂÂÎȘȚ]/.test(container.textContent ?? '')).toBe(false);
  });
});

// ══ PERF — no pipeline compose when the pill will not render ═════════════════
// Founder live 2026-08-28: "paginile care nu sunt legate de antrenamentul live
// merg exagerat de prost pe telefon... se incarca in 20+ secunde". This pill sits
// in Layout.tsx, so it mounts on EVERY screen, and it used to fire an
// unconditional getTodayWorkout() — a full ~4.7s SYNCHRONOUS pipeline on a dev box
// (measured on the founder's real account; 3-5x that on a phone) even though the
// component returns null for idle/finished and `planned` is read only when it
// actually renders. These specs are the anti-recurrence guard.
describe('SessionPill — does not compose a plan it will never show', () => {
  beforeEach(() => {
    resetStore();
    vi.mocked(getTodayWorkout).mockClear();
  });

  it('idle session → NO getTodayWorkout call (the expensive pipeline is skipped)', async () => {
    useWorkoutStore.setState({ phase: 'idle', sessionStart: null });
    renderPill('/app/progres');
    await waitFor(() => expect(screen.queryByTestId('session-pill')).toBeNull());
    expect(getTodayWorkout).not.toHaveBeenCalled();
  });

  it('a LIVE session still composes (the pill needs the exercise name)', async () => {
    useWorkoutStore.setState({ phase: 'logging', sessionStart: Date.now() });
    renderPill('/app/progres');
    await waitFor(() => expect(getTodayWorkout).toHaveBeenCalled());
  });
});
