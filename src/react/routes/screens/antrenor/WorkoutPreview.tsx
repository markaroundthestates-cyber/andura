// ══ WORKOUT PREVIEW — Phase 3 task_05 §C Rewrite Stub → Real ═════════════
// Per spec §2 C workout preview screen cu intensity banner + duration/volume
// + coach line + start workout CTA.
//
// Pasul 3 al flow-ului energy → cause → preview (mockup andura-clasic.html
// L913-985, NEW 2026-05-12 anti-surprize Gigel-friendly).
// Coach intensity ajustata din EnergyCheck via location.state intensityMod
// 'plus'/'normal'/'minus' → banner colors + duration/volume estimate.
//
// Phase 4+ wire real engine output (sessionBuilder/coachDirector aggregate)
// via engineWrappers.getTodayWorkout. Phase 3 fallback placeholder values
// pentru flow demonstrare.
//
// Cross-refs:
//   - DECISIONS.md §D-LEGACY-021 Energy Adjustment ±15%
//   - DECISIONS.md §D-LEGACY-052 Andura Suflet coach voice
//   - DECISIONS.md §D-LEGACY-064 Romanian no-diacritics rule
//   - mockup andura-clasic.html#L913-985 screen-workout-preview

import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Clock, Layers, TrendingUp, Flame, Check, Zap } from 'lucide-react';
import { gotoPath } from '../../../lib/navigation';
import { isPerHandLoad, toExerciseDisplay } from '../../../lib/exerciseDisplay';
import { answerProposal, startedWith } from '../../../../engine/liftProposalStorage.js';
import { coachPick } from '../../../lib/coachVoice';
import { getTodayWorkout, resolveSessionTitle } from '../../../lib/engineWrappers';
import { leftForNextText } from '../../../lib/leftForNext';
import { pickedMinutes } from '../../../lib/pickedTime';
import type { PlannedWorkoutOutput } from '../../../lib/engineWrappers';
import { ENGINE_WORKOUT_TITLE_FALLBACK, computePlannedVolumeKg } from '../../../lib/scheduleAdapterAggregate';
import { exercisesUnderLoad, warmupUnderLoad } from '../../../lib/sessionLoad';
import { recomposeWithBusyTypes } from '../../../lib/substitution';
import { ExerciseMedia } from '../../../components/ExerciseMedia';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { useScheduleStore } from '../../../stores/scheduleStore';
import type { LivePlan, SessionPlanOptions } from '../../../stores/workoutStore';
import { holdInvite, leaveLive, markInviteAnswered, startLiveSession } from '../../../lib/liveSession';
import { Kicker } from '../../../components/pulse/Kicker';
import { WhatChanged } from '../../../components/Antrenor/WhatChanged';
import { t } from '../../../../i18n/index.js';
import type { IntensityMod } from './EnergyCheck';

interface WorkoutPreviewLocationState {
  energyLevel?: string;
  intensityMod?: IntensityMod;
  // ScheduleOverride "Alta grupa" — when 'different-muscle', the preview asks the
  // engine for the most-recovered ALTERNATIVE cluster (a real different session,
  // ephemeral today-only). Other override kinds (easier/harder) ride intensityMod.
  overrideKind?: 'easier' | 'harder' | 'different-muscle';
  /** The user's OWN pick among the ranked alternatives (override screen). Absent
   *  → the engine keeps deciding (freshest-first), byte-identical to before. */
  differentMuscleCluster?: string;
  // U-03 (HIGH) — pain context propagat din PainButton (region + intensity).
  painContext?: { region: string; intensity: 1 | 2 | 3 };
  // WP-5 moat — busy coarse equipment types from EquipmentSwap. The preview
  // recomposes the session with these temporarily unavailable → named swaps.
  equipmentContext?: { busyCoarseTypes?: string[] };
  // Training together (founder 2026-11-07): a friend's live session he joined —
  // the host's exercises, prescribed for this user (livePlan.ts).
  livePlan?: LivePlan;
}

interface IntensityBanner {
  /** Pulse accent token tinted for bg/border/icon (mockup banner color ramp). */
  accent: string;
  msg: string;
}

// Pulse intensity ramp (mockup interfata-noua/screens-workout.jsx:67-71): the
// banner is tinted by the self-report — volt (charged) for a stronger session,
// aqua for baseline, ember when the coach is easing off. Token-only so every
// theme + the WCAG Pulse palette read native; bg/border derive via color-mix.
// What really happens to the weights: an adjusted day lists scaled kg, the energy check
// alone never moves them (it only counts in the number of sets).
function bannerFor(load: IntensityMod, adjustedByUser: boolean, energy: IntensityMod, lowered: boolean): IntensityBanner {
  if (load === 'plus') {
    return { accent: 'var(--volt)', msg: t('workout.preview.intensityBanner.plus') };
  }
  if (load === 'minus') {
    const key = !lowered ? 'minusSame' : adjustedByUser ? 'minus' : 'deload';
    return { accent: 'var(--ember)', msg: t(`workout.preview.intensityBanner.${key}`) };
  }
  if (energy === 'plus') {
    return { accent: 'var(--volt)', msg: t('workout.preview.intensityBanner.energyHigh') };
  }
  if (energy === 'minus') {
    return { accent: 'var(--ember)', msg: t('workout.preview.intensityBanner.energyLow') };
  }
  return { accent: 'var(--aqua)', msg: t('workout.preview.intensityBanner.normal') };
}

function formatVolume(kg: number): string {
  return kg.toLocaleString('ro-RO').replace(/,/g, ' ').replace(/\./g, ' ');
}

// F2 #3 i18n — localize the Tempo engine's session cue at the render boundary
// (anti RO-leak under EN). The engine emits a stable `cueId`
// ('compound' | 'isolation' | a top-compound movementId) + `persona` +
// `notation` (locale-neutral); we resolve the cue prose via
// `workout.tempoCue.cues.<cueId>`, wrap it in the persona tone template
// (Maria = no notation; Gigica/Marius prepend "Tempo <notation>"), and join.
// Falls back to the engine's pre-composed `line` (RO) only when cueId/copy is
// absent (old persisted/partial shapes — defensive, same idiom as the warmup
// row's durationMin fallback above).
function localizeTempoCue(tempoCue: {
  line: string;
  notation: string | null;
  cueId: string | null;
  persona: string | null;
}): string {
  const { cueId, persona, notation, line } = tempoCue;
  if (!cueId) return line;
  const cueKey = `workout.tempoCue.cues.${cueId}`;
  const cue = t(cueKey);
  // t() returns the key itself when missing — fall back to the raw line then.
  if (!cue || cue === cueKey) return line;
  // Maria persona: zero notation strict (engine Cluster B3 Q3). Gigica/Marius
  // get the notation-prefixed form.
  const useNotation = persona !== 'maria' && typeof notation === 'string' && notation.length > 0;
  const body = useNotation
    ? t('workout.tempoCue.line', { notation, cue })
    : cue;
  // Persona tone wrapper (Sugerez/Execute/etc.) localized; default = neutral.
  const personaKey = `workout.tempoCue.persona.${persona ?? 'gigica'}`;
  const toned = t(personaKey, { body });
  return toned && toned !== personaKey ? toned : body;
}

// A3 honest-fallback — the old hardcoded 5-exercise "Push" demo list was
// removed (it posed a fabricated plan as a real coach decision). When the
// engine emits 0 exercises (rare — full-path-sim asserts non-empty) the UI
// now shows an HONEST empty state with [Reincearca] + [Sesiune manuala light]
// instead of fake prescriptions.

export function WorkoutPreview(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const setSessionContext = useWorkoutStore((s) => s.setSessionContext);
  const setSessionPlanOptions = useWorkoutStore((s) => s.setSessionPlanOptions);
  // #69 pre-workout reframe — the energy self-report now lives in the workoutStore
  // sessionEnergy slice (EnergyCheck writes it). The new flow returns
  // to the hub before Start, so location.state no longer carries intensityMod
  // here. Read STORE-FIRST; fall back to location.state for the legacy override
  // entry points (schedule-override / pain-button still push state directly).
  const sessionEnergy = useWorkoutStore((s) => s.sessionEnergy);
  const timeBudgetMin = useWorkoutStore(() => pickedMinutes());
  const {
    intensityMod: stateIntensityMod,
    overrideKind,
    painContext,
    equipmentContext,
    // The user's own group pick from the override screen (founder 2026-08-28).
    // Absent → the engine's freshest-first auto-pick, exactly as before.
    differentMuscleCluster,
    livePlan,
  } = (location.state as WorkoutPreviewLocationState | null) ?? {};
  const intensityMod: IntensityMod =
    stateIntensityMod ?? sessionEnergy?.intensityMod ?? 'normal';
  const busyCoarseTypes = equipmentContext?.busyCoarseTypes ?? [];
  // "Different group" override → ask the engine for the alternative session.
  const wantDifferentMuscle = overrideKind === 'different-muscle';
  // ONE options object for the preview compose AND the started session (Start
  // stores it) — Workout re-derives the plan with it, so it gets this exact plan.
  // Founder 2026-11-08: reaching the preview on a calendar rest day means the user
  // chose to train (the rest card's "Sesiune usoara", a Start after moving days) —
  // the engine composes it instead of an empty "Can't build the full plan".
  const calendarRest = useScheduleStore((s) => s.days[(new Date().getDay() + 6) % 7] === 'rest');
  // The engine keeps this planned day free: ask as for a rest day, once, not "Reincearca" for good.
  const [engineRest, setEngineRest] = useState<boolean>(false);
  const todayIsRest = calendarRest || engineRest;
  const planOptions = useMemo<SessionPlanOptions | null>(() => (livePlan
    ? { livePlan }
    : todayIsRest
    ? {
        ...(wantDifferentMuscle ? { differentMuscle: true } : {}),
        ...(wantDifferentMuscle && typeof differentMuscleCluster === 'string' && differentMuscleCluster.length > 0
          ? { differentMuscleCluster }
          : {}),
        trainOnRestDay: true,
      }
    : wantDifferentMuscle
    ? {
        differentMuscle: true,
        ...(typeof differentMuscleCluster === 'string' && differentMuscleCluster.length > 0
          ? { differentMuscleCluster }
          : {}),
      }
    : null), [livePlan, todayIsRest, wantDifferentMuscle, differentMuscleCluster]);

  // Phase 6 task_02 Option C: async getTodayWorkout — useState fallback null
  // while pipeline pending; preview still renders cu hardcoded fallback values
  // (durationFor/volumeFor/'Push (piept si umeri)') pana resolve. Per
  // DECISIONS.md §D027.
  //
  // FALLBACK guard (gsd-ui-auditor chat 5 Wave 8): explicit loading + error
  // state machine. engineWrappers.getTodayWorkout already catches engine throws
  // internally + returns null (engineWrappers.ts L412-418), but defense-in-
  // depth `.catch` here ensures promise rejection NEVER leaves UI silently
  // stuck on fallback without AT signal. `aria-busy` exposes loading to screen
  // readers; error banner surfaces rare upstream catch failure to Gigel.
  const [workout, setWorkout] = useState<PlannedWorkoutOutput | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<boolean>(false);
  // A3 — [Reincearca] re-runs the pipeline by bumping reloadKey (re-fires the
  // effect below). Resets loading/error so the honest empty state can clear.
  const [reloadKey, setReloadKey] = useState<number>(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    getTodayWorkout(planOptions ?? {})
      .then((w) => {
        if (!cancelled && w === null && !livePlan && !todayIsRest) setEngineRest(true);
        else if (!cancelled) {
          setWorkout(w);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [planOptions, reloadKey, livePlan, todayIsRest]);
  // i18n bridge — same engine fallback sentinel handling as CoachTodayCard.
  // scheduleAdapterAggregate seeds workoutTitle with the non-localized sentinel
  // ENGINE_WORKOUT_TITLE_FALLBACK when the plan has no real title; treat it (and
  // the legacy 'Antrenament azi'/engineFallbackTitle for persisted plans) as "no
  // real title" so the locale-aware preview fallback fires.
  const engineFallbackSentinel = t('coachToday.engineFallbackTitle');
  const rawWorkoutTitle = workout?.workoutTitle;
  const isEngineFallback =
    rawWorkoutTitle === ENGINE_WORKOUT_TITLE_FALLBACK ||
    rawWorkoutTitle === 'Antrenament azi' ||
    rawWorkoutTitle === engineFallbackSentinel;
  // When the engine has no real per-plan title (the sentinel), derive the
  // localized title from the engine SESSION TYPE (PUSH/PULL/...) instead of the
  // old hardcoded "Push (piept si umeri)" copy that showed on every day. A real
  // engine title still passes through untouched.
  const title = rawWorkoutTitle && !isEngineFallback
    ? rawWorkoutTitle
    : resolveSessionTitle(workout?.sessionType);
  // Banner stays the self-report transparency signal (user said "Excelent" →
  // "Coach urca intensitatea"). The duration/volume PRESCRIPTION, however, now
  // tracks the ENGINE intensityMod baseline (deload output) — C3. The blunt
  // self-report multiplier no longer stacks on the prescription (the self-report
  // feeds the engine VIA readiness, C2); stacking it here double-counted.
  // Magnitudes (-/+) unchanged (separate Daniel UX call).
  // An explicit "Mai usor / Mai greu azi" pick IS the prescription (founder
  // 2026-10-14 audit: it only moved the banner, the loads stayed the engine's).
  const userIntensity: 'minus' | 'plus' | undefined =
    overrideKind === 'easier' ? 'minus' : overrideKind === 'harder' ? 'plus' : undefined;
  const engineIntensityMod: IntensityMod =
    painContext ? 'minus' : userIntensity ?? workout?.intensityMod ?? 'normal';
  // The engine already sized the session (a deload cuts its sets), so the minutes are
  // its own number, the same one the Coach card shows.
  const duration = workout?.estimatedDuration ?? 0;
  const leftLine = livePlan || loading ? null : leftForNextText(workout);
  const coachLine = coachPick('preview', undefined, 0);

  // WP-5 moat — when EquipmentSwap forwarded busy coarse types, recompose the
  // planned exercises with them unavailable so the affected rows show their
  // NAMED alternative (swapReason → "Inlocuit · {original} ocupat"). No busy
  // types → the original list passes through untouched.
  const listed =
    workout?.exercises && busyCoarseTypes.length > 0
      ? recomposeWithBusyTypes(workout.exercises, busyCoarseTypes)
      : workout?.exercises;
  // The kg the session will ask for, not the plan before the deload / "Mai usor" scale.
  const displayExercises =
    listed && workout ? exercisesUnderLoad(listed, engineIntensityMod, workout) : listed;
  // After a break the plan is already under his last load, so an ease may move nothing.
  const lowered = !listed || listed.some((ex, i) => (displayExercises?.[i]?.targetKg ?? ex.targetKg) < ex.targetKg);
  const banner = bannerFor(engineIntensityMod, !!painContext || userIntensity !== undefined, intensityMod, lowered);
  const warmupSteps = workout
    ? warmupUnderLoad(workout.warmup?.warmupSets ?? [], listed?.[0], engineIntensityMod, workout)
    : [];
  // Tonnage moves with those kg (bodyweight rows do not change under the scale).
  const volume = Math.round(
    (workout?.volumeKg ?? 0) +
      (computePlannedVolumeKg(displayExercises ?? []) ?? 0) -
      (computePlannedVolumeKg(listed ?? []) ?? 0),
  );

  // Left without Start: the invite asks again.
  useEffect(() => (livePlan ? holdInvite(livePlan) : undefined), [livePlan]);

  function handleStart(): void {
    if (livePlan) markInviteAnswered({ host: livePlan.host, plan: livePlan });
    // U-03 (HIGH) — persist session intensity/pain in store inainte de navigate
    // (location.state se pierde la navigate fara state + la refresh). Workout.tsx
    // aplica modifierul la target-uri ca adaptarea afisata aici sa fie reala.
    setSessionContext({ intensityMod, painContext: painContext ?? null, ...(userIntensity ? { userIntensity } : {}) });
    setSessionPlanOptions(planOptions);
    startedWith(proposal);
    // Training together: a joined friend's session reports into the host's live
    // session; a host with friends picked for today publishes his.
    // Back here from the workout under way (missing machines): the same session goes on.
    const { sessionTrainWith: trainWith, sessionStart: running } = useWorkoutStore.getState();
    if (running === null) {
      const hosting = !livePlan && workout !== null && trainWith.length > 0;
      void leaveLive(hosting); // the paused one this Start replaces
      if (livePlan) useWorkoutStore.getState().setLiveSession({ host: livePlan.host, startedAt: livePlan.startedAt });
      else if (hosting) void startLiveSession(workout, trainWith);
    }
    navigate(gotoPath('workout'));
  }

  // A3 honest-fallback actions. hasNoPlan = engine settled (not loading) with
  // zero exercises to show — the only case the old fake demo list rendered.
  const hasNoPlan = !loading && (!displayExercises || displayExercises.length === 0);
  const byExclusions = hasNoPlan && workout?.emptiedByExclusions === true;
  // "Try X instead of Y?" — not in a session shared with friends or adjusted for pain.
  const sharedToday = useWorkoutStore((s) => s.sessionTrainWith.length > 0);
  const [answered, setAnswered] = useState<boolean>(false);
  const asked = !hasNoPlan && !loading && !answered && !livePlan && !sharedToday && !painContext ? workout?.liftProposal : undefined;
  // Only with that lift in the list below (a missing machine may have replaced it): else it waits.
  const proposal = displayExercises?.some((ex) => (ex.engineName ?? ex.name) === asked?.from) ? asked : undefined;
  function handleProposal(answer: 'yes' | 'no'): void {
    if (!proposal) return;
    answerProposal(proposal, answer);
    setAnswered(true);
    if (answer === 'yes') setReloadKey((k) => k + 1);
  }
  function handleRetry(): void {
    setReloadKey((k) => k + 1);
  }
  function handleManualLight(): void {
    // Wire to the existing manual override path (easier/harder/different group).
    navigate(gotoPath('schedule-override'));
  }

  // F-workout-preview/T2 — Hero card dark idiom mirror CoachTodayCard L36-61
  // (bg-ink text-paper rounded-2xl + brick eyebrow + chips). DIFFERENT vs
  // CoachTodayCard: eyebrow "Sesiunea de azi" + 3 chips (duration / count /
  // volume) + NO embedded CTA (separate "Incepe antrenament" stays below).
  // Mockup parity andura-clasic.html#L924-932.
  const exerciseCount = workout?.exerciseCount ?? 5;

  return (
    <section
      className="pt-2 px-5 pb-6 bg-paper"
      data-testid="workout-preview"
      aria-busy={loading}
    >
      {/* FALLBACK guard error banner (gsd-ui-auditor chat 5 Wave 8) — visible
          only when getTodayWorkout promise rejects past wrapper safe-catch.
          Fallback content below still renders (5 mockup exercises + default
          duration/volume) so Gigel can still start a session. */}
      {error && (
        <div
          className="p-3 rounded-xl border mb-4"
          data-testid="preview-error-banner"
          role="alert"
          aria-live="assertive"
          style={{
            background: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
          }}
        >
          <p className="text-base text-ink">
            {t('workout.preview.errorBanner')}
          </p>
        </div>
      )}
      {/* Pulse hero (mockup interfata-noua/screens-workout.jsx:76-82) — Kicker
          eyebrow + display title + inline meta row (replaces the prior dark
          inverted card). preview-hero keeps its region role + testids; the
          duration/count/volume chips keep their individual testids. */}
      <div
        data-testid="preview-hero"
        role="region"
        aria-label={t('workout.preview.ariaLabel')}
        className="mb-4 animate-card-rise"
      >
        <Kicker color="var(--volt)">{t('workout.preview.todaysSessionKicker')}</Kicker>
        <h1 className="font-display text-2xl font-bold mt-1.5 tracking-tight text-ink leading-tight">{title}</h1>
        {/* A3 — duration/count/volume chips only when a real plan exists; the
            honest empty state must not show fabricated metrics. */}
        {!hasNoPlan && (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2.5 text-sm text-ink2">
          <span className="flex items-center gap-1.5" data-testid="preview-duration">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            ~ {duration} min
          </span>
          <span className="flex items-center gap-1.5" data-testid="preview-exercise-count">
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            {t('workout.preview.exercisesCount', { n: exerciseCount })}
          </span>
          <span className="flex items-center gap-1.5" data-testid="preview-volume">
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            {formatVolume(volume)} kg
          </span>
        </div>
        )}
        {/* Founder 2026-10-14 ("mai repede sa imi spuna cinstit"): a budget longer than
            the session is not padded with volume (volume follows recovery + phase) —
            say so instead of silently ignoring the answer. */}
        {livePlan && (
          <p className="text-sm text-ink2 mt-2" data-testid="preview-live-with">
            {t('live.previewWith', { name: livePlan.hostName })}
          </p>
        )}
        {!hasNoPlan && !loading && timeBudgetMin !== null && duration < timeBudgetMin - 5 && (
          <p className="text-sm text-ink2 mt-2" data-testid="preview-budget-honest">
            {t('workout.preview.budgetHonest', { budget: timeBudgetMin, n: duration })}
          </p>
        )}
        {leftLine && (
          <p className="text-sm text-ink2 mt-2" data-testid="preview-left-for-next">{leftLine}</p>
        )}
        {proposal && (
          <div className="flex items-center gap-2 mt-2" data-testid="preview-proposal">
            <p className="flex-1 text-sm text-ink2">
              {t('workout.preview.proposal.ask', { to: toExerciseDisplay(proposal.to).name, from: toExerciseDisplay(proposal.from).name })}{' '}
              {t(`workout.preview.proposal.${proposal.reason}`)}
            </p>
            {(['yes', 'no'] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => handleProposal(a)}
                data-testid={`preview-proposal-${a}`}
                className="min-h-[44px] min-w-[44px] px-3 rounded-full border border-line text-sm font-semibold text-ink"
              >
                {t(`workout.preview.proposal.${a}`)}
              </button>
            ))}
          </div>
        )}
      </div>
      {/* Intensity banner — Pulse tinted card with a Zap glyph (mockup
          interfata-noua/screens-workout.jsx:83-87). bg/border derive from the
          per-intensity accent via color-mix so each state reads distinctly.
          Stays the self-report transparency signal; role=status preserved. */}
      <div
        className="preview-intensity-banner flex items-start gap-3 p-3.5 rounded-2xl border mb-4 animate-card-rise delay-75"
        data-intensity={intensityMod}
        role="status"
        aria-live="polite"
        aria-label={t('workout.preview.intensityBanner.ariaLabel')}
        style={{
          background: `color-mix(in oklab, ${banner.accent} 12%, var(--surface))`,
          borderColor: `color-mix(in oklab, ${banner.accent} 35%, transparent)`,
        }}
      >
        <Zap
          className="w-[18px] h-[18px] flex-shrink-0 mt-0.5"
          style={{ color: banner.accent }}
          fill="currentColor"
          aria-hidden="true"
        />
        <p className="text-sm leading-relaxed text-ink">{banner.msg}</p>
      </div>
      {/* F-workout-preview/T3 — Warmup row. Mockup andura-clasic.html#L935-939
          FIX 1 (2026-05-11) adaptive per main lift + recovery state. Renders
          ONLY cand engine emits warmup blueprint (workout.warmup != null).
          Idiom mirror intensity banner L122-130: flex+items-center+gap+padded
          +rounded+border+bg-paper2 + italic-Lora coach-quote font. */}
      {workout?.warmup && (
        <div
          className="pulse-card flex items-center gap-2.5 p-3 mb-4 animate-card-rise delay-100"
          data-testid="preview-warmup-row"
          role="region"
          aria-label={t('workout.preview.warmupAriaLabel')}
        >
          <Flame className="w-4 h-4 text-brick flex-shrink-0" aria-hidden="true" />
          <span className="coach-quote font-serif italic text-ink2 text-sm flex-1 leading-relaxed">
            {/* Engine emits warmup.line as RO native "Incalzire ~X min" via
                src/engine/warmup/constants.js. Synthesize from durationMin
                via the locale-aware warmupLine key so EN locale renders
                "Warm-up ~X min" instead of the RO leak. Falls back to the
                raw line when durationMin is missing (defensive). */}
            {workout.warmup.durationMin > 0
              ? t('workout.preview.warmupLine', { min: workout.warmup.durationMin })
              : workout.warmup.line}
          </span>
        </div>
      )}
      {/* F2 #3 — Tempo session cue. The Tempo engine emits a persona-aware
          preSetIntro (tempo notation + form cue). UNIFORM session-level (per-
          exercise movementId is a Faza-3 input dep), so it shows once for the
          whole session, NOT per lift. Display only — no weight/sets/reps. Renders
          ONLY cand the engine emits a non-empty cue (workout.tempoCue != null).
          Idiom mirror warmup row above. The engine emits a stable cueId +
          persona + notation; localizeTempoCue resolves the cue prose in the
          active locale (anti RO-leak under EN), falling back to the raw RO
          `line` only on old/partial shapes. */}
      {workout?.tempoCue && (
        <div
          className="pulse-card flex items-center gap-2.5 p-3 mb-4 animate-card-rise delay-100"
          data-testid="preview-tempo-row"
          role="region"
          aria-label={t('workout.preview.tempoAriaLabel')}
        >
          <Clock className="w-4 h-4 text-brick flex-shrink-0" aria-hidden="true" />
          <span className="coach-quote font-serif italic text-ink2 text-sm flex-1 leading-relaxed">
            {localizeTempoCue(workout.tempoCue)}
          </span>
        </div>
      )}
      {/* A3 honest-fallback — when the engine settles with NO exercises (rare;
          full-path-sim asserts non-empty), show an HONEST empty state instead
          of the old fabricated demo list: a plain message + [Reincearca]
          (re-run pipeline) + [Sesiune manuala light] (existing manual override
          path). The start CTA is suppressed — there is no real plan to start. */}
      {hasNoPlan ? (
        <div
          className="pulse-card p-5 mb-4 animate-card-rise"
          data-testid="preview-empty-plan"
          role="status"
          aria-live="polite"
        >
          <h2 className="font-display text-lg font-bold text-ink tracking-tight">
            {t(byExclusions ? 'workout.preview.emptyPlan.excludedHeading' : 'workout.preview.emptyPlan.heading')}
          </h2>
          <p className="text-sm text-ink2 leading-relaxed mt-2 mb-4">
            {t(byExclusions ? 'workout.preview.emptyPlan.excludedBody' : 'workout.preview.emptyPlan.body')}
          </p>
          <div className="flex flex-col gap-2.5">
            {byExclusions && (
              <button
                type="button"
                onClick={() => navigate(gotoPath('aparate-lipsa'))}
                data-testid="preview-empty-exclusions"
                className="btn-primary-lift pulse-grad-bg w-full py-3.5 text-paper rounded-full text-base font-semibold"
              >
                {t('workout.preview.emptyPlan.excludedCta')}
              </button>
            )}
            <button
              type="button"
              onClick={handleRetry}
              data-testid="preview-empty-retry"
              className={byExclusions
                ? 'w-full py-3.5 rounded-full text-base font-semibold border border-line text-ink'
                : 'btn-primary-lift pulse-grad-bg w-full py-3.5 text-paper rounded-full text-base font-semibold'}
            >
              {t('workout.preview.emptyPlan.retry')}
            </button>
            <button
              type="button"
              onClick={handleManualLight}
              data-testid="preview-empty-manual"
              className="w-full py-3.5 rounded-full text-base font-semibold border border-line text-ink"
            >
              {t('workout.preview.emptyPlan.manual')}
            </button>
          </div>
        </div>
      ) : (
      <>
      {!loading && workout && displayExercises && !livePlan && (
        <WhatChanged workout={workout} exercises={displayExercises} pain={!!painContext} userIntensity={userIntensity} />
      )}
      {/* F-workout-preview/T4 — Exercise list numbered. Mockup parity
          andura-clasic.html#L941-985. Renders engine exercises.
          Each row: numbered badge + name + detail (sets/reps) + dumbbell icon. */}
      <div className="mb-2.5">
        <Kicker>{t('workout.preview.exercisesHeading')}</Kicker>
      </div>
      <ul
        className="pulse-card divide-y divide-line overflow-hidden mb-4"
        data-testid="preview-exercise-list"
      >
        {(displayExercises ?? []).map((ex, i) => ({
              key: ex.id,
              name: ex.name,
              // Engine canonical name passed to <ExerciseMedia> (image/gif
              // lookup keyed on the English ID — same id used by PR/DP/library).
              // Fallback to display name keeps the placeholder rendering valid
              // even on pre-WP-5 fixtures that omit engineName.
              engineName: ex.engineName ?? ex.name,
              // WP-5 moat: a swapped-in alternative surfaces the substitution
              // reason in the sub slot ("Inlocuit · {motiv}") so the user SEES
              // it was replaced; otherwise the normal equipment/setup sub.
              sub: ex.swapReason ? t('workout.preview.swappedPrefix', { reason: ex.swapReason }) : ex.sub,
              // #7 metric-types — a time/carry hold prescribes a DURATION, not reps
              // (dp_metric_types_v1 ON sets targetReps=0; without this branch the row
              // read a phantom "0 reps"). targetSec is present ONLY when the duration
              // prescription is active, so it is the precise gate; carry rides a load
              // (farmer's-walk "kg/mana"), a weighted plank shows "+kg". Mirrors how
              // Workout.tsx/SetLogInput consume metricType + targetSec in-session.
              detail: ex.targetSec != null
                ? ex.metricType === 'carry'
                  ? ex.targetKg > 0
                    ? t('workout.preview.exerciseDetailCarryWeighted', { sets: ex.sets, seconds: ex.targetSec, kg: ex.targetKg })
                    : t('workout.preview.exerciseDetailCarry', { sets: ex.sets, seconds: ex.targetSec })
                  : ex.targetKg > 0
                    ? t('workout.preview.exerciseDetailTimeAdded', { sets: ex.sets, seconds: ex.targetSec, kg: ex.targetKg })
                    : t('workout.preview.exerciseDetailTime', { sets: ex.sets, seconds: ex.targetSec })
                // Bodyweight: show "greutatea corpului" instead of "0 kg" (the
                // symptom Daniel flagged); append "+X kg" only when added > 0.
                // R6c — show the rep BAND ("10–15 reps") when the engine carries
                // one (dp_rep_class_v1 class bands); single target otherwise.
                : ex.isBodyweight
                ? ex.targetKg > 0
                  ? t('workout.preview.exerciseDetailBodyweightAdded', { sets: ex.sets, kg: ex.targetKg, reps: ex.repsBand ?? ex.targetReps })
                  : t('workout.preview.exerciseDetailBodyweight', { sets: ex.sets, reps: ex.repsBand ?? ex.targetReps })
                // Dumbbell loads are per hand engine-wide — label them (audit 2026-06-12)
                // so "25 kg" on a DB row cannot read as the two-dumbbell total.
                : isPerHandLoad(ex.engineName ?? ex.name)
                ? t('workout.preview.exerciseDetailPerHand', { sets: ex.sets, kg: ex.targetKg, reps: ex.repsBand ?? ex.targetReps })
                : t('workout.preview.exerciseDetail', { sets: ex.sets, kg: ex.targetKg, reps: ex.repsBand ?? ex.targetReps }),
              idx: i,
            })).map((item) => (
          <li
            key={item.key}
            className="flex items-center gap-3 p-3"
            data-testid="preview-exercise-row"
          >
            {/* Wave A4 (Daniel 2026-05-28 #11) — visual guidance thumbnail
                per row. ExerciseMedia auto-renders the muscle-group placeholder
                today + a real image/gif once the asset is sourced (V2). The
                numbered badge moves into the bottom-right of the tile so the
                ordering remains glance-able without the tile losing its
                visual anchor. */}
            <div className="relative flex-shrink-0">
              <ExerciseMedia
                engineName={item.engineName}
                variant="thumbnail"
                testId={`preview-exercise-media-${item.idx}`}
              />
              {/* Pulse accent-tinted number badge (mockup .ex-num) — anchored to
                  the thumbnail bottom-right so ordering stays glance-able. */}
              <span
                aria-hidden="true"
                className="absolute -bottom-1 -right-1 w-5 h-5 rounded-lg border border-paper flex items-center justify-center font-mono font-bold text-[10px]"
                style={{
                  background: 'color-mix(in oklab, var(--brick) 16%, var(--paper))',
                  color: 'var(--brick)',
                }}
              >
                {item.idx + 1}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-ink truncate">{item.name}</div>
              {/* Subtitle line (equipment/setup, e.g. "Cu gantere · banc 30°")
                  per mockup andura-clasic.html#L1450 wv2-ex-sub. Rendered only
                  cand engine exercise carries display sub (RO display map). */}
              {item.sub && (
                <div className="text-xs text-ink3 mt-0.5" data-testid="preview-exercise-sub">
                  {item.sub}
                </div>
              )}
              <div className="text-xs text-ink3 font-mono mt-0.5">{item.detail}</div>
              {/* WARM-UP RAMP (dp_warmup_ramp_v1) — a discreet per-set primer ladder
                  under the day's OPENING lift only (idx 0). Engine attaches the snapped
                  50/70/90% sets on workout.warmup.warmupSets; renders ONLY when present
                  (flag OFF / no qualifying opener → omitted, nothing changes). Quiet
                  Pulse idiom: a Flame glyph + a thin arrow-joined mono line, NOT a card. */}
              {item.idx === 0 && warmupSteps.length > 0 && (
                <div
                  className="flex items-center gap-1.5 mt-1 text-[11px] text-ink3"
                  data-testid="warmup-ramp"
                  aria-label={t('workout.preview.warmupRampAriaLabel')}
                >
                  <Flame className="w-3 h-3 text-brick flex-shrink-0" aria-hidden="true" />
                  <span className="font-semibold not-italic">{t('workout.preview.warmupRampLabel')}</span>
                  <span className="font-mono">
                    {warmupSteps
                      .map((s) => t('workout.preview.warmupRampStep', { kg: s.kg, reps: s.reps }))
                      .join(' → ')}
                  </span>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {coachLine && (
        <p
          className="coach-quote text-base text-ink2 italic font-serif mb-6"
          data-testid="preview-coach-line"
        >
          “{coachLine}”
        </p>
      )}
      {/* §F-workout-preview-04 (MED chat5 Wave 14) — closing italic note
          mockup andura-clasic.html#L991 verbatim (anti-paternalism reassurance):
          "Coach-ul ajusteaza in timpul sesiunii daca apare ceva: durere,
          oboseala, set greu. Nu trebuie sa stii dinainte tot." Pozitionat
          INAINTE de CTA per mockup ordine (small-text italic ink-3). */}
      <p
        className="text-sm text-ink3 italic leading-relaxed mt-3.5 mb-4"
        data-testid="preview-closing-note"
      >
        {t('workout.preview.closingNote')}
      </p>
      {/* §F-workout-preview-05 (HIGH chat5 Wave 15) — CTA mockup verbatim
          andura-clasic.html#L993-995 (confirmation framing + check icon):
          "Incepe antrenament" → "Confirma, incep" + Check icon prefix.
          Confirmation tone reduces accidental tap pe preview screen +
          intent-acknowledgement pattern reglaj Daniel 2026-05-12 §preview-cta. */}
      <button
        type="button"
        onClick={handleStart}
        data-testid="preview-start-cta"
        className="btn-primary-lift pulse-grad-bg pulse-shine w-full flex items-center justify-center gap-2 py-4 text-paper rounded-full text-base font-semibold"
      >
        <Check className="w-5 h-5" aria-hidden="true" />
        {t('workout.preview.confirmStartCta')}
      </button>
      </>
      )}
    </section>
  );
}
