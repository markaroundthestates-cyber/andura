// ══ WORKOUT TESTS — task_08 state machine UI + timers + exit flows ═══════
// MemoryRouter jsdom paradigm per D020. vi.useFakeTimers pentru session +
// rest countdown advance.

import type { JSX } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

// Phase 6 task_02 Option C — fixture matches Phase 5 baseline shape (preserve
// existing test assertions). Async mock returns Promise; tests await loading
// state clear via waitFor. Per DECISIONS.md §D027.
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

// Mock engineWrappers BEFORE Workout import (hoisted vi.mock).
vi.mock('../../../lib/engineWrappers', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/engineWrappers')>(
    '../../../lib/engineWrappers'
  );
  return {
    ...actual,
    getPRDelta: vi.fn(() => null), // default no PR; per-test override
    // Phase 6 task_02 Option C async signature — default Phase 5 fixture preserve
    // assertions; per-test override via mockResolvedValueOnce(null) pentru empty
    // state tests.
    getTodayWorkout: vi.fn(async () => PHASE_5_FIXTURE),
    // §F-workout-05 — why-exercise explainer; default categorical summary,
    // per-test override (e.g. null → why.unavailable fallback copy).
    getWhyExerciseSummary: vi.fn(() => 'Pastram greutatea azi. Esti intr-o zona de consolidare.'),
  };
});

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { useScheduleStore } from '../../../stores/scheduleStore';
import { getPRDelta, getTodayWorkout, getWhyExerciseSummary } from '../../../lib/engineWrappers';
import { debugLog } from '../../../lib/debugLog';
import { DB } from '../../../../db.js';
import { saveReadiness, getTodayReadiness } from '../../../../engine/readiness.js';

function LocationProbe(): JSX.Element {
  const loc = useLocation();
  return <div data-testid="probe" data-pathname={loc.pathname} />;
}

function renderWorkout() {
  return render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="/app/antrenor/post-rpe" element={<LocationProbe />} />
        {/* §F-workout-03 — in-workout substitution row targets. */}
        <Route path="/app/antrenor/equipment-swap" element={<LocationProbe />} />
        <Route path="/app/antrenor/ceva-nu-merge" element={<LocationProbe />} />
        {/* P-05 — ⋯ menu action targets. */}
        <Route path="/app/antrenor/pain-button" element={<LocationProbe />} />
        <Route path="/app/antrenor/finish-early-confirm" element={<LocationProbe />} />
        <Route path="/app/antrenor" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

// Phase 6 task_02 Option C: render + await loading state clear. Workout
// component fires getTodayWorkout() în useEffect → setExercises async resolve
// → loading section unmount → log-zone/empty branch renders. Test code awaits
// loading state to clear before asserting on session UI.
async function renderWorkoutAndWait(): Promise<ReturnType<typeof renderWorkout>> {
  const result = renderWorkout();
  // Wait for loading state to clear (exercises async resolve)
  await waitFor(() => {
    expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument();
  });
  // Phase 6 task_02 Option C + §F-pass2-setloginput-02: wait for input-sync
  // useEffect to propagate kg/reps from currentExercise. Logging phase now
  // opens at pre-log `tinta` (target display, NO kg-input) per mockup wv2 two-
  // step — assert on the tinta target value instead. Empty-state skips both.
  await waitFor(() => {
    const tintaKg = screen.queryByTestId('setlog-tinta-kg');
    const emptyBack = screen.queryByTestId('workout-empty-back');
    expect(emptyBack !== null || (tintaKg !== null && (tintaKg.textContent ?? '') !== '0 kg')).toBe(true);
  });
  return result;
}

// §F-pass2-setloginput-02 — mockup wv2 two-step helper: pre-log `tinta` →
// tap "Logheaza setul" → post-log reveals the rating row → tap a rating.
// Replaces the old direct rating tap (rating was always visible pre-fix).
//
// Wave E1 — under EN default the rating button labels surface as
// Easy/Just right/Hard. The helper maps the test-facing RO alias to the
// EN label so call sites stay stable; if/when tests are re-keyed to EN
// directly this map can go away.
const EN_RATING_LABEL: Record<'Usor' | 'Potrivit' | 'Greu', RegExp> = {
  Usor: /^Easy$/i,
  Potrivit: /^Just right$/i,
  Greu: /^Hard$/i,
};
function logSet(rating: 'Usor' | 'Potrivit' | 'Greu'): void {
  fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
  fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL[rating] }));
}

// Optional kg/reps revise before rating: tap Logheaza → pencil edit → change
// inputs → rate. Mirrors mockup post-log pencil affordance.
function logSetWithEdit(
  rating: 'Usor' | 'Potrivit' | 'Greu',
  changes: { kg?: string; reps?: string } = {},
): void {
  fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
  fireEvent.click(screen.getByTestId('setlog-postlog-edit'));
  if (changes.kg !== undefined) {
    fireEvent.change(screen.getByTestId('kg-input'), { target: { value: changes.kg } });
  }
  if (changes.reps !== undefined) {
    fireEvent.change(screen.getByTestId('reps-input'), { target: { value: changes.reps } });
  }
  fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL[rating] }));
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
    restEndsAt: null,
    restInitialSec: 0,
    pendingAdvance: false,
    lastRating: null,
    pausedSnapshot: null,
    sessionPlanOptions: null,
    lastSession: null,
    streak: 0,
    sessionContext: null,
  });
  localStorage.clear();
  // dp_rep_class_v1 + dp_load_model_v1 default ON (THE FLIP 2026-06-10). These UI
  // tests assert specific legacy rep targets + autoreg load steps (e.g. the mock
  // 'Bench Press' default 10 reps + the +2.5 move-up) and the PR/log wiring around
  // them — pin both legacy arms so they exercise the UI flow, not the rep-range /
  // load-model features (covered by dp/repRange.test.js + loadModel.test.js).
  localStorage.setItem('_devFlags', JSON.stringify({ dp_rep_class_v1: false, dp_load_model_v1: false }));
  vi.mocked(getPRDelta).mockReturnValue(null);
}

describe('Workout — base render (phase=idle init → logging)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('renders Workout section cu data-phase attribute', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout')).toBeInTheDocument();
  });

  it('renders header cu first exercise title "Bench Press"', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout-title')).toHaveTextContent('Bench Press');
  });

  it('renders progress "Ex 1/5"', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout-progress')).toHaveTextContent('Ex 1/5');
  });

  it('startSession kicks off auto (phase becomes logging post-mount)', async () => {
    await renderWorkoutAndWait();
    expect(useWorkoutStore.getState().phase).toBe('logging');
    expect(useWorkoutStore.getState().sessionStart).not.toBeNull();
  });

  // Daniel P0 2026-06-05 REGRESSION — a returning user ALWAYS has a prior
  // `lastSession`, which made getCurrentMode report 'finished' (NOT 'idle'), so
  // the mount gate never called startSession → sessionStart stayed null →
  // persistSessionLogs early-returned at finish → the engine `logs` key was
  // NEVER written for any returning user (DP/recovery ran permanently
  // input-starved: "the coach never adapts"). The gate now also starts on
  // 'finished'. This test FAILS on the pre-fix gate (sessionStart stays null).
  it('starts a session for a RETURNING user (lastSession present → was mode=finished)', async () => {
    useWorkoutStore.setState({
      lastSession: { title: 'Push', meta: '5 seturi · 30 min · 910 kg', ts: Date.now() - 86_400_000 },
    });
    await renderWorkoutAndWait();
    expect(useWorkoutStore.getState().sessionStart).not.toBeNull();
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('renders log zone cu set counter "Set 1/4"', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('log-zone')).toBeInTheDocument();
    expect(screen.getByTestId('log-zone')).toHaveTextContent('Set 1/4');
  });

  it('opens pre-log tinta cu default target values (22.5 kg / 10 repetari)', async () => {
    // §F-pass2-setloginput-02 — logging phase now opens at `tinta` (target
    // display + Logheaza CTA), inputs hidden until pencil edit. Mockup wv2.
    await renderWorkoutAndWait();
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('22.5 kg');
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('10');
    expect(screen.queryByTestId('kg-input')).not.toBeInTheDocument();
  });

  it('renders kg + reps inputs after pencil edit (revise flow)', async () => {
    // §F-pass2-setloginput-02 — Logheaza → post-log → pencil reveals editable
    // inputs synced to target values.
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByTestId('setlog-postlog-edit'));
    // type="text" + local buffer (select-all fix 2026-06-07): value is the
    // string buffer, not a parsed number.
    expect((screen.getByTestId('kg-input') as HTMLInputElement).value).toBe('22.5');
    expect((screen.getByTestId('reps-input') as HTMLInputElement).value).toBe('10');
  });

  it('renders 3 rating buttons (Easy / Just right / Hard under EN default) after Logheaza', async () => {
    // §F-pass2-setloginput-02 — rating row hidden pre-log, revealed post-log.
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    expect(screen.getByRole('button', { name: /^Easy$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Just right$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Hard$/i })).toBeInTheDocument();
  });

  it('renders exit X button cu accessible name', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout-exit-trigger')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Iesi din sesiune|Leave the session/i })
    ).toBeInTheDocument();
  });
});

// Design ADDENDUM 1 — exercise demo accordion. Collapsed by default (toggle row
// only, demo panel absent); a tap expands the ExerciseMedia placeholder BENEATH
// the row + flips aria-expanded; a second tap collapses it. Presentation-only.
describe('Workout — exercise demo accordion (design ADDENDUM 1)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('renders the demo toggle collapsed by default (aria-expanded=false, panel absent)', async () => {
    await renderWorkoutAndWait();
    const toggle = screen.getByTestId('workout-demo-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('workout-demo-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('workout-exercise-media-placeholder')).not.toBeInTheDocument();
  });

  it('opens the demo panel on tap + flips aria-expanded to true', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-demo-toggle'));
    expect(screen.getByTestId('workout-demo-toggle')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('workout-demo-panel')).toBeInTheDocument();
    expect(screen.getByTestId('workout-exercise-media-placeholder')).toBeInTheDocument();
  });

  it('collapses again on a second tap (panel removed, aria-expanded back to false)', async () => {
    await renderWorkoutAndWait();
    const toggle = screen.getByTestId('workout-demo-toggle');
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('workout-demo-panel')).not.toBeInTheDocument();
  });

  // Form cue (Daniel 2026-06-02) — short technique line UNDER the demo image,
  // for the curated compound set. Covered compound (engineName 'Leg Press') →
  // cue renders; uncovered exercise → graceful nothing.
  it('renders a form cue under the demo image for a covered compound (Leg Press)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({
      ...PHASE_5_FIXTURE,
      exercises: [
        { id: 'leg-press', name: 'Presa de picioare', engineName: 'Leg Press', sets: 4, targetReps: 12, targetKg: 100, restSec: 90 },
        ...PHASE_5_FIXTURE.exercises.slice(1),
      ],
    });
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-demo-toggle'));
    const cue = screen.getByTestId('exercise-form-cue');
    expect(cue).toBeInTheDocument();
    // EN default locale — canonical Leg Press cue.
    expect(cue).toHaveTextContent(/back and hips flat/i);
  });

  it('renders NO cue line for an uncovered exercise (graceful, no empty box)', async () => {
    // Default PHASE_5_FIXTURE first exercise is name 'Bench Press' with NO
    // engineName — 'Bench Press' is not a curated cue key, so nothing renders.
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-demo-toggle'));
    expect(screen.getByTestId('workout-demo-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('exercise-form-cue')).not.toBeInTheDocument();
  });
});

// C3 — target kg modulated by the ENGINE intensityMod baseline (deload output),
// NOT the EnergyCheck self-report. Once readiness is persisted (C2) the
// self-report already shapes the prescription via the readiness read-side;
// stacking a second self-report multiplier here double-counted. Bench Press
// DP target 22.5 kg. Magnitudes (-20% / +15%) unchanged (deferred Daniel UX).
describe('Workout — engine intensity applied to target (C3)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('engine intensityMod minus reduce target kg -20% + snap echipament (22.5 → 18 → 20)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({ ...PHASE_5_FIXTURE, intensityMod: 'minus' });
    await renderWorkoutAndWait();
    // 22.5 * 0.8 = 18 → snap pe bailib_stack default (Bench Press necartografiat)
    // = cea mai apropiata treapta reala = 20 (nu 18, masina nu poate fi setata la 18).
    // waitFor: the empty exercise before the plan lands reads 5 kg (first rung).
    await waitFor(() => expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('20 kg'));
  });

  it('engine intensityMod plus creste target kg +15% + snap echipament (22.5 → 25.875 → 25)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({ ...PHASE_5_FIXTURE, intensityMod: 'plus' });
    await renderWorkoutAndWait();
    // 22.5 * 1.15 = 25.875 → snap pe bailib_stack default = 25 (cea mai apropiata
    // treapta reala; 26 nu exista pe niciun aparat).
    // waitFor: before the plan lands the empty exercise (0 kg) x 1.15 snaps to the first
    // rung (5 kg), which already satisfies renderWorkoutAndWait's "not 0 kg" gate (full-
    // suite load flake 2026-11-17).
    await waitFor(() => expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('25 kg'));
  });

  it('engine intensityMod normal pastreaza target kg neschimbat (22.5)', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('22.5 kg');
  });

  // Founder 2026-10-14 audit — the explicit "Mai usor / Mai greu azi" pick applies
  // (it used to stop at the preview banner).
  it('"Mai usor azi" → target kg -20% even with engine normal (22.5 → 18 → 20)', async () => {
    useWorkoutStore.getState().setSessionContext({ intensityMod: 'minus', painContext: null, userIntensity: 'minus' });
    await renderWorkoutAndWait();
    // waitFor: same early 5 kg (empty exercise floored to the first rung) as the +15% cases.
    await waitFor(() => expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('20 kg'));
  });

  it('"Mai greu azi" → target kg +15% even with engine normal (22.5 → 25)', async () => {
    useWorkoutStore.getState().setSessionContext({ intensityMod: 'plus', painContext: null, userIntensity: 'plus' });
    await renderWorkoutAndWait();
    // waitFor: same early 5 kg (empty exercise x 1.15) as the engine-plus case above.
    await waitFor(() => expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('25 kg'));
  });

  it('self-report sessionContext NU mai multiplica weight (anti double-count)', async () => {
    // Self-report minus, engine normal → weight stays baseline (no stacking).
    // The self-report now feeds the engine VIA readiness (C2), not a direct
    // weight multiplier here.
    useWorkoutStore.getState().setSessionContext({ intensityMod: 'minus', painContext: null });
    await renderWorkoutAndWait();
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('22.5 kg');
  });
});

// Founder 2026-10-14 ("am zis ca vreau picioare si a inceput antrenamentul de umeri
// piept") — the session runs on the plan its "Alta grupa" pick composed, not the
// scheduled one.
describe('Workout — plan from the started session', async () => {
  beforeEach(() => {
    resetStore();
    vi.mocked(getTodayWorkout).mockClear();
    useScheduleStore.setState({ days: ['training', 'training', 'training', 'training', 'training', 'training', 'training'] });
  });

  it('"Alta grupa" pick → the plan is derived with the same options', async () => {
    const legs = { differentMuscle: true, differentMuscleCluster: 'legs' };
    useWorkoutStore.getState().setSessionPlanOptions(legs);
    await renderWorkoutAndWait();
    expect(getTodayWorkout).toHaveBeenCalledWith(legs);
  });

  it('no pick → the scheduled plan', async () => {
    await renderWorkoutAndWait();
    expect(getTodayWorkout).toHaveBeenCalledWith({});
  });

  // Founder 2026-11-08 + the core-loop E2E on a Sunday: a session under way on a
  // calendar rest day (past midnight, or opened without the preview) keeps its plan.
  it('a rest day never empties the session under way', async () => {
    useScheduleStore.setState({ days: ['rest', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest'] });
    await renderWorkoutAndWait();
    expect(getTodayWorkout).toHaveBeenCalledWith({ trainOnRestDay: true });
    useScheduleStore.setState({ days: ['training', 'training', 'training', 'training', 'training', 'training', 'training'] });
  });
});

describe('Workout — state machine logging → rest', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('rating set 1 of 4 advances phase la rest', async () => {
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(useWorkoutStore.getState().phase).toBe('rest');
  });

  it('rest overlay rendered cu countdown', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    expect(screen.getByTestId('rest-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('rest-countdown')).toBeInTheDocument();
  });

  it('rest countdown starts at exercise restSec (Bench Press = 90s = 1:30)', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    expect(screen.getByTestId('rest-countdown')).toHaveTextContent('1:30');
  });

  it('logSet persists kg + reps + rating la history', async () => {
    await renderWorkoutAndWait();
    // §F-pass2-setloginput-02 — revise kg/reps via pencil edit then rate.
    logSetWithEdit('Greu', { kg: '25', reps: '8' });
    const hist = useWorkoutStore.getState().history[0];
    expect(hist).toHaveLength(1);
    // Phase 4 task_14: timestamp auto-stamped by logSet — match partial
    // pentru backward compat assertion intent (kg/reps/rating).
    expect(hist![0]).toMatchObject({ kg: 25, reps: 8, rating: 'greu' });
    expect(typeof hist![0]!.timestamp).toBe('number');
  });

  it('skip rest button transitions phase back la logging', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    expect(useWorkoutStore.getState().phase).toBe('rest');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('set history renders previous sets as done set-chips (kg/reps/rating preserved in accessible label)', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    // [11.324] re-skin: the logged set is a glowing .set-chip-done (check icon),
    // the kg x reps x rating detail moved to aria-label/title so the data is
    // not lost. testid set-history-0 still marks the logged chip.
    const chip = screen.getByTestId('set-history-0');
    expect(chip.className).toContain('set-chip-done');
    expect(chip).toHaveAttribute('aria-label', expect.stringMatching(/22.5 kg x 10 reps - usor/));
  });

  it('set counter advances "Set 2/4" after first set logged', async () => {
    await renderWorkoutAndWait();
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('log-zone')).toHaveTextContent('Set 2/4');
  });
});

describe('Workout — rest countdown timer (fake timers)', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rest countdown decrements each second', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    expect(screen.getByTestId('rest-countdown')).toHaveTextContent('1:30');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId('rest-countdown')).toHaveTextContent('1:27');
  });

  it('rest countdown reaching 0 auto-advances phase la logging', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    act(() => {
      vi.advanceTimersByTime(91000);
    });
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });
});

describe('Workout — state machine transition + advance exercise', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Phase 4 task_14 LOCK 9: advance fake timers > 30s between sets to bypass
  // aaFrictionDetect fast_sets pattern trigger (insufficient recovery).
  const advanceBeyondFastSetsWindow = (): void => {
    act(() => {
      vi.advanceTimersByTime(31000);
    });
  };

  it('logging last set of exercise (4 of 4 Bench Press) → inter-exercise rest', async () => {
    // Bug 1 — the LAST set of an exercise now earns a real, skip-able rest first
    // (the just-finished exercise's restSec), NOT a jump straight to transition.
    await renderWorkoutAndWait();
    // Log 4 sets: rest skips between + > 30s gap pentru aaFriction bypass.
    // §F-pass2-setloginput-02 — each set: Logheaza → rate (logSet helper).
    for (let i = 0; i < 4; i++) {
      logSet('Potrivit');
      if (i < 3) {
        fireEvent.click(screen.getByTestId('rest-skip'));
        advanceBeyondFastSetsWindow();
      }
    }
    // After the last set: inter-exercise rest (skip-able), not transition yet.
    expect(useWorkoutStore.getState().phase).toBe('rest');
    expect(screen.getByTestId('rest-overlay')).toBeInTheDocument();
  });

  it('inter-exercise rest countdown starts at the finished exercise restSec (Bench Press 90s = 1:30)', async () => {
    // Bug 1 — the inter-exercise rest reuses the RestOverlay with the just-
    // finished exercise's restSec (Bench Press = 90s).
    await renderWorkoutAndWait();
    for (let i = 0; i < 4; i++) {
      logSet('Potrivit');
      if (i < 3) {
        fireEvent.click(screen.getByTestId('rest-skip'));
        advanceBeyondFastSetsWindow();
      }
    }
    expect(screen.getByTestId('rest-countdown')).toHaveTextContent('1:30');
  });

  it('skipping the inter-exercise rest → transition phase shows next exercise name', async () => {
    await renderWorkoutAndWait();
    for (let i = 0; i < 4; i++) {
      logSet('Usor');
      if (i < 3) {
        fireEvent.click(screen.getByTestId('rest-skip'));
        advanceBeyondFastSetsWindow();
      }
    }
    // Skip the inter-exercise rest → transition reveal preserved.
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(useWorkoutStore.getState().phase).toBe('transition');
    expect(screen.getByTestId('transition-next-name')).toHaveTextContent('Overhead Press');
  });

  it('a page suspended through the rest comes back on time, not where the countdown froze (Codex audit 12-15)', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    expect(useWorkoutStore.getState().phase).toBe('rest');
    act(() => {
      vi.setSystemTime(Date.now() + 10 * 60_000); // a frozen tab: the clock moved, no tick ran
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('inter-exercise rest end (countdown 0) → transition → advances exIdx after 1.5s', async () => {
    await renderWorkoutAndWait();
    for (let i = 0; i < 4; i++) {
      logSet('Usor');
      if (i < 3) {
        fireEvent.click(screen.getByTestId('rest-skip'));
        advanceBeyondFastSetsWindow();
      }
    }
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    // Let the inter-exercise rest (90s) elapse → enters transition. Advance
    // exactly to the rest end (90s) so the transition's own 1.5s timer (just
    // scheduled, due at ~91.5s) is NOT also consumed in the same window.
    act(() => {
      vi.advanceTimersByTime(90000);
    });
    expect(useWorkoutStore.getState().phase).toBe('transition');
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    // Transition 1.5s delay → advanceExercise.
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(useWorkoutStore.getState().exIdx).toBe(1);
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('skipping the inter-exercise rest then transition 1.5s advances exIdx (no double-fire)', async () => {
    await renderWorkoutAndWait();
    for (let i = 0; i < 4; i++) {
      logSet('Usor');
      if (i < 3) {
        fireEvent.click(screen.getByTestId('rest-skip'));
        advanceBeyondFastSetsWindow();
      }
    }
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(useWorkoutStore.getState().phase).toBe('transition');
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    // Advances exactly once (exIdx 0 → 1), never skips a whole exercise.
    expect(useWorkoutStore.getState().exIdx).toBe(1);
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('Bug 4 — post-restore done-slot gap: advance lands on the next PENDING slot, no chained rest', async () => {
    const full = (n: number) =>
      Array.from({ length: n }, () => ({ kg: 20, reps: 10, rating: 'potrivit' as const }));
    // Cursor on exercise 0 (4 sets, 3 logged → on its last set). Slots 1 & 2 are
    // FULLY done (completed earlier, then slot 0 restored); slot 3 still PENDING.
    // nextActiveIdx skips 1,2 → 3: the DECISION rests (slot 0 is NOT the final
    // work), but the ADVANCE must land on slot 3, never the done slot 1 (which
    // would chain a spurious rest right before finish).
    useWorkoutStore.setState({
      exIdx: 0,
      phase: 'logging',
      history: { 0: full(3), 1: full(4), 2: full(3) },
      sessionStart: Date.now() - 1000,
    });
    await renderWorkoutAndWait();
    logSet('Potrivit'); // set 4/4 of exercise 0 → real inter-exercise rest (slot 3 pending)
    expect(useWorkoutStore.getState().phase).toBe('rest');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(useWorkoutStore.getState().phase).toBe('transition');
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    // Lands on the next PENDING slot (3), NOT the done slot 1 → no chained rest.
    expect(useWorkoutStore.getState().exIdx).toBe(3);
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('the rest before the next lift previews its opener, the load its first set shows', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValue({
      ...PHASE_5_FIXTURE,
      exercises: PHASE_5_FIXTURE.exercises.map((e, i) => (i === 1 ? { ...e, openKg: 12.5, openReps: 10 } : e)),
    });
    try {
      await renderWorkoutAndWait();
      for (let i = 0; i < 4; i++) {
        logSet('Usor');
        if (i < 3) {
          fireEvent.click(screen.getByTestId('rest-skip'));
          advanceBeyondFastSetsWindow();
        }
      }
      expect(screen.getByTestId('rest-up-next')).toHaveTextContent('12.5 kg');
      expect(screen.getByTestId('rest-up-next')).not.toHaveTextContent('17.5');
    } finally {
      vi.mocked(getTodayWorkout).mockImplementation(async () => PHASE_5_FIXTURE);
    }
  });

  it('the cursor never stays on a finished lift: it moves to work left', async () => {
    const full = (n: number) =>
      Array.from({ length: n }, () => ({ kg: 20, reps: 10, rating: 'potrivit' as const }));
    useWorkoutStore.setState({ exIdx: 1, phase: 'logging', history: { 0: full(4), 1: full(4) }, sessionStart: Date.now() - 1000 });
    renderWorkout();
    await waitFor(() => expect(useWorkoutStore.getState().exIdx).toBe(2));
  });

  it('every lift done (Back from the rating screen): straight back to the rating', async () => {
    const full = (n: number) =>
      Array.from({ length: n }, () => ({ kg: 20, reps: 10, rating: 'potrivit' as const }));
    useWorkoutStore.setState({
      exIdx: 4, phase: 'logging', sessionStart: Date.now() - 1000,
      history: { 0: full(4), 1: full(4), 2: full(3), 3: full(3), 4: full(3) },
    });
    renderWorkout();
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/antrenor/post-rpe'));
  });

  it('a reload inside the transition splash still advances (was stuck for good)', async () => {
    const full = (n: number) =>
      Array.from({ length: n }, () => ({ kg: 20, reps: 10, rating: 'potrivit' as const }));
    // Persisted mid-splash: exercise 0 done, phase 'transition' — the 1.5 s timer died with the page.
    useWorkoutStore.setState({ exIdx: 0, phase: 'transition', history: { 0: full(4) }, sessionStart: Date.now() - 1000 });
    renderWorkout();
    await waitFor(() => {
      expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument();
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(useWorkoutStore.getState().exIdx).toBe(1);
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });
});

// ── Rest-countdown persistence on re-mount (cycle-7) ──────────────────────────
// The rest countdown + pending inter-exercise advance used to live ONLY in
// Workout.tsx local state; only `phase` was persisted. Re-entering phase:'rest'
// (tab-switch/background then resume via SessionPill) reset the local countdown
// to 0 → the effect resolved rest INSTANTLY and, for an inter-exercise rest,
// dumped the user back on the already-completed exercise WITHOUT advancing. The
// rest state now persists (restEndsAt + restInitialSec + pendingAdvance) so a
// re-mount rehydrates the timer AND still performs the advance.
describe('Workout — rest persistence rehydrates on re-mount', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Seed a mid-INTER-EXERCISE rest: Bench Press (exIdx 0) fully logged (4/4),
  // phase=rest, pendingAdvance=true, 60s left of the 90s rest. This is exactly
  // the state a re-mount would rehydrate after a tab-switch during the rest that
  // bridges Bench Press → Overhead Press.
  function seedMidInterExerciseRest(remainingSec: number): void {
    const now = Date.now();
    useWorkoutStore.setState({
      sessionStart: now - 600_000, // 10 min in, a genuinely-live session
      exIdx: 0,
      setIdx: 0,
      phase: 'rest',
      history: {
        0: Array.from({ length: 4 }, () => ({
          kg: 22.5,
          reps: 10,
          rating: 'potrivit' as const,
          timestamp: now - 300_000,
        })),
      },
      restEndsAt: now + remainingSec * 1000,
      restInitialSec: 90,
      pendingAdvance: true,
    });
  }

  // Phase 6 task_02 — wait for the async getTodayWorkout() to resolve (loading
  // unmount), then for the RestOverlay to render. The log-zone tinta is hidden
  // during phase='rest', so renderWorkoutAndWait's tinta wait does not apply.
  async function renderRestAndWait(): Promise<void> {
    renderWorkout();
    await waitFor(() => {
      expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByTestId('rest-overlay')).toBeInTheDocument();
    });
  }

  it('re-mount mid inter-exercise rest rehydrates the countdown (NOT 0)', async () => {
    seedMidInterExerciseRest(60);
    await renderRestAndWait();
    // The rest overlay is shown and the countdown rehydrated to ~1:00, not 0:00
    // (which would have resolved rest instantly).
    expect(screen.getByTestId('rest-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('rest-countdown')).toHaveTextContent('1:00');
    // The session was NOT restarted (sessionStart preserved → mode 'resting').
    expect(useWorkoutStore.getState().phase).toBe('rest');
    expect(useWorkoutStore.getState().exIdx).toBe(0);
  });

  it('re-mount mid inter-exercise rest still advances to the NEXT exercise on rest end', async () => {
    seedMidInterExerciseRest(60);
    await renderRestAndWait();
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    // Let the rehydrated 60s rest elapse → transition (not an instant resolve).
    act(() => {
      vi.advanceTimersByTime(60000);
    });
    expect(useWorkoutStore.getState().phase).toBe('transition');
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    // Transition 1.5s → advanceExercise lands on the NEXT exercise (Overhead
    // Press, exIdx 1), NOT back on the completed Bench Press.
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(useWorkoutStore.getState().exIdx).toBe(1);
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('does NOT instant-resolve a genuine rest on the very first render', async () => {
    // A fresh inter-exercise rest with the full 90s left: on mount the countdown
    // must read 1:30, never collapse to 0 + skip the exercise.
    seedMidInterExerciseRest(90);
    await renderRestAndWait();
    expect(screen.getByTestId('rest-countdown')).toHaveTextContent('1:30');
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    expect(useWorkoutStore.getState().phase).toBe('rest');
  });
});

// ── F3 — no stale-rec flash on exercise transition (Daniel live 2026-06-10) ───
// The first `rec` event of a new exercise carried the PREVIOUS exercise's kg/reps
// (recKg state lags one render behind the exercise) → a visible wrong-weight flash
// + a double-logged rec. The emit now uses the exercise-synced target on a
// transition + dedupes by slot, so each exercise's first rec carries ITS OWN value.
describe('Workout — F3 rec emit carries the CURRENT exercise on transition', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const advanceBeyondFastSetsWindow = (): void => {
    act(() => {
      vi.advanceTimersByTime(31000);
    });
  };

  it('the first rec of exercise 2 never carries exercise 1 kg; one rec per set', async () => {
    const spy = vi.spyOn(debugLog, 'event');
    await renderWorkoutAndWait();
    // Drive Bench Press (ex0, 22.5kg) → Overhead Press (ex1, 17.5kg): log all 4
    // sets then let the inter-exercise rest + transition land us on ex1 logging.
    for (let i = 0; i < 4; i++) {
      logSet('Potrivit');
      if (i < 3) {
        fireEvent.click(screen.getByTestId('rest-skip'));
        advanceBeyondFastSetsWindow();
      }
    }
    act(() => { vi.advanceTimersByTime(90000); }); // inter-exercise rest end → transition
    act(() => { vi.advanceTimersByTime(1500); });   // transition delay → advance to ex1
    expect(useWorkoutStore.getState().exIdx).toBe(1);

    const recEvents = spy.mock.calls
      .filter((c) => c[0] === 'rec')
      .map((c) => c[1] as { exercise: string; setIdx: number; recKg: number });
    const ohpRecs = recEvents.filter((e) => e.exercise === 'Overhead Press');
    // At least one rec for the new exercise, and NONE of them carry Bench Press kg.
    expect(ohpRecs.length).toBeGreaterThan(0);
    for (const e of ohpRecs) {
      expect(e.recKg).not.toBe(22.5);      // never the previous exercise's load
      expect(e.recKg).toBe(17.5);          // its own target
    }
    // No stale cross-pollination the other way either (a Bench rec carrying 17.5).
    const benchRecs = recEvents.filter((e) => e.exercise === 'Bench Press');
    for (const e of benchRecs) expect(e.recKg).toBe(22.5);
    // Exactly one rec per (exercise,set) slot — no double-fire.
    const slots = recEvents.map((e) => `${e.exercise}:${e.setIdx}`);
    expect(new Set(slots).size).toBe(slots.length);
    spy.mockRestore();
  });
});

describe('Workout — finish last set of last exercise navigates post-rpe', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('logging last set of last exercise (Tricep Pushdown set 3/3) navigates post-rpe', async () => {
    // Seed store directly la exIdx=4 (Tricep Pushdown, last exercise) cu 2 sets logged.
    useWorkoutStore.setState({
      exIdx: 4,
      phase: 'logging',
      history: {
        4: [
          { kg: 25, reps: 12, rating: 'potrivit' },
          { kg: 25, reps: 12, rating: 'potrivit' },
        ],
      },
      sessionStart: Date.now() - 1000,
    });
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/post-rpe'
    );
  });

  // Founder UX 2026-06-06 — no trailing rest timer when the just-finished set is
  // the LAST real work in the session. After restoreExercise jumps the cursor
  // BACK to an earlier slot whose later slots are ALL already completed, finishing
  // it must go straight to post-rpe (NOT an inter-exercise rest + transition to an
  // already-done exercise). isLastExercise now means "no slot after this still
  // needs sets", not "highest raw index".
  it('no rest after the LAST remaining set even when later slots are already done (post-restore)', async () => {
    const full = (n: number) =>
      Array.from({ length: n }, () => ({ kg: 20, reps: 10, rating: 'potrivit' as const }));
    // Cursor on exercise 0 (Bench Press, 4 sets) with 3 logged; exercises 1-4
    // already FULLY completed (as if done earlier, then we restored slot 0).
    useWorkoutStore.setState({
      exIdx: 0,
      phase: 'logging',
      history: {
        0: full(3),
        1: full(4),
        2: full(3),
        3: full(3),
        4: full(3),
      },
      sessionStart: Date.now() - 1000,
    });
    await renderWorkoutAndWait();
    logSet('Potrivit'); // set 4/4 of exercise 0 → the final remaining work
    expect(useWorkoutStore.getState().phase).not.toBe('rest');
    expect(screen.queryByTestId('rest-overlay')).not.toBeInTheDocument();
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/post-rpe'
    );
  });

  // Guard: a normal last set of a NON-final exercise STILL rests (we only suppress
  // the very last set of the session, never an inter-exercise rest).
  it('still rests after the last set of a non-final exercise (no over-suppression)', async () => {
    const full = (n: number) =>
      Array.from({ length: n }, () => ({ kg: 20, reps: 10, rating: 'potrivit' as const }));
    useWorkoutStore.setState({
      exIdx: 0,
      phase: 'logging',
      history: { 0: full(3) }, // exercises 1-4 NOT done → real next work exists
      sessionStart: Date.now() - 1000,
    });
    await renderWorkoutAndWait();
    logSet('Potrivit'); // set 4/4 of exercise 0, but more exercises remain
    expect(useWorkoutStore.getState().phase).toBe('rest');
    expect(screen.getByTestId('rest-overlay')).toBeInTheDocument();
  });
});

// Bug 2 — "Up next" hint on the LAST set of a (non-final) exercise so the user
// can walk to the next machine before finishing. Gated isLastSetOfExercise &&
// !isLastExercise && nextExercise.
describe('Workout — up-next hint on last set (Bug 2)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('NU shows the hint on an intermediate set (set 1/4)', async () => {
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('workout-up-next')).not.toBeInTheDocument();
  });

  it('shows "Urmeaza: {next}" on the last set of a non-final exercise', async () => {
    // Seed exIdx 0 (Bench Press, 4 sets) with 3 sets logged → on set 4/4 = last
    // set of the exercise; next exercise = Overhead Press.
    useWorkoutStore.setState({
      exIdx: 0,
      phase: 'logging',
      history: {
        0: [
          { kg: 22.5, reps: 10, rating: 'potrivit' },
          { kg: 22.5, reps: 10, rating: 'potrivit' },
          { kg: 22.5, reps: 10, rating: 'potrivit' },
        ],
      },
      sessionStart: Date.now() - 1000,
    });
    await renderWorkoutAndWait();
    const hint = screen.getByTestId('workout-up-next');
    expect(hint).toBeInTheDocument();
    // EN default → "Up next: Overhead Press" (RO → "Urmeaza: ...").
    expect(hint.textContent ?? '').toMatch(/Overhead Press/);
  });

  it('NU shows the hint on the last set of the LAST exercise', async () => {
    // exIdx 4 (Tricep Pushdown, last exercise, 3 sets) with 2 logged → set 3/3
    // is the last set of the LAST exercise → no next, no hint.
    useWorkoutStore.setState({
      exIdx: 4,
      phase: 'logging',
      history: {
        4: [
          { kg: 25, reps: 12, rating: 'potrivit' },
          { kg: 25, reps: 12, rating: 'potrivit' },
        ],
      },
      sessionStart: Date.now() - 1000,
    });
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('workout-up-next')).not.toBeInTheDocument();
  });
});

describe('Workout — exit confirm 3-option sheet', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('exit X opens sheet', async () => {
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('exit-sheet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('workout-exit-trigger'));
    expect(screen.getByTestId('exit-sheet')).toBeInTheDocument();
  });

  it('sheet shows 3 options Continui / Salveaza / Renunt', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-exit-trigger'));
    expect(screen.getByTestId('exit-continue')).toBeInTheDocument();
    expect(screen.getByTestId('exit-pause')).toBeInTheDocument();
    expect(screen.getByTestId('exit-discard')).toBeInTheDocument();
  });

  it('Continui closes sheet, no navigation', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-exit-trigger'));
    fireEvent.click(screen.getByTestId('exit-continue'));
    expect(screen.queryByTestId('exit-sheet')).not.toBeInTheDocument();
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument();
  });

  it('Salveaza pause stores pausedSnapshot + navigates antrenor', async () => {
    await renderWorkoutAndWait();
    // Log one set so we have content în history pre-pause.
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    fireEvent.click(screen.getByTestId('workout-exit-trigger'));
    fireEvent.click(screen.getByTestId('exit-pause'));
    expect(useWorkoutStore.getState().pausedSnapshot).not.toBeNull();
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor'
    );
  });

  it('Renunt discards state + navigates antrenor', async () => {
    await renderWorkoutAndWait();
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    fireEvent.click(screen.getByTestId('workout-exit-trigger'));
    fireEvent.click(screen.getByTestId('exit-discard'));
    expect(useWorkoutStore.getState().history).toEqual({});
    expect(useWorkoutStore.getState().sessionStart).toBeNull();
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor'
    );
  });
});

describe('Workout — session elapsed timer (fake timers)', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('elapsed text increments per second', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout-elapsed')).toHaveTextContent('0:00');
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId('workout-elapsed')).toHaveTextContent('0:05');
  });

  it('elapsed crosses minute boundary correctly (1:01 at 61s)', async () => {
    await renderWorkoutAndWait();
    act(() => {
      vi.advanceTimersByTime(61000);
    });
    expect(screen.getByTestId('workout-elapsed')).toHaveTextContent('1:01');
  });
});

describe('Workout — empty state (task_17 §B WV2_FALLBACK retired)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('renders empty state cand getTodayWorkout returns null — EN default', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(null);
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout')).toHaveAttribute('data-phase', 'empty');
    // Wave C2 i18n: EN default → "Today is a rest day".
    expect(
      screen.getByRole('heading', { name: /Today is a rest day/i, level: 1 })
    ).toBeInTheDocument();
    expect(screen.getByTestId('workout-empty-back')).toBeInTheDocument();
  });

  it('empty back button navigates antrenor', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(null);
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-empty-back'));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/antrenor');
  });

  it('NU renders log zone / header / rating cand empty state', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(null);
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('log-zone')).not.toBeInTheDocument();
    expect(screen.queryByTestId('workout-title')).not.toBeInTheDocument();
    expect(screen.queryByTestId('workout-exit-trigger')).not.toBeInTheDocument();
  });
});

describe('Workout — in-workout substitution row (F-workout-03)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('renders three action buttons in logging phase (Busy + Missing + Don\'t want) — EN default', async () => {
    // Daniel smoke 2026-05-28 #17 — third button "Aparat lipsa" added. Labels
    // compressed for the 3-column row (full names live in aria-label / sheet
    // titles). Mockup parity preserved at the testid level. Wave C2 i18n: EN
    // default → Busy / Missing / Don't want (was RO Ocupat / Lipsa / Nu vreau).
    // Founder relabel 2026-06-06 — "Skip" misled (the control opens a swap
    // pick-list / finishes the exercise, it does NOT cleanly skip to the next);
    // "Don't want" matches the RO "Nu vreau" + the pick-list drop framing.
    await renderWorkoutAndWait();
    expect(screen.getByTestId('wv2-ex-actions')).toBeInTheDocument();
    expect(screen.getByTestId('wv2-ex-action-ocupat')).toHaveTextContent('Busy');
    expect(screen.getByTestId('wv2-ex-action-lipsa')).toHaveTextContent('Missing');
    expect(screen.getByTestId('wv2-ex-action-nuvreau')).toHaveTextContent("Don't want");
  });

  it('"Ocupat" navigates la equipment-swap when no engineName (defensive fallback)', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/equipment-swap'
    );
  });

  it('"Nu vreau" navigates la ceva-nu-merge when no engineName (defensive fallback)', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-ex-action-nuvreau'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/ceva-nu-merge'
    );
  });

  it('"Lipsa" opens the anti-misclick confirm step (no navigation, no picker)', async () => {
    // Founder Busy/Missing redesign 2026-06-12 — the old 10-item picker is GONE;
    // "Aparat lipsa" now opens a small CONFIRM (anti-misclick) over the log zone.
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('missing-confirm-sheet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wv2-ex-action-lipsa'));
    expect(screen.getByTestId('missing-confirm-sheet')).toBeInTheDocument();
    // The old picker must NOT appear.
    expect(screen.queryByTestId('aparat-lipsa-sheet')).not.toBeInTheDocument();
    // No navigation — still on the workout.
    expect(screen.getByTestId('workout')).toBeInTheDocument();
  });

  it('cancelling the confirm remembers nothing', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-ex-action-lipsa'));
    fireEvent.click(screen.getByTestId('missing-confirm-cancel'));
    expect(screen.queryByTestId('missing-confirm-sheet')).not.toBeInTheDocument();
    expect(localStorage.getItem('wv2-equipment-missing-exercises')).toBeNull();
  });
});

// Founder Busy/Missing redesign 2026-06-12 — distinct Busy (defer) + Missing
// (confirm→remember→auto-replace) behaviors. These use a fixture with REAL
// engineName values so the engine reads (equipment_type, same-muscle ranking) fire
// instead of the no-engineName navigate fallback.
describe('Workout — Busy/Missing redesign (founder 2026-06-12)', () => {
  // piept session: Cable Fly (cable) busy → Flat DB Press (dumbbell, different
  // equipment) is next, so the defer lands the busy exercise AFTER it. Leg
  // Extension is the MISSING-equipment target (machine quads).
  const REDESIGN_FIXTURE = {
    workoutTitle: 'Test',
    exerciseCount: 3,
    estimatedDuration: 50,
    intensityMod: 'normal' as const,
    volumeKg: 1000,
    exercises: [
      { id: 'cable-fly', name: 'Cable Fly', engineName: 'Cable Fly', sets: 3, targetReps: 12, targetKg: 15, restSec: 75 },
      { id: 'flat-db', name: 'Flat DB Press', engineName: 'Flat DB Press', sets: 3, targetReps: 10, targetKg: 22.5, restSec: 90 },
      { id: 'incline-bb', name: 'Incline Barbell Bench', engineName: 'Incline Barbell Bench', sets: 3, targetReps: 8, targetKg: 40, restSec: 120 },
    ],
  };

  beforeEach(() => {
    resetStore();
    vi.mocked(getTodayWorkout).mockResolvedValue(REDESIGN_FIXTURE);
  });
  // Restore the file-default fixture impl so this block's persistent override does
  // not leak into the later describe blocks (which expect PHASE_5_FIXTURE).
  afterEach(() => {
    vi.mocked(getTodayWorkout).mockImplementation(async () => PHASE_5_FIXTURE);
  });

  it('Busy DEFERS in-session: the busy exercise moves later, the next one becomes current (no sheet)', async () => {
    await renderWorkoutAndWait();
    // Current exercise = Cable Fly (the busy one).
    expect(screen.getByTestId('wv2-exname')).toHaveTextContent('Cable Fly');
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    // No sheet opened (defer, not swap).
    expect(screen.queryByTestId('swap-pick-sheet')).not.toBeInTheDocument();
    expect(screen.queryByTestId('missing-confirm-sheet')).not.toBeInTheDocument();
    // The next pending exercise is now current immediately.
    await waitFor(() => {
      expect(screen.getByTestId('wv2-exname')).toHaveTextContent('Flat DB Press');
    });
    // Cable Fly is NOT dropped (it returns later) — no skipped strip entry.
    expect(screen.queryByTestId('skipped-strip')).not.toBeInTheDocument();
  });

  it('Busy on the LAST pending exercise falls back to the swap pick-list', async () => {
    // One-exercise session → nothing pending behind → defer is meaningless → sheet.
    vi.mocked(getTodayWorkout).mockResolvedValue({
      ...REDESIGN_FIXTURE,
      exerciseCount: 1,
      exercises: [REDESIGN_FIXTURE.exercises[0]!],
    });
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-ex-action-ocupat'));
    expect(await screen.findByTestId('swap-pick-sheet')).toBeInTheDocument();
  });

  it('Missing confirm → remembers the exercise + auto-replaces it now (no list)', async () => {
    // Move to the LAST slot (Leg-Extension-style machine quad swap is simplest on a
    // machine-typed exercise; here Incline Barbell Bench is the slot we mark missing).
    vi.mocked(getTodayWorkout).mockResolvedValue({
      ...REDESIGN_FIXTURE,
      exerciseCount: 1,
      exercises: [
        { id: 'leg-ext', name: 'Leg Extension', engineName: 'Leg Extension', sets: 3, targetReps: 12, targetKg: 40, restSec: 75 },
      ],
    });
    await renderWorkoutAndWait();
    expect(screen.getByTestId('wv2-exname')).toHaveTextContent('Leg Extension');
    fireEvent.click(screen.getByTestId('wv2-ex-action-lipsa'));
    fireEvent.click(screen.getByTestId('missing-confirm-yes'));
    // Confirm closed.
    expect(screen.queryByTestId('missing-confirm-sheet')).not.toBeInTheDocument();
    // Persisted: Leg Extension remembered as equipment-missing.
    const raw = localStorage.getItem('wv2-equipment-missing-exercises');
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!)).toContain('Leg Extension');
    // Auto-replaced: a different same-muscle (quads) exercise is now current.
    await waitFor(() => {
      expect(screen.getByTestId('wv2-exname')).not.toHaveTextContent('Leg Extension');
    });
    expect(screen.getByTestId('wv2-exname').textContent ?? '').not.toBe('');
  });
});

// P0 (Daniel 2026-06-04) — "Nu vreau" must mean "skip the remaining set(s) /
// finish this exercise" once at least one set is already logged for the current
// slot, NOT "refuse it, give me a brand-new alternative restarted at set 1".
// The refusal SWAP is only honest when the exercise was never started (0 logged
// sets). The bug was: after 3/4 sets, tapping "Nu vreau" injected a fresh
// same-muscle alternative with 4 empty sets and polluted history. Fake timers so
// the log → rest → skip-rest → back-to-logging flow runs deterministically.
describe('Workout — "Nu vreau" finishes exercise when sets already logged (P0)', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const advancePastFastSets = (): void => {
    act(() => {
      vi.advanceTimersByTime(31000);
    });
  };

  // Log N sets of the current exercise, skipping the rest after each → back in
  // logging with history[exIdx].length === N. Mirrors the rest-timer helpers.
  const logSetsThenBackToLogging = (n: number): void => {
    for (let i = 0; i < n; i++) {
      logSet('Usor');
      fireEvent.click(screen.getByTestId('rest-skip'));
      advancePastFastSets();
    }
  };

  // Daniel 2026-06-04: finishing early is right only when you've done a MEANINGFUL
  // chunk (>= half the prescribed sets). Bench Press has 4 sets → 2 = mostly done.
  it('(a) mostly-done (>=half sets) + "Nu vreau" → finishes exercise (advances), NO swap/navigate, sets preserved', async () => {
    await renderWorkoutAndWait();
    logSetsThenBackToLogging(2); // 2 of 4 = mostly done
    expect(useWorkoutStore.getState().history[0]?.length).toBe(2);
    expect(useWorkoutStore.getState().exIdx).toBe(0);

    fireEvent.click(screen.getByTestId('wv2-ex-action-nuvreau'));

    // Finished THIS exercise → advanced to the next (exIdx 0 → 1), NOT a refusal
    // swap (which would have navigated to ceva-nu-merge given no engineName).
    expect(useWorkoutStore.getState().exIdx).toBe(1);
    expect(screen.getByTestId('workout')).toBeInTheDocument();
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument();
    // The real logged sets are preserved; no restarted/empty alternative injected.
    expect(useWorkoutStore.getState().history[0]?.length).toBe(2);
    expect(useWorkoutStore.getState().history[1]?.length ?? 0).toBe(0);
  });

  it('(b) 0 sets logged + "Nu vreau" → still takes the refusal swap path (legit alternative)', async () => {
    // Fresh exercise, never started → "Nu vreau" means "I don't want to DO this
    // movement, give me a substitute". With the fixture carrying no engineName
    // the swap path falls back to its navigate (ceva-nu-merge) — proving the
    // SWAP path fired (not the early-finish branch, which never navigates away).
    await renderWorkoutAndWait();
    expect(useWorkoutStore.getState().history[0]?.length ?? 0).toBe(0);
    fireEvent.click(screen.getByTestId('wv2-ex-action-nuvreau'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/ceva-nu-merge'
    );
    // No early-finish: exIdx untouched.
    expect(useWorkoutStore.getState().exIdx).toBe(0);
  });

  it('(b2) LOW completion (1 of 4 sets) + "Nu vreau" → swap, NOT abandon (Daniel: don\'t leave undertrained)', async () => {
    // Barely started (1/4 < half) → finishing now would leave the user
    // undertrained, so we fall to the legitimate same-muscle swap (still get the
    // volume). The no-engineName fixture proves the SWAP path fired (navigate),
    // not the early-finish branch (which never navigates away).
    await renderWorkoutAndWait();
    logSetsThenBackToLogging(1); // 1 of 4 = barely started
    expect(useWorkoutStore.getState().history[0]?.length).toBe(1);

    fireEvent.click(screen.getByTestId('wv2-ex-action-nuvreau'));

    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/ceva-nu-merge'
    );
    // Did NOT silently finish/advance the exercise.
    expect(useWorkoutStore.getState().exIdx).toBe(0);
  });

  it('(c) last exercise + mostly-done + "Nu vreau" → goes to post-rpe (no swap)', async () => {
    await renderWorkoutAndWait();
    // Jump to the last exercise (index 4 of the 5-fixture, 3 sets) started + mostly
    // done: set exIdx via the store, then log 2 of 3 sets (>= half).
    act(() => {
      useWorkoutStore.setState({ exIdx: 4, phase: 'logging' });
    });
    logSetsThenBackToLogging(2);
    expect(useWorkoutStore.getState().history[4]?.length).toBe(2);

    fireEvent.click(screen.getByTestId('wv2-ex-action-nuvreau'));

    // Last exercise finishing early → straight to post-rpe (session done).
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/post-rpe'
    );
  });

  it('(d) history after early-finish holds only the real performed sets — no junk/restart entry', async () => {
    await renderWorkoutAndWait();
    logSetsThenBackToLogging(2); // history[0] = 2 real sets (kg 22.5, reps 10)
    fireEvent.click(screen.getByTestId('wv2-ex-action-nuvreau'));

    const state = useWorkoutStore.getState();
    // Exactly one history slot (the started exercise), with exactly its 2 real
    // sets — no empty/duplicate entry from an un-started alternative.
    expect(Object.keys(state.history)).toEqual(['0']);
    expect(state.history[0]?.length).toBe(2);
    expect(state.history[0]?.[0]?.reps).toBe(10);
  });
});

describe('Workout — why-exercise help button (F-workout-05)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('renders help-circle trigger next to exercise name — EN default', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('wv2-exname')).toHaveTextContent('Bench Press');
    // Wave C2 i18n: EN default → "Why this exercise?" (was RO "De ce acest exercitiu?").
    expect(screen.getByTestId('wv2-why-trigger')).toHaveAttribute(
      'aria-label',
      'Why this exercise?'
    );
  });

  it('why modal closed by default', async () => {
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('why-modal')).not.toBeInTheDocument();
  });

  it('tap help-circle opens modal cu whyEngine summary', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    expect(getWhyExerciseSummary).toHaveBeenCalledWith({
      name: 'Bench Press',
      recommendationKg: 22.5,
      lastWeightKg: null,
    });
    expect(screen.getByTestId('why-modal')).toBeInTheDocument();
    expect(screen.getByTestId('why-modal-text')).toHaveTextContent(
      'zona de consolidare'
    );
    // Wave C2 i18n: EN default → "Why Bench Press?" (was RO "De ce Bench Press?").
    expect(screen.getByTestId('why-modal')).toHaveTextContent('Why Bench Press?');
  });

  it('"Am inteles" closes modal', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    expect(screen.getByTestId('why-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('why-modal-dismiss'));
    expect(screen.queryByTestId('why-modal')).not.toBeInTheDocument();
  });

  // On a deload the kg on screen is the scaled one (22.5 → 20), so the reason is the
  // deload, not a guess from the plan's own status.
  it('why-modal pe deload spune ca greutatea e mai mica intentionat', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({ ...PHASE_5_FIXTURE, intensityMod: 'minus' });
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    expect(screen.getByTestId('why-modal')).toHaveTextContent(/saptamana mai usoara|lighter week/i);
  });

  // U-04 (MED) — focus management paritate ExitConfirmSheet (WCAG 2.1.1/2.4.3).
  it('why modal are aria-modal true', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    expect(screen.getByTestId('why-modal')).toHaveAttribute('aria-modal', 'true');
  });

  it('why modal auto-focuses "Am inteles" la open', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    expect(screen.getByTestId('why-modal-dismiss')).toHaveFocus();
  });

  it('Escape inchide why modal', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    expect(screen.getByTestId('why-modal')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('why-modal')).not.toBeInTheDocument();
  });

  it('engine null → why.unavailable fallback copy — EN default', async () => {
    vi.mocked(getWhyExerciseSummary).mockReturnValueOnce(null);
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    // Wave C2 i18n: EN default → "The explanation is temporarily unavailable".
    expect(screen.getByTestId('why-modal-text')).toHaveTextContent(
      /The explanation is temporarily unavailable/
    );
  });

  it('no diacritics in why modal', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('wv2-why-trigger'));
    const modal = screen.getByTestId('why-modal');
    expect(/[ăâîșțĂÂÎȘȚ]/.test(modal.textContent ?? '')).toBe(false);
  });
});

// P-05 (MED) — ⋯ menu actions wired din Workout (SessionTimer construit dar
// necablat anterior). pain/skip/finish-early/cancel au target real.
describe('Workout — session menu actions wired (P-05)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('menu "Ma doare ceva" navigheaza la pain-button', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-menu-trigger'));
    fireEvent.click(screen.getByTestId('workout-menu-pain'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/pain-button'
    );
  });

  it('menu "Sari exercitiul" advanseaza la urmatorul (exIdx 0 → 1)', async () => {
    await renderWorkoutAndWait();
    expect(useWorkoutStore.getState().exIdx).toBe(0);
    fireEvent.click(screen.getByTestId('workout-menu-trigger'));
    fireEvent.click(screen.getByTestId('workout-menu-skip'));
    expect(useWorkoutStore.getState().exIdx).toBe(1);
  });

  it('menu "Termina mai devreme" navigheaza la finish-early-confirm', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-menu-trigger'));
    fireEvent.click(screen.getByTestId('workout-menu-finish-early'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor/finish-early-confirm'
    );
  });

  it('menu "Anuleaza sesiunea" discard + navigheaza Antrenor', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-menu-trigger'));
    fireEvent.click(screen.getByTestId('workout-menu-cancel'));
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor'
    );
    expect(useWorkoutStore.getState().sessionStart).toBeNull();
  });
});

// P-11 (LOW) — global progress bar wired din Workout. Fixture = 5 exercitii,
// seturi 4+4+3+3+3 = 17 total. La start 0 seturi logate, exercitiu 1/5.
describe('Workout — global progress bar wired (P-11)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('progress bar randat (setsTotal>0)', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout-progress-bar')).toBeInTheDocument();
  });

  it('seturi cumulate 1/17 la start (ordinal: pe set 1)', async () => {
    // Daniel smoke 2026-05-28: counter is the 1-indexed CURRENT-set ordinal
    // (mockup wv2 setIdx semantic), not a "logged" tally — so first frame
    // already reads "1/17" ("you are on set 1 of 17"), not "0/17".
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout-progress-sets')).toHaveTextContent('1/17 sets');
  });

  it('exercitiu curent 1/5 la start', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('workout-progress-ex')).toHaveTextContent('1/5 exercises');
  });

  it('setsDone stays 1/17 in rest after rating set 1 (set just done)', async () => {
    // Ordinal semantic: rating set 1 enters rest -> ordinal=1 (set 1 done).
    // The bump to 2 happens on skip-pause / auto-advance (start of set 2).
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(screen.getByTestId('workout-progress-sets')).toHaveTextContent('1/17 sets');
  });

  it('setsDone bumps 1 -> 2 after sari pauza (skip-rest moves to set 2)', async () => {
    // Daniel smoke 2026-05-28 verbatim "logheaza setul + sar pauza, counter sta
    // la 1/17 in loc sa avanseze" — sari pauza is the transition that advances
    // the ordinal because the user has visibly moved to the next set.
    await renderWorkoutAndWait();
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('workout-progress-sets')).toHaveTextContent('2/17 sets');
  });
});

describe('Workout — Romanian no-diacritics rule (D-LEGACY-064)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('no diacritics in UI rendered text (logging phase)', async () => {
    const { container } = await renderWorkoutAndWait();
    const text = container.textContent ?? '';
    expect(/[ăâîșțĂÂÎȘȚ]/.test(text)).toBe(false);
  });

  it('no diacritics in exit sheet', async () => {
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('workout-exit-trigger'));
    const sheet = screen.getByTestId('exit-sheet');
    expect(/[ăâîșțĂÂÎȘȚ]/.test(sheet.textContent ?? '')).toBe(false);
  });

  it('no diacritics in rest overlay', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    const overlay = screen.getByTestId('rest-overlay');
    expect(/[ăâîșțĂÂÎȘȚ]/.test(overlay.textContent ?? '')).toBe(false);
  });

  it('no diacritics in post-log confirmation (Tu ai facut...)', async () => {
    // §F-pass2-setloginput-02 — verify the newly-surfaced post-log copy.
    await renderWorkoutAndWait();
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    const postlog = screen.getByTestId('setlog-postlog');
    expect(/[ăâîșțĂÂÎȘȚ]/.test(postlog.textContent ?? '')).toBe(false);
  });
});

describe('Workout — PR detection pipeline (task_10 §B getPRDelta wire)', async () => {
  beforeEach(() => {
    resetStore();
  });

  // (8) 2026-06-11 — a real PR is one over VALID history. Seed durable Bench Press
  // history (DP.getState lastW != 0) so the markPRHit assertions below exercise the
  // genuine-record path, not the new cold-start CALIBRATION path (which suppresses
  // markPRHit + confetti — covered by the dedicated PR-vs-calibration describe).
  // Per-test (not beforeEach): seeding history also arms the in-session autoreg,
  // which would perturb the getPRDelta call-arg tests (set 2 rec), so only the
  // PR-result tests opt in. Backdated so the prior load reads as real history.
  function seedRealHistory(): void {
    DB.set('logs', [
      { ex: 'Bench Press', w: 20, reps: 10, set: 1, ts: Date.now() - 200_000 },
      { ex: 'Bench Press', w: 20, reps: 10, set: 1, ts: Date.now() - 300_000 },
    ]);
  }

  it('logSet calls getPRDelta cu exercise + set + history', async () => {
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(getPRDelta).toHaveBeenCalledWith(
      'Bench Press',
      { w: 22.5, reps: 10 },
      [] // initial history empty
    );
  });

  it('the live PR check sees every prior session, not just today (was a false PR ~80% of sessions)', async () => {
    seedRealHistory();
    await renderWorkoutAndWait();
    logSet('Potrivit');
    const hist = vi.mocked(getPRDelta).mock.calls.at(-1)![2];
    expect(hist).toEqual(expect.arrayContaining([expect.objectContaining({ ex: 'Bench Press', w: 20, reps: 10 })]));
    expect(hist.filter((h) => h.ex === 'Bench Press').length).toBeGreaterThanOrEqual(2);
  });

  it('NU markPRHit cand getPRDelta returns null (no PR)', async () => {
    vi.mocked(getPRDelta).mockReturnValue(null);
    await renderWorkoutAndWait();
    logSet('Usor');
    expect(useWorkoutStore.getState().prHit).toBe(false);
    expect(useWorkoutStore.getState().prData).toBeNull();
  });

  it('markPRHit cu prData cand getPRDelta returns weight PR', async () => {
    seedRealHistory(); // (8) over valid history → a real PR, not a calibration reper
    vi.mocked(getPRDelta).mockReturnValue({
      type: 'weight',
      kg: 25,
      reps: 10,
      prevBest: { ex: 'Bench Press', w: 22.5, reps: 10 },
      // task_18 enriched fields propagated direct (NU re-derive în handleLogSet)
      deltaKg: 2.5,
      deltaPct: 11.1,
      oneRMEstimate: 33.3,
    });
    await renderWorkoutAndWait();
    // §F-pass2-setloginput-02 — revise kg via pencil edit then rate.
    logSetWithEdit('Greu', { kg: '25' });
    const state = useWorkoutStore.getState();
    expect(state.prHit).toBe(true);
    expect(state.prData).toMatchObject({
      exercise: 'Bench Press',
      deltaKg: 2.5,
      type: 'weight',
      deltaPct: 11.1,
      oneRMEstimate: 33.3,
    });
  });

  it('markPRHit deltaKg propagated din delta payload (NU re-derive)', async () => {
    seedRealHistory(); // (8) over valid history → a real PR
    vi.mocked(getPRDelta).mockReturnValue({
      type: 'weight',
      kg: 22.5,
      reps: 10,
      prevBest: { ex: 'Bench Press', w: 20, reps: 10 },
      // task_18: PR over the seeded 20 kg history. deltaKg from the mock is honoured.
      deltaKg: 22.5,
      deltaPct: 0,
      oneRMEstimate: 30,
    });
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(useWorkoutStore.getState().prData?.deltaKg).toBe(22.5);
    expect(useWorkoutStore.getState().prData?.oneRMEstimate).toBe(30);
  });

  it('volume PR type propagated correctly', async () => {
    seedRealHistory(); // (8) over valid history → a real PR
    vi.mocked(getPRDelta).mockReturnValue({
      type: 'volume',
      kg: 22.5,
      reps: 12,
      prevBest: { ex: 'Bench Press', w: 22.5, reps: 10 },
      deltaKg: 0,
      deltaPct: 0,
      oneRMEstimate: 31.5,
    });
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(useWorkoutStore.getState().prData?.type).toBe('volume');
  });

  it('reps PR type propagated correctly', async () => {
    seedRealHistory(); // (8) over valid history → a real PR
    vi.mocked(getPRDelta).mockReturnValue({
      type: 'reps',
      kg: 22.5,
      reps: 12,
      prevBest: { ex: 'Bench Press', w: 22.5, reps: 10 },
      deltaKg: 0,
      deltaPct: 0,
      oneRMEstimate: 31.5,
    });
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(useWorkoutStore.getState().prData?.type).toBe('reps');
  });

  it('history passed la getPRDelta accumulates set 2+ correctly', async () => {
    // Calendar-rot guard (2026-08-28): the composed set-2 rec is date-dependent
    // (mesocycle phase off the REAL clock nudged reps 10 → 11 on some dates).
    // Pin the clock — this test asserts history ACCUMULATION, not composition.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15));
    try {
      await renderWorkoutAndWait();
      logSet('Usor');
      fireEvent.click(screen.getByTestId('rest-skip'));
      vi.mocked(getPRDelta).mockClear();
      logSet('Potrivit');
      // Phase 4 task_14 LOCK 9: rapid set click triggers aaFriction fast_sets
      // (consecutive < 30s real time). Dismiss via "Continui oricum" override
      // → performLogSet proceeds → getPRDelta invocat cu accumulated history.
      const continueBtn = screen.queryByTestId('aa-friction-continue');
      if (continueBtn) fireEvent.click(continueBtn);
      expect(getPRDelta).toHaveBeenCalledWith(
        'Bench Press',
        { w: 22.5, reps: 10 },
        // 1st set in history; a cold-start set keeps its calibration flag (Codex fix-review 12-16 ww #4)
        [{ ex: 'Bench Press', w: 22.5, reps: 10, calibration: true }]
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

// ── (6) 2026-06-11 — wasManualOverride is DETERMINISTIC ──────────────────────
// The `log` telemetry's wasManualOverride used `inputDirty` ("the field was
// touched this set"). The input carries the PRIOR set's value as a prefill, so a
// sticky 24 over a 22.5 rec read override:false (untouched), while re-confirming
// the exact rec read override:true (touched). It now decides on the discrepancy:
// >= half the equipment step around the rec, or reps differ.
describe('Workout — (6) deterministic wasManualOverride in the log event', async () => {
  beforeEach(() => {
    resetStore();
  });

  const lastLogEvent = (): Record<string, unknown> | undefined => {
    const spy = vi.mocked(debugLog.event);
    const calls = spy.mock.calls.filter((c) => c[0] === 'log');
    return calls.length ? (calls[calls.length - 1]![1] as Record<string, unknown>) : undefined;
  };

  it('confirming the exact rec (touched but unchanged) is NOT an override', async () => {
    const spy = vi.spyOn(debugLog, 'event');
    await renderWorkoutAndWait();
    // Touch the field but keep the prescribed 22.5 kg / 10 reps (the prefill value).
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value: '22.5' } });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));
    const ev = lastLogEvent();
    expect(ev?.enteredKg).toBe(22.5);
    expect(ev?.wasManualOverride).toBe(false); // touched, but identical to the rec
    spy.mockRestore();
  });

  it('a load >= half a step off the rec IS an override (RevPecDeck 24 vs 22.5)', async () => {
    // Reverse Pec Deck → light_iso_cable ladder (step 2.5 → half = 1.25). The gym
    // log's exact case: prescribed 22.5, entered 24, |24-22.5|=1.5 >= 1.25.
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({
      ...PHASE_5_FIXTURE,
      exercises: [
        { id: 'rpd', name: 'Reverse Pec Deck', engineName: 'Reverse Pec Deck', sets: 3, targetReps: 12, targetKg: 22.5, restSec: 60 },
      ],
    });
    const spy = vi.spyOn(debugLog, 'event');
    await renderWorkoutAndWait();
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('22.5 kg');
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value: '24' } });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));
    const ev = lastLogEvent();
    expect(ev?.enteredKg).toBe(24);
    expect(ev?.wasManualOverride).toBe(true);
    spy.mockRestore();
  });

  it('matching the rec load but changing the reps IS an override', async () => {
    const spy = vi.spyOn(debugLog, 'event');
    await renderWorkoutAndWait();
    // Keep 22.5 kg (== rec) but log 8 reps (rec 10) → reps differ → override.
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByTestId('setlog-postlog-edit'));
    fireEvent.change(screen.getByTestId('reps-input'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));
    const ev = lastLogEvent();
    expect(ev?.enteredReps).toBe(8);
    expect(ev?.wasManualOverride).toBe(true);
    spy.mockRestore();
  });
});

// ── (8) 2026-06-11 — PR vs CALIBRATION ───────────────────────────────────────
// A "PR" detected over a bad cold-start seed (no real history) or via a massive
// manual jump is NOT a record — it is the user calibrating Andura. It must show a
// calm "level calibrated" reper (no confetti) and must NOT write the durable PR
// record (markPRHit) — a fake PR-wall anchor would poison future progression. A
// real PR over valid history is unchanged (confetti + markPRHit).
describe('Workout — (8) PR vs calibration', async () => {
  beforeEach(() => {
    resetStore();
  });

  function seedRealHistory(): void {
    DB.set('logs', [
      { ex: 'Bench Press', w: 20, reps: 10, set: 1, ts: Date.now() - 200_000 },
      { ex: 'Bench Press', w: 20, reps: 10, set: 1, ts: Date.now() - 300_000 },
    ]);
  }

  const weightPr = (kg: number, prevKg: number) => ({
    type: 'weight' as const,
    kg,
    reps: 10,
    prevBest: { ex: 'Bench Press', w: prevKg, reps: 10 },
    deltaKg: kg - prevKg,
    deltaPct: 0,
    oneRMEstimate: kg,
  });

  it('a PR on a COLD-START exercise shows the calibration reper, NOT a PR record', async () => {
    // No seeded history → DP.getState lastW === 0 → cold-start. Even if the PR
    // engine reports a "record", it is a calibration, not a confetti PR.
    vi.mocked(getPRDelta).mockReturnValue(weightPr(25, 22.5));
    const spy = vi.spyOn(debugLog, 'event');
    await renderWorkoutAndWait();
    logSetWithEdit('Potrivit', { kg: '25' });
    // No durable PR record (no PR-wall anchor from a cold-start calibration).
    expect(useWorkoutStore.getState().prHit).toBe(false);
    // The flash is the calm calibration variant (no confetti — see PrFlash, which
    // only mounts ConfettiBurst for the 'pr' variant).
    const flash = await screen.findByTestId('pr-flash');
    expect(flash).toHaveAttribute('data-variant', 'calibration');
    expect(flash.querySelector('.andura-confetti-particle')).toBeNull();
    spy.mockRestore();
  });

  it('a MASSIVE manual jump (>= 1.5x rec) over history is still a calibration', async () => {
    seedRealHistory(); // history exists, but the manual jump is enormous
    vi.mocked(getPRDelta).mockReturnValue(weightPr(40, 22.5)); // 40 >= 22.5*1.5
    await renderWorkoutAndWait();
    logSetWithEdit('Potrivit', { kg: '40' });
    // 40 vs rec 22.5 = +78% > 40% → the over-recommendation friction modal fires;
    // the user insists (force-continue) so the set commits + the PR path runs.
    fireEvent.click(screen.getByTestId('aa-friction-continue'));
    expect(useWorkoutStore.getState().prHit).toBe(false);
    expect(await screen.findByTestId('pr-flash')).toHaveAttribute('data-variant', 'calibration');
  });

  it('a real PR over VALID history (modest delta) stays a confetti PR record', async () => {
    seedRealHistory();
    vi.mocked(getPRDelta).mockReturnValue(weightPr(25, 22.5)); // 25 < 22.5*1.5, has history
    await renderWorkoutAndWait();
    logSetWithEdit('Potrivit', { kg: '25' });
    // The durable PR record fires + the celebratory PR flash (confetti).
    expect(useWorkoutStore.getState().prHit).toBe(true);
    const flash = await screen.findByTestId('pr-flash');
    expect(flash).toHaveAttribute('data-variant', 'pr');
  });
  it('a reps record (no kg gain) still plays the PR flash, like the badge', async () => {
    // Daniel 2026-12-21: 10 kg x 30 after a best of 12 x 19 was badged, never flashed.
    seedRealHistory();
    vi.mocked(getPRDelta).mockReturnValue({
      type: 'reps' as const, kg: 20, reps: 30, prevBest: { ex: 'Bench Press', w: 22, reps: 19 },
      deltaKg: -2, deltaPct: 0, oneRMEstimate: 40,
    });
    await renderWorkoutAndWait();
    logSetWithEdit('Potrivit', { kg: '20' });
    const flash = await screen.findByTestId('pr-flash');
    expect(flash).toHaveAttribute('data-variant', 'pr');
    expect(screen.getByTestId('pr-flash-detail').textContent).not.toContain('-2');
  });
});

describe('Workout — inactivity watch (task_15 §A)', async () => {
  beforeEach(() => {
    resetStore();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('NU prompt initial (mount fresh activity)', async () => {
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('inactivity-prompt')).not.toBeInTheDocument();
  });

  it('prompt apare cand idle > 7 min', async () => {
    await renderWorkoutAndWait();
    act(() => {
      vi.advanceTimersByTime(8 * 60 * 1000); // 8 min > 7 threshold
    });
    expect(screen.getByTestId('inactivity-prompt')).toBeInTheDocument();
    expect(screen.getByTestId('inactivity-prompt-title')).toHaveTextContent('Still there?');
  });

  it('Continui click bumps activity + hides prompt', async () => {
    await renderWorkoutAndWait();
    act(() => {
      vi.advanceTimersByTime(8 * 60 * 1000);
    });
    expect(screen.getByTestId('inactivity-prompt')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('inactivity-continue'));
    expect(screen.queryByTestId('inactivity-prompt')).not.toBeInTheDocument();
  });

  it('Salveaza si iesi click pauses session + navigates antrenor', async () => {
    await renderWorkoutAndWait();
    act(() => {
      vi.advanceTimersByTime(8 * 60 * 1000);
    });
    fireEvent.click(screen.getByTestId('inactivity-save-exit'));
    expect(useWorkoutStore.getState().pausedSnapshot).not.toBeNull();
    expect(screen.getByTestId('probe')).toHaveAttribute(
      'data-pathname',
      '/app/antrenor'
    );
  });

  it('log interaction resets activity (prompt dismissed)', async () => {
    // §F-pass2-setloginput-02 — Logheaza tap is the first log interaction +
    // bumps activity (onLog → bumpActivity), dismissing the inactivity prompt.
    await renderWorkoutAndWait();
    act(() => {
      vi.advanceTimersByTime(8 * 60 * 1000);
    });
    expect(screen.getByTestId('inactivity-prompt')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    expect(screen.queryByTestId('inactivity-prompt')).not.toBeInTheDocument();
  });

  it('body copy localized under EN default (no diacritics)', async () => {
    await renderWorkoutAndWait();
    act(() => {
      vi.advanceTimersByTime(8 * 60 * 1000);
    });
    const body = screen.getByTestId('inactivity-prompt-body');
    expect(body.textContent).toMatch(/haven't seen activity/i);
    expect(/[ăâîșțĂÂÎȘȚ]/.test(body.textContent ?? '')).toBe(false);
  });
});

describe('Workout — aaFriction LOCK 9 wire (task_14 §C)', async () => {
  beforeEach(() => {
    resetStore();
  });

  it('NU trigger modal cand first set (history empty)', async () => {
    await renderWorkoutAndWait();
    logSet('Potrivit');
    expect(screen.queryByTestId('aa-friction-modal')).not.toBeInTheDocument();
    // logSet did proceed → phase=rest (not last set of 4)
    expect(useWorkoutStore.getState().phase).toBe('rest');
  });

  it('triggers modal pe fast_sets pattern (2nd set rapid)', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    // 2nd set fires immediately = < 30s gap = fast_sets trigger
    logSet('Potrivit');
    expect(screen.getByTestId('aa-friction-modal')).toBeInTheDocument();
    expect(screen.getByTestId('aa-friction-reason')).toHaveAttribute(
      'data-reason',
      'fast_sets'
    );
  });

  it('suspend state machine — phase NU advance la rest cand modal open', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(useWorkoutStore.getState().phase).toBe('logging');
    logSet('Potrivit');
    // Modal open — phase still logging, NU advanced la rest yet.
    expect(useWorkoutStore.getState().phase).toBe('logging');
    expect(useWorkoutStore.getState().history[0]?.length ?? 0).toBe(1); // only 1st set logged
  });

  it('Continui oricum → performLogSet proceeds + state machine advance', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('aa-friction-continue'));
    expect(screen.queryByTestId('aa-friction-modal')).not.toBeInTheDocument();
    expect(useWorkoutStore.getState().history[0]?.length).toBe(2);
    expect(useWorkoutStore.getState().phase).toBe('rest');
  });

  it('Pauza +30s → performLogSet + extinde restCountdown la restSec+30', async () => {
    await renderWorkoutAndWait();
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('aa-friction-pause'));
    expect(useWorkoutStore.getState().history[0]?.length).toBe(2);
    expect(useWorkoutStore.getState().phase).toBe('rest');
    // Ai mers mai greu ca de obicei → pauza normala A EXERCITIULUI + 30s extra
    // (NU 30s flat). Bench Press restSec=90 → 90+30 = 120s = 2:00.
    expect(screen.getByTestId('rest-countdown')).toHaveTextContent('2:00');
  });

  it('final set of the final exercise → NO aa modal (founder 2026-08-28)', async () => {
    // "imi da ala de pauza 30 sec extra chiar daca dupa pauza e end of training"
    // — pacing advice is pointless when nothing follows. Walk the real flow:
    // sets 2-3 fire fast_sets (< 30s gaps, same trigger as the tests above) and
    // are pushed through via Continui oricum; set 4 of 4 on the ONLY (thus
    // final) exercise hits the same trigger — the gate must swallow it.
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({
      ...PHASE_5_FIXTURE,
      exerciseCount: 1,
      exercises: [PHASE_5_FIXTURE.exercises[0]!],
    });
    await renderWorkoutAndWait();
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    logSet('Potrivit'); // set 2 → fast_sets modal
    fireEvent.click(screen.getByTestId('aa-friction-continue'));
    fireEvent.click(screen.getByTestId('rest-skip'));
    logSet('Potrivit'); // set 3 → fast_sets modal
    fireEvent.click(screen.getByTestId('aa-friction-continue'));
    fireEvent.click(screen.getByTestId('rest-skip'));
    logSet('Potrivit'); // set 4 = the session's FINAL set → gated, no modal
    expect(screen.queryByTestId('aa-friction-modal')).not.toBeInTheDocument();
    expect(useWorkoutStore.getState().history[0]?.length).toBe(4); // logged through
  });

  it('triggers modal pe kg_jump pattern (> 20% increase)', async () => {
    await renderWorkoutAndWait();
    // Set 1: 22.5 kg default
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    // Wait > 30s simulated via store manipulation — set sample timestamp far past
    useWorkoutStore.setState({
      history: {
        0: [{ kg: 22.5, reps: 10, rating: 'usor', timestamp: Date.now() - 60_000 }],
      },
    });
    // Set 2: bump kg la 30 = +33% kg via pencil edit then rate.
    logSetWithEdit('Potrivit', { kg: '30' });
    expect(screen.getByTestId('aa-friction-modal')).toBeInTheDocument();
    expect(screen.getByTestId('aa-friction-reason')).toHaveAttribute(
      'data-reason',
      'kg_jump'
    );
  });

  // 06.AA.010 INTEGRATION — the live-drive guard Daniel reported missing. The
  // pure detector unit test (aaFrictionDetect.test.ts) was green, but the live
  // path (type a load far above the rec on the FIRST set, no history, pick a
  // rating) had never been driven end-to-end through the rendered screen. This
  // walks the EXACT real-user path: tinta kg input -> type 200 -> Confirma setul
  // -> rating tap -> assert the modal OPENS with over_recommendation AND the set
  // is NOT yet committed (the safety must block logging, not be cosmetic).
  //
  // Fixture: a single-exercise workout whose FIRST exercise rec = 10 kg (the
  // exact target Daniel drove). 200 kg is 20x the rec — well past the 40% ratio.
  const REC_10_FIXTURE = {
    ...PHASE_5_FIXTURE,
    exercises: [
      { id: 'bicep-curl', name: 'Bicep Curl', sets: 4, targetReps: 12, targetKg: 10, restSec: 60 },
    ],
  };

  it('LIVE DRIVE: typed 200 kg on first set (rec 10) opens modal over_recommendation, set NOT committed', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(REC_10_FIXTURE);
    await renderWorkoutAndWait();
    // Sanity: the tinta opened at the 10 kg rec (engine rec reached the input).
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('10 kg');

    // REAL user path — type 200 into the tinta kg input (onChange commits to
    // kgInput immediately, no blur/enter needed), keep reps, Confirma setul.
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), {
      target: { value: '200' },
    });
    fireEvent.change(screen.getByTestId('setlog-tinta-reps-input'), {
      target: { value: '20' },
    });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    // Post-log reveals the rating row — pick one (this is the call that runs
    // handleLogSet -> detectAggressiveLoad).
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));

    // Modal MUST open with the over_recommendation reason.
    expect(screen.getByTestId('aa-friction-modal')).toBeInTheDocument();
    expect(screen.getByTestId('aa-friction-reason')).toHaveAttribute(
      'data-reason',
      'over_recommendation'
    );
    // Set NOT committed — the safety blocks logging until the user chooses.
    expect(useWorkoutStore.getState().history[0]?.length ?? 0).toBe(0);
    expect(useWorkoutStore.getState().phase).toBe('logging');
  });

  it('LIVE DRIVE: modal BLOCKS the set — only logs after the user resolves it', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(REC_10_FIXTURE);
    await renderWorkoutAndWait();
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), {
      target: { value: '200' },
    });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));
    expect(screen.getByTestId('aa-friction-modal')).toBeInTheDocument();
    // Still blocked.
    expect(useWorkoutStore.getState().history[0]?.length ?? 0).toBe(0);
    // User overrides via "Continui oricum" → NOW the set commits + advances.
    fireEvent.click(screen.getByTestId('aa-friction-continue'));
    expect(screen.queryByTestId('aa-friction-modal')).not.toBeInTheDocument();
    expect(useWorkoutStore.getState().history[0]?.length).toBe(1);
    expect(useWorkoutStore.getState().history[0]?.[0]?.kg).toBe(200);
    expect(useWorkoutStore.getState().phase).toBe('rest');
  });
});

// ── In-session RESPONSIVE autoregulation wire (DP.checkInSessionAdjust) ──────
// Daniel rewrite 2026-05-30: the engine now reacts to EACH set (not 2-consecutive)
// and is phase-aware. The test phase defaults to AUTO (no phase-override set) =
// masa-like → REPS autoregulation: a single Greu eases the NEXT set's rep target
// (10→8 for Bench Press) holding the weight, and surfaces the honest message.
// These tests prove the wire end-to-end against the REAL DP engine (only
// engineWrappers is mocked, NOT dp.js).
describe('Workout — in-session responsive autoregulation wire', () => {
  beforeEach(() => {
    resetStore();
  });

  // Bench Press (fixture exercise 1, 4 sets). Prior persisted history at 60 kg
  // gives DP a lastW to recalibrate from; getPrevWeight(60, bailib_stack) = 55.
  function seedBenchHistory(): void {
    DB.set('logs', [
      { ex: 'Bench Press', w: 60, reps: 8, set: 1, ts: Date.now() - 1000 },
      { ex: 'Bench Press', w: 60, reps: 8, set: 1, ts: Date.now() - 2000 },
    ]);
  }

  // Push set 1 into the past so logging set 2 doesn't trip the separate
  // fast_sets aaFriction guard (<30s between sets) — same technique the kg_jump
  // test uses. This isolates the in-session RPE adjust under test.
  function backdateFirstSet(): void {
    const sets = useWorkoutStore.getState().history[0] ?? [];
    useWorkoutStore.setState({
      history: { 0: sets.map((s) => ({ ...s, timestamp: Date.now() - 60_000 })) },
    });
  }

  it('a single Greu set eases the NEXT set WEIGHT (Daniel 2026-06-06 Gigel rule) + surfaces the notice', async () => {
    await renderWorkoutAndWait();
    seedBenchHistory();
    // No notice before any rated set.
    expect(screen.queryByTestId('insession-adjust-notice')).not.toBeInTheDocument();

    // Set 1 Greu → with a working load present (seeded history), the coach eases the
    // WEIGHT one step (visible, Daniel decision) instead of only trimming reps. The
    // fixture target 22.5 kg steps down; the rep target is held.
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    const notice = screen.getByTestId('insession-adjust-notice');
    expect(notice).toBeInTheDocument();
    // The next set's WEIGHT target dropped below the prescribed 22.5 kg; reps held.
    expect(screen.getByTestId('setlog-tinta-kg')).not.toHaveTextContent('22.5 kg');
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('10');
  });

  it('a single Potrivit set holds the target (no adjust, no notice) early in the exercise', async () => {
    await renderWorkoutAndWait();
    seedBenchHistory();
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.queryByTestId('insession-adjust-notice')).not.toBeInTheDocument();
    // Target stays at the fixture default — potrivit holds.
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('10');
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('22.5 kg');
  });

  it('cold-start greu eases the next set off the just-logged load (STICKY)', async () => {
    await renderWorkoutAndWait();
    // No seedBenchHistory → DP.getState('Bench Press').lastW = 0. The gym-log STICKY
    // rule (2026-06-11) still eases the WEIGHT off the load the user actually moved
    // this session, even with no durable history — so a hard set DOES surface a real
    // in-session correction on the first session (was: silently did nothing).
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    backdateFirstSet();
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('insession-adjust-notice')).toBeInTheDocument();
  });

  // (7) 2026-06-11 — after an in-session correction fires, the NEXT set's rec was
  // produced by that adjustment, so its telemetry source must read
  // 'in_session_adjustment', not the durable-state-derived 'coldstart'/'history'
  // (DP state is only written at session finish, so mid-session it would mislabel).
  it('the rec after an in-session adjust is sourced in_session_adjustment', async () => {
    const spy = vi.spyOn(debugLog, 'event');
    await renderWorkoutAndWait();
    seedBenchHistory(); // lastW != 0 → the Greu eases the next set (a real adjust)
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    // The adjust surfaced (proves a correction fired, so the next rec is its child).
    expect(screen.getByTestId('insession-adjust-notice')).toBeInTheDocument();

    const recEvents = spy.mock.calls
      .filter((c) => c[0] === 'rec')
      .map((c) => c[1] as { exercise: string; setIdx: number; source?: string });
    const set2Rec = recEvents.filter((e) => e.exercise === 'Bench Press' && e.setIdx === 2);
    expect(set2Rec.length).toBeGreaterThan(0);
    expect(set2Rec[set2Rec.length - 1]!.source).toBe('in_session_adjustment');
    // Set 1's rec is NOT mislabelled (it predates any adjustment).
    const set1Rec = recEvents.filter((e) => e.exercise === 'Bench Press' && e.setIdx === 1);
    for (const e of set1Rec) expect(e.source).not.toBe('in_session_adjustment');
    spy.mockRestore();
  });

  // cycle-18 (C18-PROFILE metric rep-notice) — a non-bodyweight time/carry METRIC set
  // (Farmer's Walk) seeds repsInput 0 (honorMetric) but kgInput>0, so the USOR branch
  // used to emit a meaningless "urcam la 1 reps" notice for a seconds/carry set AND
  // prefill the next set's reps 0->1. The in-session rep-axis autoregulation has no
  // meaning for a metric set — the gate now excludes metric the same way it excludes
  // bodyweight, so an easy carry set surfaces NO rep-axis notice.
  it('an easy time/carry metric set produces NO in-session rep notice (mirrors BW exclusion)', async () => {
    // A 4-set loaded carry. Seed prior history so the engine HAS a load to adjust
    // from — proving it is the metric gate (not lack of data) that suppresses the
    // rep-axis notice.
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({
      ...PHASE_5_FIXTURE,
      exercises: [
        {
          id: 'farmers-walk', name: "Farmer's Walk", engineName: "Farmer's Walk",
          sets: 4, targetReps: 0, targetKg: 40, restSec: 90,
          metricType: 'carry', targetSec: 40,
        },
      ],
    });
    DB.set('logs', [
      { ex: "Farmer's Walk", w: 40, reps: 0, set: 1, ts: Date.now() - 1000, durationSec: 40 },
      { ex: "Farmer's Walk", w: 40, reps: 0, set: 1, ts: Date.now() - 2000, durationSec: 40 },
    ]);
    // A metric exercise renders a seconds tile (not a kg target line), so the
    // reps-oriented renderWorkoutAndWait gate does not apply — wait for the metric
    // log button instead.
    renderWorkout();
    await waitFor(() => {
      expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByTestId('setlog-tinta-log-btn')).not.toBeNull();
    });
    // Log set 1 as Easy (the branch that previously emitted "urcam la 1 reps").
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    // NO rep-axis in-session notice for a metric set.
    expect(screen.queryByTestId('insession-adjust-notice')).not.toBeInTheDocument();
  });

  it('a hard bodyweight set lowers the reps of the next one, an easy one raises them (dp_bodyweight_next_set_v1)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce({
      ...PHASE_5_FIXTURE,
      exercises: [
        { id: 'ghr', name: 'Glute-Ham Raise', engineName: 'Glute-Ham Raise', sets: 4, targetReps: 8, targetKg: 0, restSec: 90, isBodyweight: true, bwFraction: 0.55 },
      ],
    });
    renderWorkout();
    await waitFor(() => expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('8'));
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('7');
    expect(screen.getByTestId('insession-adjust-notice')).toBeInTheDocument();
    backdateFirstSet();
    logSet('Usor');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('8');
  });
});

// ── First-session "building your baseline" note ──────────────────────────────
// Daniel 2026-05-30: on a brand-new user's first-ever session there is NO prior
// history, so the per-set autoregulation correctly does nothing (lastW === 0 →
// checkInSessionAdjust returns {adjust:false}). The UI must EXPLAIN that instead
// of leaving the user wondering why the targets are not adapting. The note shows
// ONLY in the no-history case (NOT every set forever) and steps aside once a real
// adjust notice surfaces (which requires history). Real DP engine, no mocking.
describe('Workout — first-session baseline note', () => {
  beforeEach(() => {
    resetStore();
  });

  function seedBenchHistory(): void {
    DB.set('logs', [
      { ex: 'Bench Press', w: 60, reps: 8, set: 1, ts: Date.now() - 1000 },
      { ex: 'Bench Press', w: 60, reps: 8, set: 1, ts: Date.now() - 2000 },
    ]);
  }

  it('shows the baseline note on the first session (no history for the exercise)', async () => {
    // Genuine first-timer: no sessionsHistory + no per-exercise engine history.
    useWorkoutStore.setState({ sessionsHistory: [], lastSession: null });
    await renderWorkoutAndWait();
    // No seeded logs → DP.getState('Bench Press').lastW = 0 → noExerciseHistory.
    const note = screen.getByTestId('baseline-note');
    expect(note).toBeInTheDocument();
    // The second set already adapts, so the note must not postpone it to the next session.
    expect(note.textContent ?? '').toMatch(/starting point.*adapt after every set/i);
    expect(note.textContent ?? '').not.toMatch(/next session/i);
  });

  it('does NOT show the baseline note once the exercise has history', async () => {
    seedBenchHistory();
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('baseline-note')).not.toBeInTheDocument();
  });

  it('hides the baseline note once a real adjust notice surfaces', async () => {
    seedBenchHistory();
    await renderWorkoutAndWait();
    // History present → no baseline note; a Greu set surfaces the adjust notice.
    expect(screen.queryByTestId('baseline-note')).not.toBeInTheDocument();
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('insession-adjust-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('baseline-note')).not.toBeInTheDocument();
  });

  // FIX 2 (Daniel audit 2026-06-05) — a RETURNING user (sessionsHistory has
  // entries) must NEVER see the "First session - building your baseline" copy,
  // even with lastSession=null and no per-exercise engine history. "Has trained
  // before" derives from durable sessionsHistory, not transient lastSession.
  it('does NOT show the baseline note for a returning user (sessionsHistory has entries, lastSession null)', async () => {
    // No DB logs for Bench Press (DP.getState lastW === 0), but the user has a
    // prior session in history and lastSession is null (post-delete / transient).
    useWorkoutStore.setState({
      lastSession: null,
      sessionsHistory: [{ title: 'Earlier', meta: '', ts: Date.now() - 86_400_000 }],
    });
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('baseline-note')).not.toBeInTheDocument();
  });
});

// ── Shared current-recommended-load: autoreg + AaFriction read ONE source ────
// Audit fix 2026-05-30. Previously autoregulation RAISED the next set's target
// by writing kgInput, but the AaFriction over_recommendation check re-evaluated
// the next set against the STALE per-exercise targetKg (drift). And autoreg
// pre-filled kgInput UNCONDITIONALLY, clobbering a value the user had already
// typed for the next set. These two tests prove the shared rec + the input
// guard end-to-end against the REAL DP engine (STRENGTH phase = WEIGHT autoreg).
describe('Workout — shared current-recommended-load (autoreg + AaFriction)', () => {
  const STRENGTH_REC_50_FIXTURE = {
    ...PHASE_5_FIXTURE,
    exercises: [
      // Single STRENGTH-phase exercise, rec 50 kg. 40% over-rec boundary = 70 kg.
      { id: 'bench-press', name: 'Bench Press', sets: 4, targetReps: 5, targetKg: 50, restSec: 90 },
    ],
  };

  beforeEach(() => {
    resetStore();
    // Wave 2026-06-14 — the value-changing kg-path intelligence flags flipped
    // default-ON. They overlay the autoreg/AaFriction WEIGHT path these tests
    // assert (rec 50 → newKg 55 smooth +1 step), so pin them OFF (alongside the
    // resetStore rep_class/load_model pins) to isolate the autoreg/friction
    // behavior. Each flag's ON behavior is covered by its dedicated engine ON test.
    localStorage.setItem('_devFlags', JSON.stringify({
      dp_rep_class_v1: false,
      dp_load_model_v1: false,
      dp_ego_cap_v1: false,
      dp_temperament_v1: false,
      dp_load_transition_v1: false,
      dp_trend_signal_v1: false,
      dp_log_outlier_v1: false,
    }));
    // STRENGTH phase → checkInSessionAdjust autoregulates WEIGHT (newKg).
    DB.set('phase-override', 'STRENGTH');
    // Prior persisted history gives DP a lastW so it recalibrates (else adjust:false).
    DB.set('logs', [
      { ex: 'Bench Press', w: 50, reps: 5, set: 1, ts: Date.now() - 2000 },
    ]);
  });

  afterEach(() => {
    // Do not leak the phase-override into the AUTO-phase suites above/below.
    DB.set('phase-override', 'AUTO');
    DB.set('logs', []);
  });

  // Backdate the logged set so logging the NEXT set doesn't trip the separate
  // fast_sets aaFriction guard (<30s between sets). Isolates over_recommendation.
  function backdateSets(): void {
    const sets = useWorkoutStore.getState().history[0] ?? [];
    useWorkoutStore.setState({
      history: { 0: sets.map((s) => ({ ...s, timestamp: Date.now() - 60_000 })) },
    });
  }

  it('AaFriction evaluates the NEXT set against the autoreg-RAISED rec, not the stale target', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(STRENGTH_REC_50_FIXTURE);
    await renderWorkoutAndWait();
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('50 kg');

    // Set 1: over-perform — log 75 kg (well above the 50 rec) at a non-failure
    // rating so the engine ramps the next set's WEIGHT UP (real DP: rec 50 →
    // newKg 55, a smooth +1 increment-step toward the demonstrated load).
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value: '75' } });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));
    // 75 vs rec 50 = +50% > 40% → the over_recommendation modal fires on set 1.
    // Force-continue (the user insists) so the set commits + autoreg runs.
    expect(screen.getByTestId('aa-friction-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('aa-friction-continue'));
    fireEvent.click(screen.getByTestId('rest-skip'));
    backdateSets();

    // Autoreg raised the SHARED rec from 50 → 55 for set 2 (surfaced in the
    // notice; the tinta target itself is not auto-bumped because the user typed
    // their own set-1 value, but the shared recKg the friction check reads IS
    // raised). New over-rec boundary = 55*1.4 = 77; old (stale) boundary = 70.
    expect((screen.getByTestId('insession-adjust-notice').textContent ?? '')).toMatch(/55 kg/);

    // Set 2: log 76 kg — OVER the OLD 50-rec boundary (70) but UNDER the new
    // raised-rec boundary (77), and ABOVE set 1's 75 kg so the established-at-
    // load suppression does NOT mask the check. With the bug (stale targetKg=50)
    // this trips over_recommendation; with the fix (shared recKg=55) it must NOT.
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value: '76' } });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));

    // No modal — the friction boundary moved WITH the autoreg-raised rec.
    expect(screen.queryByTestId('aa-friction-modal')).not.toBeInTheDocument();
    // The set committed (proof it was not blocked).
    expect(useWorkoutStore.getState().history[0]?.length).toBe(2);
  });

  it('autoreg does NOT clobber a kg the user has manually typed for the next set (entry kept), but the TARGET shows the engine rec', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(STRENGTH_REC_50_FIXTURE);
    await renderWorkoutAndWait();

    // Set 1: over-perform so autoreg WOULD raise the next set's recommendation.
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value: '75' } });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    // The user manually edits the kg DURING this set (dirty signal). The clobber
    // guard keys off "did the user manually edit this set's input", which the
    // 75 above already set — assert against the chosen value surviving autoreg.
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Potrivit }));
    expect(screen.getByTestId('aa-friction-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('aa-friction-continue'));
    fireEvent.click(screen.getByTestId('rest-skip'));

    // DECOUPLED target/entry (Daniel P0 2026-06-05 "coach is a notepad"):
    // - The user manually typed their own load for set 1 (75) → autoreg must NOT
    //   overwrite the next set's EDITABLE ENTRY: the kg INPUT keeps 75.
    // - But the read-only TARGET now shows the engine's re-prescription (rec
    //   raised 50 → 55), so the coach is SEEN reacting even though the user
    //   edited their logged numbers (the notepad bug fixed).
    expect((screen.getByTestId('setlog-tinta-kg-input') as HTMLInputElement).value).toBe('75');
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('55 kg');
  });

  it('correcting only the REPS lets the next set open on the load the coach announces', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(STRENGTH_REC_50_FIXTURE);
    await renderWorkoutAndWait();

    // The load was far too heavy: 2 reps instead of 5, rated hard.
    fireEvent.change(screen.getByTestId('setlog-tinta-reps-input'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Greu }));
    fireEvent.click(screen.getByTestId('rest-skip'));

    const target = parseFloat(screen.getByTestId('setlog-tinta-kg').textContent ?? '');
    expect(target).toBeLessThan(50);
    // The field used to stay on 50 under a "dropping to X kg" note.
    expect(Number((screen.getByTestId('setlog-tinta-kg-input') as HTMLInputElement).value)).toBe(target);
  });

  it('a load changed and put back is untouched: the next set opens on the announced load (audit R5-067)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(STRENGTH_REC_50_FIXTURE);
    await renderWorkoutAndWait();
    for (const value of ['55', '50']) fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value } });
    fireEvent.click(screen.getByTestId('setlog-tinta-log-btn'));
    fireEvent.click(screen.getByRole('button', { name: EN_RATING_LABEL.Greu }));
    fireEvent.click(screen.getByTestId('rest-skip'));
    const target = parseFloat(screen.getByTestId('setlog-tinta-kg').textContent ?? '');
    expect(target).toBeLessThan(50);
    expect(Number((screen.getByTestId('setlog-tinta-kg-input') as HTMLInputElement).value)).toBe(target);
  });

  it('TARGET decouples from ENTRY: editing the logged kg does not change the prescribed target on the SAME set', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(STRENGTH_REC_50_FIXTURE);
    await renderWorkoutAndWait();
    // The set opens with target == entry == the engine rec (50 kg).
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('50 kg');
    // NumberField seeds its local text buffer from the prop via an effect — under
    // full-suite load that commit can lag a tick, so wait for it (was a flaky
    // "expected '' to be '50'" race) rather than reading synchronously.
    await waitFor(() =>
      expect((screen.getByTestId('setlog-tinta-kg-input') as HTMLInputElement).value).toBe('50'),
    );
    // The user edits what they ACTUALLY lifted (8 kg). The read-only TARGET must
    // NOT mirror that edit — it stays the coach's prescription (50). The old bug
    // showed the user's own 8 back as the "Tinta".
    fireEvent.change(screen.getByTestId('setlog-tinta-kg-input'), { target: { value: '8' } });
    expect((screen.getByTestId('setlog-tinta-kg-input') as HTMLInputElement).value).toBe('8');
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('50 kg');
  });
});

// ══ IN-SESSION UX BATCH (founder live 2026-06-12) — the dock is the LOWEST chrome
// layer: it yields to every overlay (auto-hide + z-floor) and never renders before
// the warm-up is resolved. The FSM/log flow is untouched; these assert the render
// GATING only. ════════════════════════════════════════════════════════════════
const WARMUP_FIXTURE = {
  ...PHASE_5_FIXTURE,
  // planned.warmup.warmupSets drives WarmupRampCard (gym-log arc). The card
  // surfaces FIRST on exercise 1 before any set is logged; the dock is hidden
  // until it resolves (founder: "daca user o vede inainte de warmup nu mai face
  // warmup").
  warmup: {
    line: 'Incalzire: 50 → 70 → 90 kg',
    durationMin: 6,
    warmupSets: [
      { kg: 50, reps: 10, pct: 50 },
      { kg: 70, reps: 6, pct: 70 },
      { kg: 90, reps: 3, pct: 90 },
    ],
  },
};

describe('Workout — in-session UX batch (dock yields + warm-up gating)', () => {
  beforeEach(() => {
    resetStore();
    sessionStorage.clear(); // per-session warm-up memory must start fresh
  });

  it('WARM-UP GATING: the logging dock does NOT render while the warm-up card is active', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(WARMUP_FIXTURE);
    renderWorkout();
    await waitFor(() => {
      expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument();
    });
    // The warm-up card is up...
    expect(screen.getByTestId('warmup-ramp-card')).toBeInTheDocument();
    // ...so the dock (and its Confirm button) must be absent.
    expect(screen.queryByTestId('log-dock')).not.toBeInTheDocument();
    expect(screen.queryByTestId('setlog-tinta-log-btn')).not.toBeInTheDocument();
  });

  it('WARM-UP GATING: dismissing the warm-up ("Sar peste") unmounts it and reveals the dock', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(WARMUP_FIXTURE);
    renderWorkout();
    await waitFor(() => {
      expect(screen.queryByTestId('workout-loading')).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('warmup-dismiss'));
    // Card gone (zero residue), dock now present.
    expect(screen.queryByTestId('warmup-ramp-card')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('log-dock')).toBeInTheDocument();
    });
    expect(screen.getByTestId('setlog-tinta-log-btn')).toBeInTheDocument();
  });

  it('NO-WARMUP (common case): an empty ramp renders the dock immediately, no gating', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(PHASE_5_FIXTURE); // no warmup
    await renderWorkoutAndWait();
    expect(screen.queryByTestId('warmup-ramp-card')).not.toBeInTheDocument();
    expect(screen.getByTestId('log-dock')).toBeInTheDocument();
  });

  it('DOCK YIELDS: opening the header ⋯ menu auto-hides the dock; closing it restores the dock', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('log-dock')).toBeInTheDocument();
    // Open the ⋯ "Optiuni sesiune" sheet (a blocking surface).
    fireEvent.click(screen.getByTestId('workout-menu-trigger'));
    expect(screen.getByTestId('workout-menu-sheet')).toBeInTheDocument();
    // Dock unmounted while the sheet is up.
    expect(screen.queryByTestId('log-dock')).not.toBeInTheDocument();
    // Close via the backdrop → dock returns.
    fireEvent.click(screen.getByTestId('workout-menu-backdrop'));
    await waitFor(() => {
      expect(screen.getByTestId('log-dock')).toBeInTheDocument();
    });
  });

  it('DOCK YIELDS: opening the exit menu auto-hides the dock (founder evidence #1)', async () => {
    await renderWorkoutAndWait();
    expect(screen.getByTestId('log-dock')).toBeInTheDocument();
    // The exit (X) menu was the founder's #1 evidence — the dock covered it.
    fireEvent.click(screen.getByTestId('workout-exit-trigger'));
    expect(screen.getByTestId('exit-sheet')).toBeInTheDocument();
    expect(screen.queryByTestId('log-dock')).not.toBeInTheDocument();
  });

  it('Z-FLOOR: the dock sits at z-10 (strictly below every in-session overlay z-40..60)', async () => {
    await renderWorkoutAndWait();
    const dock = screen.getByTestId('log-dock');
    // Belt #2 (belt-and-suspenders with the auto-hide): the dock can never tie or
    // cover an overlay even if a future overlay shares its stacking context.
    expect(dock.className).toContain('z-10');
    expect(dock.className).not.toContain('z-30');
  });

  it('READINESS SURVIVES CANCEL: cancelling a started session keeps today\'s confirmed readiness', async () => {
    // The user confirmed their energy-check today (day-keyed readiness). Founder
    // flow: readiness → start → cancel → MUST NOT re-prompt the same day. The
    // cancel path (⋯ menu → "Renunta la sesiune" → discard) must NOT clear the
    // day-keyed readiness (the prior clearTodayReadiness() here was the re-prompt
    // bug — Antrenor's energyCheckDone gate reads getTodayReadiness()).
    saveReadiness(4);
    expect(getTodayReadiness()).toBe(4);
    await renderWorkoutAndWait();
    // Open the ⋯ menu and cancel the session.
    fireEvent.click(screen.getByTestId('workout-menu-trigger'));
    fireEvent.click(screen.getByTestId('workout-menu-cancel'));
    // Routed back to the hub, session discarded — but today's readiness PERSISTS.
    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/antrenor');
    });
    expect(getTodayReadiness()).toBe(4);
  });
});

// Founder 2026-11-14 ("daca apesi pe + sau pe - sa iti dea stackul inregistrat de
// andura... momentan adauga 0.5kg"): the in-session kg +/- step on the lift's ladder.
describe('Workout — kg +/- step on the machine ladder', async () => {
  beforeEach(() => {
    resetStore();
    useScheduleStore.setState({ days: ['training', 'training', 'training', 'training', 'training', 'training', 'training'] });
  });

  it('Bench Press 22.5: + gives the next real rung, not 23', async () => {
    await renderWorkoutAndWait();
    const input = (): HTMLInputElement => screen.getByTestId('setlog-tinta-kg-input') as HTMLInputElement;
    await waitFor(() => expect(input().value).toBe('22.5'));
    fireEvent.click(screen.getByTestId('setlog-tinta-kg-plus'));
    const up = Number(input().value);
    expect(up).toBeGreaterThan(23); // a real rung, not 22.5 + 0.5
    fireEvent.click(screen.getByTestId('setlog-tinta-kg-minus'));
    expect(Number(input().value)).toBeLessThan(up);
    expect(Number(input().value) % 2.5).toBe(0);
  });
});

// dp_opener_set_v1 (founder 2026-11-17: his partner's Andura "ii recomanda mereu maxim").
// The plan carries the lighter OPENING set he climbs from (dp/opener.js): set 1 offers it,
// set 2 moves to the working target.
describe('Workout — opening set before the working target', () => {
  beforeEach(() => {
    resetStore();
  });
  const withOpener = {
    ...PHASE_5_FIXTURE,
    exercises: [
      { id: 'lat-pulldown', name: 'Lat Pulldown', engineName: 'Lat Pulldown', sets: 3, targetReps: 6, targetKg: 66, openKg: 52, openReps: 9, restSec: 120 },
      ...PHASE_5_FIXTURE.exercises.slice(1),
    ],
  };

  it('set 1 offers his opener, set 2 the working target with a notice', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withOpener);
    await renderWorkoutAndWait();
    await waitFor(() => expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('52 kg'));
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('9');
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('66 kg');
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('6');
    expect(screen.getByTestId('insession-adjust-notice')).toHaveTextContent('66');
  });

  it('a hard opener keeps the engine ease (no jump to the working target)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withOpener);
    await renderWorkoutAndWait();
    await waitFor(() => expect(screen.getByTestId('setlog-tinta-kg')).toHaveTextContent('52 kg'));
    logSet('Greu');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(screen.getByTestId('setlog-tinta-kg')).not.toHaveTextContent('66 kg');
  });
});

// dp_set_shape_v1 — the whole shape: climbing and backing off after the top.
describe('Workout — his usual set shape (setTargets)', () => {
  beforeEach(() => {
    resetStore();
  });
  const withShape = (setTargets: Array<{ kg: number; reps: number; hold?: true }>, targetKg: number, targetReps: number) => ({
    ...PHASE_5_FIXTURE,
    exercises: [
      { id: 'lat-pulldown', name: 'Lat Pulldown', engineName: 'Lat Pulldown', sets: 3, targetReps, targetKg, setTargets, restSec: 120 },
      ...PHASE_5_FIXTURE.exercises.slice(1),
    ],
  });
  const tinta = (): HTMLElement => screen.getByTestId('setlog-tinta-kg');

  it('climbs 52 → 59 → 66 like his Lat Pulldown', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withShape([{ kg: 52, reps: 9 }, { kg: 59, reps: 7 }, { kg: 66, reps: 6 }], 66, 6));
    await renderWorkoutAndWait();
    await waitFor(() => expect(tinta()).toHaveTextContent('52 kg'));
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).toHaveTextContent('59 kg');
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('7');
    backdate();
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).toHaveTextContent('66 kg');
  });

  it('backs off after the top (70 → 80 → 70)', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withShape([{ kg: 70, reps: 11 }, { kg: 80, reps: 8 }, { kg: 70, reps: 9 }], 80, 8));
    await renderWorkoutAndWait();
    await waitFor(() => expect(tinta()).toHaveTextContent('70 kg'));
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).toHaveTextContent('80 kg');
    backdate();
    logSet('Potrivit');
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).toHaveTextContent('70 kg');
    expect(screen.getByTestId('insession-adjust-notice')).toHaveTextContent('70');
  });

  // dp_big_step_one_set_v1: 24x8 and 24x7 planned; a hard 24x7 used to send set 2 back to a
  // lighter load, so the second set never moved over.
  it('a set moving onto the new load stays there after a hard one that made its reps', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withShape([{ kg: 66, reps: 8 }, { kg: 66, reps: 7, hold: true }, { kg: 59, reps: 11 }], 66, 8));
    await renderWorkoutAndWait();
    await waitFor(() => expect(tinta()).toHaveTextContent('66 kg'));
    logSetWithEdit('Greu', { kg: '66', reps: '7' });
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).toHaveTextContent('66 kg');
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('7');
  });

  it('but not when he fell short of the reps', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withShape([{ kg: 66, reps: 8 }, { kg: 66, reps: 7, hold: true }, { kg: 59, reps: 11 }], 66, 8));
    await renderWorkoutAndWait();
    await waitFor(() => expect(tinta()).toHaveTextContent('66 kg'));
    logSetWithEdit('Greu', { kg: '66', reps: '4' });
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).not.toHaveTextContent('66 kg');
  });

  // dp_insession_override_follow_v1 (founder 2026-12-14): Dan's hammer curl, 16x10 on an
  // 18x6 top set → the back-off keeps the reps he did, not the planned 16x7.
  it('backing off onto the load he already chose keeps the reps he did there', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withShape([{ kg: 65, reps: 6 }, { kg: 60, reps: 8 }, { kg: 60, reps: 8 }], 65, 6));
    await renderWorkoutAndWait();
    await waitFor(() => expect(tinta()).toHaveTextContent('65 kg'));
    logSetWithEdit('Potrivit', { kg: '60', reps: '11' });
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).toHaveTextContent('60 kg');
    expect(screen.getByTestId('setlog-tinta-reps')).toHaveTextContent('11');
  });

  // Daniel's Chest-Supported Row: a skipped opener is read against the working set.
  it('a heavier first set than the opener is measured against the working set', async () => {
    vi.mocked(getTodayWorkout).mockResolvedValueOnce(withShape([{ kg: 60, reps: 9 }, { kg: 65, reps: 6 }, { kg: 65, reps: 6 }], 65, 6));
    await renderWorkoutAndWait();
    await waitFor(() => expect(tinta()).toHaveTextContent('60 kg'));
    logSetWithEdit('Potrivit', { kg: '75', reps: '7' });
    fireEvent.click(screen.getByTestId('rest-skip'));
    expect(tinta()).toHaveTextContent('75 kg');
    expect(screen.getByTestId('insession-adjust-notice')).not.toHaveTextContent(/prea greu|too heavy|got heavy/i);
  });

  // Push the previous set into the past so the fast_sets guard (<30 s) stays quiet.
  function backdate(): void {
    const st = useWorkoutStore.getState();
    const hist = st.history[0] ?? [];
    useWorkoutStore.setState({ history: { ...st.history, 0: hist.map((h) => ({ ...h, timestamp: (h.timestamp ?? Date.now()) - 5 * 60_000 })) } });
  }
});
