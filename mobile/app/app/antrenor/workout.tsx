// ══ WORKOUT (RN port, route '/app/antrenor/workout') — V2 Coach Rail + Dock ══
// 1:1 RN twin of src/react/routes/screens/antrenor/Workout.tsx:
//   - Transparent glass layout over AuroraBackground + dynamic theme accent
//   - WarmupRampCard primer stepper (50/70/90% with short 30/45/60s rests)
//   - LiveStrip + useLiveTraining (real-time gym partner rotation & machine sync)
//   - Big Exercise Hero + SET X/Y accent pill + bundled dual-frame ExerciseMedia
//   - useWorkoutSwap (muscle-safe defer on Busy, SwapPickSheet on Refuse,
//     MissingEquipmentConfirmSheet on Missing, restore/bring-forward chips)
//   - Fixed Bottom Logging Dock (auto-yields to overlays/warmup/rest) with
//     decoupled recKg/recReps, setShape opener/top/backoff, machine ladder
//     stepping, barbell plateHint, perHandLoad, metric seconds, inline done-set
//     editing, and AnomalyConfirmModal fat-finger guard
//   - Wall-clock persisted RestOverlay (114px ring + next-set load preview)
//   - Android BackHandler -> ExitConfirmSheet + rock-solid Cancel Session

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Keyboard,
  ScrollView,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { Redirect, router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { HelpCircle, Images } from 'lucide-react-native';

import { MissingEquipmentConfirmSheet } from '../../../components/Workout/MissingEquipmentConfirmSheet';
import { SwapPickSheet } from '../../../components/Workout/SwapPickSheet';
import { AnomalyConfirmModal } from '../../../components/Workout/AnomalyConfirmModal';
import { WarmupRampCard, isWarmupResolved, type WarmupStep } from '../../../components/Workout/WarmupRampCard';
import { LiveStrip } from '../../../components/Workout/LiveStrip';
import { useWorkoutStore, getCurrentMode, RETIRED_SLOT_BASE } from '../../../../src/react/stores/workoutStore';
import type { ExerciseHistoryEntry, WorkoutPhase } from '../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../src/react/stores/onboardingStore';
import { coachPick } from '../../../../src/react/lib/coachVoice';
import { isPerHandLoad } from '../../../../src/react/lib/exerciseDisplay';
import {
  getTodayWorkout,
  getPRDelta,
  getWhyExerciseSummary,
  resolveSessionTitle,
} from '../../../../src/react/lib/engineWrappers';
import type { PlannedExercise, PlannedWorkoutOutput } from '../../../../src/react/lib/engineWrappers';
import { leftForNextText } from '../../../../src/react/lib/leftForNext';
import { useZeroTry } from '../../../../src/react/hooks/useZeroTry';
import { keptSessionList } from '../../../../src/react/lib/sessionLimits';
import { readSetEdit, targetAfterDelete } from '../../../../src/react/lib/setEdit';
import { currentSessionPlanOptions } from '../../../../src/react/lib/sessionPlan';
import { gotoPath, leaveSessionToHub } from '../../../lib/nav';
import { SessionTimer } from '../../../components/Workout/SessionTimer';
import { RestOverlay } from '../../../components/Workout/RestOverlay';
import { SetLogInput } from '../../../components/Workout/SetLogInput';
import { SetRatingButtons } from '../../../components/Workout/SetRatingButtons';
import { ExitConfirmSheet } from '../../../components/Workout/ExitConfirmSheet';
import { AaFrictionModal } from '../../../components/AaFrictionModal';
import { detectAggressiveLoad, deriveThresholds } from '../../../../src/react/lib/aaFrictionDetect';
import type { AggressiveReason } from '../../../../src/react/lib/aaFrictionDetect';
import { sanityCheckSet, ownLoadsForGuard } from '../../../../src/engine/dp/anomalyGuard.js';
import type { SanityResult } from '../../../../src/engine/dp/anomalyGuard.js';
import { recordExerciseSkip } from '../../../../src/engine/dp/exercisePain.js';
import { getEngineSignals } from '../../../../src/react/lib/engineSignalsAggregate';
import { InactivityPrompt } from '../../../components/Workout/InactivityPrompt';
import { PrFlash } from '../../../components/Workout/PrFlash';
import { SkinWarm } from '../../../components/skins/SkinScene';
import { SkinScene } from '../../../components/skins/SkinScene';
import { GymScene, useGym } from '../../../components/skins/GymScene';
import { SkinStrip } from '../../../components/skins/SkinLoop';
import { TransitionScreen } from '../../../components/Workout/TransitionScreen';
import { WhyExerciseModal } from '../../../components/Workout/WhyExerciseModal';
import { TimeLeftSheet } from '../../../components/Workout/TimeLeftSheet';
import { LateSetSheet } from '../../../components/Workout/LateSetSheet';
import { MoveSetControl } from '../../../components/Workout/MoveSetControl';
import { MachineNoteButton, MachineNoteSheet } from '../../../components/Workout/MachineNoteSheet';
import { useMachineNote } from '../../../../src/react/routes/screens/antrenor/workout/useMachineNote';
import { differsFromRec, nextAfterSet, type NextSet } from '../../../../src/react/lib/nextAfterSet';
import { nextAfterEdit } from '../../../../src/react/lib/nextAfterEdit';
import { useUndoSet } from '../../../../src/react/routes/screens/antrenor/workout/useUndoSet';
import { useDoubleTap } from '../../../../src/react/routes/screens/antrenor/workout/useDoubleTap';
import { useTypedSet } from '../../../../src/react/routes/screens/antrenor/workout/useTypedSet';
import { useHoldTimer } from '../../../../src/react/routes/screens/antrenor/workout/useHoldTimer';
import { buzzHoldTarget, buzzHoldTargetIn } from '../../../lib/holdBuzz';
import { useTimeLeft } from '../../../../src/react/routes/screens/antrenor/workout/useTimeLeft';
import { useLateSet } from '../../../../src/react/routes/screens/antrenor/workout/useLateSet';
import { useFinishTime } from '../../../../src/react/routes/screens/antrenor/workout/useFinishTime';
import { useMoveSet } from '../../../../src/react/routes/screens/antrenor/workout/useMoveSet';
import { recFor } from '../../../../src/react/lib/moveSet';
import { sessionPosition } from '../../../../src/react/lib/timeCut';
import { SetHistoryChips } from '../../../components/Workout/SetHistoryChips';
import { DeleteSetControl } from '../../../components/DeleteSetControl';
import { ExerciseActionsRow } from '../../../components/Workout/ExerciseActionsRow';
import { CoachNote } from '../../../components/Workout/CoachNote';
import { QuarantineNotice } from '../../../components/Workout/QuarantineNotice';
import { ActiveProbePrompt } from '../../../components/Workout/ActiveProbePrompt';
import { PressScale } from '../../../components/Press';
import { ExerciseMedia } from '../../../components/ExerciseMedia';
import { getExerciseCueKey } from '../../../../src/react/lib/exerciseCues';
import { Kicker } from '../../../components/pulse/Kicker';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { DisplayTitle, SIGNATURE_FONTS, SIGNATURE_METRICS, useSignature } from '../../../components/signature';
import { WorkoutCard } from '../../../components/Workout/SignatureSurface';
import { useCountUp } from '../../../lib/useCountUp';
import { DP } from '../../../../src/engine/dp.js';
import { mayGoOn } from '../../../../src/engine/dp/firstSet.js';
import { platesPerSide } from '../../../../src/engine/plateMath.js';
import { getExerciseMetadata } from '../../../../src/engine/exerciseLibrary.js';
import { getCurrentWeightKg } from '../../../../src/react/lib/userTdee';
import {
  roundToEquipmentWeight,
  getPrevWeightGym,
  getNextWeightGym,
} from '../../../../src/config/weights.js';
import { DB } from '../../../../src/db.js';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../../../src/react/lib/scheduleAdapterAggregate';
import { scaledTargetKg, shapeSlot, warmupUnderLoad } from '../../../../src/react/lib/sessionLoad';
import { isEnabled } from '../../../../src/util/featureFlags.js';
import { confidenceTier, confidenceTierKey } from '../../../../src/react/lib/coachConfidence';
import { whyForExercise, whyLoadFor } from '../../../../src/react/lib/whyReason';
import { useWorkoutSwap } from '../../../../src/react/routes/screens/antrenor/workout/useWorkoutSwap';
import { useLiveTraining } from '../../../../src/react/routes/screens/antrenor/workout/useLiveTraining';
import { BUSY_SYNC_MS, endLive, noteLeft, type OrderMark } from '../../../../src/react/lib/liveSession';
import { followPartnerOrder, markNamesFor, ownMark, sameLiveExercise } from '../../../../src/react/lib/liveOrder';
import { followLeaderSwaps, hostSwaps } from '../../../../src/react/lib/liveLeader';
import { toast } from '../../../../src/react/lib/toast';
import { debugLog } from '../../../../src/react/lib/debugLog';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import {
  scheduleRestEndNotification,
  cancelRestEndNotification,
  rescheduleRestFromStore,
} from '../../../lib/restNotification';
import { t } from '../../../../src/i18n/index.js';
import { isAssisted, loadOf } from '../../../../src/engine/dp/assistedLift.js';
import { withdrawBusy } from '../../../../src/engine/crowdedStations.js';
import { markAthleteWidgetActive, scheduleAthleteWidgetRefresh } from '../../../lib/athleteWidget';

const INACTIVITY_THRESHOLD_MIN = 7;
const INACTIVITY_CHECK_INTERVAL_MS = 30_000;

type SetRating = ExerciseHistoryEntry['rating'];

function WorkoutScreen(): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const gym = useGym();
  // The 36 dp round buttons and the chips reach a 48 dp target.
  const sigSlop = (SIGNATURE_METRICS.minTouch - 36) / 2;
  // The inline Save / Cancel of a logged-set edit are ~28 dp tall chips side by side:
  // reach 48 dp vertically on every theme, a little sideways so they never overlap.
  const EDIT_SLOP = { top: 10, bottom: 10, left: 4, right: 4 };
  const exIdx = useWorkoutStore((s) => s.exIdx);
  const phase = useWorkoutStore((s) => s.phase);
  const history = useWorkoutStore((s) => s.history);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const pausedSnapshot = useWorkoutStore((s) => s.pausedSnapshot);
  const lastSession = useWorkoutStore((s) => s.lastSession);
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const startSession = useWorkoutStore((s) => s.startSession);
  const logSet = useWorkoutStore((s) => s.logSet);
  const setRestState = useWorkoutStore((s) => s.setRestState);
  const advanceExercise = useWorkoutStore((s) => s.advanceExercise);
  const pauseSession = useWorkoutStore((s) => s.pauseSession);
  const discardSession = useWorkoutStore((s) => s.discardSession);
  const markPRHit = useWorkoutStore((s) => s.markPRHit);
  const setLiveRec = useWorkoutStore((s) => s.setLiveRec);
  const swapExercise = useWorkoutStore((s) => s.swapExercise);
  const editSessionSet = useWorkoutStore((s) => s.editSessionSet);
  const deleteSessionSet = useWorkoutStore((s) => s.deleteSessionSet);
  const dropExercise = useWorkoutStore((s) => s.dropExercise);
  const restoreExercise = useWorkoutStore((s) => s.restoreExercise);
  const droppedExercises = useWorkoutStore((s) => s.droppedExercises);
  const deferExercise = useWorkoutStore((s) => s.deferExercise);
  const deferredExercises = useWorkoutStore((s) => s.deferredExercises);
  const bringExerciseForward = useWorkoutStore((s) => s.bringExerciseForward);
  const refusalTriedByEx = useWorkoutStore((s) => s.refusalTriedByEx);
  const markRefusalTried = useWorkoutStore((s) => s.markRefusalTried);
  const sessionContext = useWorkoutStore((s) => s.sessionContext);

  const [busyMarks, setBusyMarks] = useState<OrderMark[]>([]);
  const handleBusyDeferred = useCallback((engineName: string, extra?: { after?: string | undefined; of?: string | undefined }): void => {
    const mark = isEnabled('live_order_sync_v1') ? ownMark(engineName, extra) : { engineName, at: Date.now() };
    setBusyMarks((m) => [...m.filter((b) => Date.now() - b.at < BUSY_SYNC_MS), mark]);
  }, []);
  // live_order_sync_v1 (founder 2026-12-21) — my "Fa-l acum" marks: the friends pull it forward too.
  const [nowMarks, setNowMarks] = useState<OrderMark[]>([]);

  const [exercises, setExercises] = useState<readonly PlannedExercise[] | null>(keptSessionList);
  const [workoutTitle, setWorkoutTitle] = useState<string>('');
  // The load this session already ran under, kept with its list: the plan takes a moment
  // to compose, and until then a resumed deload showed (and logged) the full weights.
  const [keptLoad] = useState(() => {
    const { sessionExercises: kept, sessionStart: liveStart } = useWorkoutStore.getState();
    return kept && kept.sessionStart === liveStart ? kept.load : undefined;
  });
  const [engineIntensityMod, setEngineIntensityMod] = useState<PlannedWorkoutOutput['intensityMod']>(keptLoad?.intensityMod ?? 'normal');
  const [energyAdjustment, setEnergyAdjustment] = useState<PlannedWorkoutOutput['energyAdjustment']>(keptLoad?.energyAdjustment ?? null);
  const [deloadPctDecrement, setDeloadPctDecrement] = useState<number | null>(keptLoad?.deloadPctDecrement ?? null);
  const [leftLine, setLeftLine] = useState<string | null>(null);
  const [warmupSets, setWarmupSets] = useState<ReadonlyArray<WarmupStep>>([]);
  const [warmupResolved, setWarmupResolved] = useState<boolean>(() =>
    isWarmupResolved(useWorkoutStore.getState().sessionStart),
  );

  const [editingSet, setEditingSet] = useState<number | null>(null);
  const [editSetRating, setEditSetRating] = useState<SetRating>('potrivit');
  // A correction open when the rest runs out is finished first: the next step waits for it.
  const editingSetRef = useRef<number | null>(null);
  editingSetRef.current = editingSet;
  const [editSetKg, setEditSetKg] = useState<string>('');
  const [editSetReps, setEditSetReps] = useState<string>('');
  const [editSetError, setEditSetError] = useState<string | null>(null);
  const [dockH, setDockH] = useState<number>(270);
  const [headerMenuOpen, setHeaderMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    getTodayWorkout(currentSessionPlanOptions()).then((planned) => {
      if (!cancelled) {
        setExercises(keptSessionList() ?? planned?.exercises ?? []);
        setWarmupSets(planned?.warmup?.warmupSets ?? []);
        const rawTitle = planned?.workoutTitle;
        setWorkoutTitle(
          rawTitle && rawTitle !== ENGINE_WORKOUT_TITLE_FALLBACK
            ? rawTitle
            : resolveSessionTitle(planned?.sessionType),
        );
        setEngineIntensityMod(planned?.intensityMod ?? 'normal');
        setEnergyAdjustment(planned?.energyAdjustment ?? null);
        setDeloadPctDecrement(planned?.deloadPctDecrement ?? null);
        setLeftLine(leftForNextText(planned));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const hasWorkout = exercises !== null && exercises.length > 0;

  useEffect(() => {
    const start = useWorkoutStore.getState().sessionStart;
    if (exercises !== null && exercises.length > 0 && start !== null) {
      useWorkoutStore.getState().setSessionExercises(start, exercises, {
        intensityMod: engineIntensityMod,
        energyAdjustment: energyAdjustment ?? null,
        deloadPctDecrement,
      });
    }
  }, [exercises, sessionStart, engineIntensityMod, energyAdjustment, deloadPctDecrement]);

  useEffect(() => {
    setWarmupResolved(isWarmupResolved(sessionStart));
  }, [sessionStart]);

  const safeExIdx = hasWorkout && exercises !== null ? Math.min(exIdx, exercises.length - 1) : 0;
  const defaultExercise: PlannedExercise = { id: '', name: '', sets: 0, targetReps: 0, targetKg: 0, restSec: 0 };
  const currentExercise: PlannedExercise =
    (hasWorkout && exercises !== null ? exercises[safeExIdx] : undefined) ?? defaultExercise;

  const noExerciseHistory =
    hasWorkout &&
    sessionsHistory.length === 0 &&
    !currentExercise.isBodyweight &&
    currentExercise.name !== '' &&
    DP.getState(currentExercise.engineName ?? currentExercise.name).lastW === 0;

  const currentMetricType = currentExercise.metricType ?? 'reps';
  const isMetricExercise =
    currentMetricType === 'time' || currentMetricType === 'distance' || currentMetricType === 'carry';

  const confidenceLine: string | null = useMemo(() => {
    if (!hasWorkout || !isEnabled('dp_coach_confidence_v1')) return null;
    const conf = currentExercise.confidence;
    if (!conf) return null;
    const tier = confidenceTier(conf.sigma, conf.n);
    return t(confidenceTierKey(tier), { exercise: currentExercise.name });
  }, [hasWorkout, currentExercise.confidence, currentExercise.name]);

  // Opt-in calibration-set descriptor DP carried for this lift (flag-gated).
  const activeProbe =
    hasWorkout && isEnabled('dp_active_probing_v1') ? currentExercise.activeProbe ?? null : null;

  const intensityMod =
    sessionContext?.painContext !== null && sessionContext?.painContext !== undefined
      ? 'minus'
      : sessionContext?.userIntensity ?? engineIntensityMod;

  // The scale itself (engine magnitude, history floor, equipment snap) lives in
  // lib/sessionLoad: the preview and the day sheet show the same kg.
  const loadContext = { energyAdjustment: energyAdjustment ?? null, deloadPctDecrement };
  const targetKg = scaledTargetKg(currentExercise, intensityMod, loadContext);
  const warmupSteps = warmupUnderLoad(warmupSets, exercises?.[0], intensityMod, loadContext);

  const currentSetIdx = hasWorkout ? history[safeExIdx]?.length ?? 0 : 0;

  const shapeAllowed = !currentExercise.isBodyweight && intensityMod !== 'minus' && intensityMod !== 'plus';
  const setShape: ReadonlyArray<{ kg: number; reps: number }> | null =
    shapeAllowed && Array.isArray(currentExercise.setTargets) && currentExercise.setTargets.length >= 2
      ? currentExercise.setTargets
      : shapeAllowed &&
          typeof currentExercise.openKg === 'number' &&
          currentExercise.openKg > 0 &&
          currentExercise.openKg < targetKg
        ? [
            { kg: currentExercise.openKg, reps: currentExercise.openReps ?? currentExercise.targetReps },
            ...Array.from({ length: Math.max(1, currentExercise.sets - 1) }, () => ({
              kg: targetKg,
              reps: currentExercise.targetReps,
            })),
          ]
        : null;

  const slotAt = (k: number): { kg: number; reps: number; hold?: true } => {
    const fallback = { kg: targetKg, reps: currentExercise.targetReps };
    if (!setShape) return fallback;
    return shapeSlot(setShape, currentExercise.sets, k) ?? fallback;
  };

  const slotTarget = slotAt(currentSetIdx);
  const shapeKey = setShape ? setShape.map((x) => x.kg + 'x' + x.reps).join(',') : '';
  const currentEngineKey = currentExercise.engineName ?? currentExercise.name;

  // Next active (non-dropped, sets remaining) slot index after safeExIdx.
  const nextActiveIdx = useMemo(() => {
    if (!exercises) return -1;
    for (let i = safeExIdx + 1; i < exercises.length; i++) {
      const ex = exercises[i];
      if (!ex || droppedExercises[i]) continue;
      if ((history[i]?.length ?? 0) < ex.sets) return i;
    }
    return -1;
  }, [exercises, safeExIdx, droppedExercises, history]);

  const isLastSetOfExercise = hasWorkout && currentSetIdx + 1 >= currentExercise.sets;
  const isLastExercise = hasWorkout && nextActiveIdx < 0;

  // Web parity (Codex audit 12-15): a restore / "Ocupat" / a rest that expired
  // while the app was dead / Back from the rating screen can leave the cursor on
  // a lift already done ("Set 4/3") — which let an extra set be logged. Move to
  // the next lift with work left, or to the rating when nothing is left.
  const cursorOnFinished =
    hasWorkout &&
    exercises !== null &&
    phase === 'logging' &&
    !!exercises[safeExIdx] &&
    (!!droppedExercises[safeExIdx] || (history[safeExIdx]?.length ?? 0) >= (exercises[safeExIdx]?.sets ?? 0));
  // Set when this screen itself routes to post-rpe (final set / skip) so the
  // effect below does not navigate a second time before the screen unmounts.
  const leavingToRatingRef = useRef(false);
  useEffect(() => {
    if (!cursorOnFinished || exercises === null || leavingToRatingRef.current) return;
    const open = (i: number): boolean =>
      !droppedExercises[i] && (history[i]?.length ?? 0) < (exercises[i]?.sets ?? 0);
    const idxs = exercises.map((_, i) => i);
    const order = idxs.filter((i) => i > safeExIdx).concat(idxs.filter((i) => i < safeExIdx));
    const to = order.find(open);
    if (to !== undefined) advanceExercise(to);
    else router.replace(gotoPath('post-rpe') as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursorOnFinished]);

  const [kgInput, setKgInput] = useState<number>(slotTarget.kg);
  const [repsInput, setRepsInput] = useState<number>(slotTarget.reps);
  const [durationInput, setDurationInput] = useState<number>(currentExercise.targetSec ?? 30);
  const [recKg, setRecKg] = useState<number>(slotTarget.kg);
  const [recReps, setRecReps] = useState<number>(slotTarget.reps);
  const [inputDirty, setInputDirty] = useState(false);
  // The kg field alone: writing down 3 reps instead of 10 says nothing about the next load,
  // so the next set still opens on the load the coach announces.
  const [kgDirty, setKgDirty] = useState(false);

  // Seed the rest from the persisted store (app killed / backgrounded / resumed
  // mid-rest) — web parity. pendingAdvance is seeded whenever the session is
  // resting, even when the rest already EXPIRED while the app was dead: an
  // inter-exercise rest must still advance, never fall back to logging an extra
  // set on the finished exercise.
  const [restCountdown, setRestCountdown] = useState<number>(() => {
    const s = useWorkoutStore.getState();
    if (s.phase !== 'rest' || s.restEndsAt == null) return 0;
    return Math.max(0, Math.ceil((s.restEndsAt - Date.now()) / 1000));
  });
  const [restInitialSec, setRestInitialSec] = useState<number>(() => {
    const s = useWorkoutStore.getState();
    return s.phase === 'rest' && s.restEndsAt != null ? s.restInitialSec : 0;
  });
  const pendingAdvanceRef = useRef<boolean>(
    useWorkoutStore.getState().phase === 'rest' ? useWorkoutStore.getState().pendingAdvance : false,
  );
  const nextActiveIdxRef = useRef<number>(nextActiveIdx);
  nextActiveIdxRef.current = nextActiveIdx;

  const [exitSheetOpen, setExitSheetOpen] = useState(false);
  const [aaModalOpen, setAaModalOpen] = useState(false);
  const [aaReason, setAaReason] = useState<AggressiveReason | null>(null);
  const [aaPendingRating, setAaPendingRating] = useState<SetRating | null>(null);
  const aaConfirmedRef = useRef<boolean>(false);
  const [anomalyResult, setAnomalyResult] = useState<SanityResult | null>(null);
  const [anomalyPendingRating, setAnomalyPendingRating] = useState<SetRating | null>(null);
  const [lastActivityAt, setLastActivityAt] = useState<number>(Date.now());
  const [inactivityPromptOpen, setInactivityPromptOpen] = useState(false);
  const [setLogged, setSetLogged] = useState(false);
  const [editing, setEditing] = useState(false);
  const [whyText, setWhyText] = useState<string | null>(null);
  const [adjustNotice, setAdjustNotice] = useState<string | null>(null);
  // kind 'pr' = a real record over valid history (confetti); 'calibration' = a
  // level-set over a cold-start seed / massive manual jump (calm, no PR anchor).
  const [prFlash, setPrFlash] = useState<{ exercise: string; deltaKg: number; kg?: number; kind: 'pr' | 'calibration' } | null>(null);
  // Stable: PrFlash restarts its auto-dismiss timer whenever onClose changes, and
  // the rest countdown re-renders this screen every second right after a PR set.
  const closePrFlash = useCallback((): void => setPrFlash(null), []);
  const [demoOpen, setDemoOpen] = useState(false);

  useEffect(() => {
    setDemoOpen(false);
    setEditingSet(null);
  }, [safeExIdx]);

  // Init session on mount unless a genuinely-live session continues (web parity):
  // a returning user is 'finished' (prior lastSession) and a lingering pause is
  // 'paused' — starting only on 'idle' left sessionStart null, so no set was ever
  // persisted to the engine logs (web fix 981c48e4).
  useEffect(() => {
    const mountMode = getCurrentMode({
      phase,
      sessionStart,
      pausedSnapshot,
      lastSession,
      exIdx,
    });
    if (mountMode.kind === 'idle' || mountMode.kind === 'finished' || mountMode.kind === 'paused') {
      startSession(Date.now());
      markAthleteWidgetActive();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Android hardware back button -> open ExitConfirmSheet instead of accidental pop.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (exitSheetOpen) {
        setExitSheetOpen(false);
        return true;
      }
      setExitSheetOpen(true);
      return true;
    });
    return () => sub.remove();
  }, [exitSheetOpen]);

  // `next` moves the phase in the same store write (each write persists the whole
  // store, ~0.2 MB on the founder's account).
  const clearRestState = useCallback((next?: WorkoutPhase): void => {
    setRestState({ restEndsAt: null, restInitialSec: 0, pendingAdvance: false, ...(next ? { phase: next } : {}) });
  }, [setRestState]);

  // Rest over → the next-exercise reveal. The advance itself is driven by the
  // PERSISTED phase below (web parity), never a fire-and-forget timer: an app
  // killed inside the 1.5 s splash used to come back stuck on it for good.
  const runTransitionToNext = useCallback((): void => {
    pendingAdvanceRef.current = false;
    clearRestState('transition');
  }, [clearRestState]);

  useEffect(() => {
    if (phase !== 'transition') return undefined;
    const id = setTimeout(() => {
      // Land on the next slot with REAL work (skips done / dropped slots). With
      // none left (-1) the store steps past the end and cursorOnFinished routes
      // to post-rpe.
      advanceExercise(nextActiveIdxRef.current);
    }, 1500);
    return () => clearTimeout(id);
  }, [phase, advanceExercise]);

  // Wall-clock rest countdown (§D175 — immune to OS background timer throttling).
  // Each tick reads the absolute end; a return to the foreground ticks at once.
  useEffect(() => {
    if (phase !== 'rest') return undefined;
    // Re-hydrate once from the store (a remount mid-rest may have raced the seed).
    const s = useWorkoutStore.getState();
    if (s.restEndsAt != null) {
      pendingAdvanceRef.current = s.pendingAdvance;
      if (s.restInitialSec > 0) setRestInitialSec(s.restInitialSec);
    }
    // The OS alert follows the persisted end: a fresh rest, a resume of a paused
    // session or a relaunch mid-rest all (re)arm it for the time left (one fixed
    // alert id, so a relaunch never leaves a duplicate).
    rescheduleRestFromStore(s);
    let resolved = false;
    const tick = (): void => {
      if (resolved) return;
      const endsAt = useWorkoutStore.getState().restEndsAt;
      // No absolute end (legacy persisted rest) → nothing to wait for.
      const left = endsAt != null ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) : 0;
      setRestCountdown(left);
      if (left <= 0 && editingSetRef.current === null) {
        resolved = true;
        clearInterval(interval);
        if (pendingAdvanceRef.current) runTransitionToNext();
        else clearRestState('logging');
      }
    };
    const interval = setInterval(tick, 1000);
    // A rest already over (restSec 0, or expired while the app was away) resolves
    // now instead of a second later.
    tick();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [phase, runTransitionToNext, clearRestState]);

  useKeepAwake();

  // Leaving the screen ends the rest alert only when the session is no longer
  // resting (finished / paused / discarded). A detour mid-rest (pain screen)
  // keeps the OS alert — the rest is still running.
  useEffect(() => {
    return () => {
      const s = useWorkoutStore.getState();
      if (s.phase !== 'rest' || s.sessionStart === null) void cancelRestEndNotification();
      if (s.sessionStart === null) buzzHoldTargetIn(null);
    };
  }, []);

  // Reset kg/reps when the exercise changes (web parity). A remount mid-rest (app
  // killed / pain screen / resume) picks up the engine's in-session correction for
  // THIS set (liveRec, saved after the last rated set) instead of the planned slot.
  useEffect(() => {
    const st = useWorkoutStore.getState();
    const live = recFor(st, safeExIdx, currentEngineKey, currentSetIdx, slotTarget.kg);
    const seed = live ? { kg: live.kg, reps: live.reps } : slotTarget;
    setKgInput(seed.kg);
    setRepsInput(seed.reps);
    setDurationInput(currentExercise.targetSec ?? 30);
    setRecKg(seed.kg);
    setRecReps(seed.reps);
    setAdjustNotice(live?.msg ?? null);
    // slotTarget reads the set index at the exercise change only; the post-log
    // handler moves each next set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeExIdx, currentExercise.id, targetKg, currentExercise.targetReps, currentExercise.targetSec, shapeKey]);

  // Each new set begins at the pre-log target. Keyed on the lift identity too: a
  // defer keeps the slot index but brings another lift in.
  useEffect(() => {
    setSetLogged(false);
    setEditing(false);
    setInputDirty(false);
    setKgDirty(false);
  }, [safeExIdx, currentSetIdx, currentExercise.id]);

  // A lift measured in seconds: the clock fills them in.
  const holdTimer = useHoldTimer({
    sessionStart,
    ex: !hasWorkout ? undefined : isMetricExercise ? currentExercise.engineName ?? currentExercise.name : null,
    setIdx: currentSetIdx,
    targetSec: currentExercise.targetSec ?? 30,
    onHeld: (seconds) => {
      setInputDirty(true);
      setDurationInput(seconds);
    },
    buzz: buzzHoldTarget,
    buzzIn: buzzHoldTargetIn,
  });
  // Typed but not logged: the numbers are still there after the app is killed.
  const dropTypedSet = useTypedSet({
    sessionStart,
    ex: hasWorkout ? currentExercise.engineName ?? currentExercise.name : null,
    setIdx: currentSetIdx,
    seededBy: `${safeExIdx}|${currentExercise.id}|${targetKg}|${currentExercise.targetReps}|${currentExercise.targetSec}|${shapeKey}`,
    typed: { kg: kgInput, reps: repsInput, durationSec: durationInput, kgDirty },
    dirty: inputDirty,
    show: (typed) => {
      setKgInput(typed.kg);
      setRepsInput(typed.reps);
      setDurationInput(typed.durationSec);
      setInputDirty(true);
      setKgDirty(typed.kgDirty);
    },
  });

  useEffect(() => {
    const interval = setInterval(() => {
      const idleMin = (Date.now() - lastActivityAt) / 60_000;
      if (idleMin > INACTIVITY_THRESHOLD_MIN) {
        setInactivityPromptOpen(true);
      }
    }, INACTIVITY_CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [lastActivityAt]);

  const bumpActivity = useCallback((): void => {
    setLastActivityAt(Date.now());
    setInactivityPromptOpen(false);
  }, []);

  const liveVolumeKg = Object.values(history).reduce(
    (acc, sets) => acc + sets.reduce((s, set) => s + loadOf(set.engineName ?? set.exerciseName, set.kg) * set.reps, 0),
    0,
  );
  const liveVolumeDisplay = useCountUp(Math.round(liveVolumeKg));

  const perHandLoad =
    !currentExercise.isBodyweight && isPerHandLoad(currentExercise.engineName ?? currentExercise.name);

  const plateHint: string | null = useMemo(() => {
    if (!hasWorkout || currentExercise.isBodyweight || isMetricExercise) return null;
    const key = currentExercise.engineName ?? currentExercise.name;
    const meta = getExerciseMetadata(key) as { equipment_type?: string } | null;
    if (meta?.equipment_type !== 'barbell') return null;
    const breakdown = platesPerSide(kgInput) as { exact?: boolean; barKg?: number; perSide?: number[] } | null;
    if (!breakdown || !breakdown.exact || !Array.isArray(breakdown.perSide)) return null;
    if (breakdown.perSide.length === 0) {
      return t('workout.plateBarOnly', { bar: breakdown.barKg ?? 20 });
    }
    return t('workout.plateHint', {
      bar: breakdown.barKg ?? 20,
      plates: breakdown.perSide.join('+'),
    });
  }, [hasWorkout, currentExercise.isBodyweight, currentExercise.engineName, currentExercise.name, isMetricExercise, kgInput]);

  // D107 interaction log (web parity): exactly one `rec` event per set with the
  // recommendation SHOWN. On an exercise transition (index or swap-in-place) the
  // synced slot target is the truth; within an exercise recKg (autoreg) is.
  const recEmitRef = useRef<{ identity: string; sig: string }>({ identity: '', sig: '' });
  // Set when the in-session adjustment produced the next set's rec; consumed on emit.
  const recFromInSessionRef = useRef(false);
  useEffect(() => {
    if (!hasWorkout) return;
    const identity = `${safeExIdx}:${currentEngineKey}`;
    const isTransition = identity !== recEmitRef.current.identity;
    const shownKg = isTransition ? slotTarget.kg : recKg;
    const shownReps = isTransition ? slotTarget.reps : recReps;
    const sig = `${identity}:${currentSetIdx}:${shownKg}:${shownReps}`;
    if (sig === recEmitRef.current.sig) return;
    recEmitRef.current = { identity, sig };
    let source: 'coldstart' | 'history' | 'in_session_adjustment' = 'history';
    try {
      if (!currentExercise.isBodyweight && currentExercise.name !== '') {
        source = DP.getState(currentEngineKey).lastW === 0 ? 'coldstart' : 'history';
      }
    } catch {
      /* capture must never break the screen */
    }
    if (recFromInSessionRef.current && !isTransition) source = 'in_session_adjustment';
    recFromInSessionRef.current = false;
    debugLog.event(
      'rec',
      { exercise: currentExercise.name, setIdx: currentSetIdx + 1, recKg: shownKg, recReps: shownReps, source },
      { route: '/app/antrenor/workout', exercise: currentExercise.name, setIdx: currentSetIdx + 1, shownKg, shownReps },
      sessionStart ?? undefined,
      currentEngineKey,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeExIdx, currentEngineKey, currentSetIdx, recKg, recReps]);

  // 0 reps on a weighted lift (dp_zero_reps_v1): the same set again, lighter, at once.
  const openEasierRef = useRef<() => void>(() => {});
  const zeroTry = useZeroTry({
    engineKey: currentEngineKey,
    weighted: currentExercise.isBodyweight !== true && !isMetricExercise,
    setKey: `${safeExIdx}:${currentSetIdx}:${currentExercise.id}`,
    kg: kgInput,
    reps: repsInput,
    recKg,
    recReps,
    firstSet: currentSetIdx === 0,
    openEasier: () => openEasierRef.current(),
    show: (kg, reps, msg) => {
      setRecKg(kg);
      setKgInput(kg);
      setRepsInput(reps);
      setKgDirty(false);
      setAdjustNotice(msg);
      setSetLogged(false);
      setEditing(false);
      if (sessionStart) {
        setLiveRec({ sessionStart, exIdx: safeExIdx, ex: currentEngineKey, setIdx: currentSetIdx, base: slotAt(currentSetIdx).kg, kg, reps, msg });
      }
    },
  });

  function enterRest(sec: number, pendingAdvance: boolean): void {
    pendingAdvanceRef.current = pendingAdvance;
    // restSec 0 = no rest (web parity): the rest ends as it starts and the tick
    // advances at once. Only a missing value falls back to 60 s.
    const safeSec = Number.isFinite(sec) ? Math.max(0, sec) : 60;
    setRestCountdown(safeSec);
    setRestInitialSec(safeSec);
    setRestState({
      restEndsAt: Date.now() + safeSec * 1000,
      restInitialSec: safeSec,
      pendingAdvance,
      phase: 'rest',
    });
  }

  // "Set 2 salvat · Anuleaza": the whole step back, for the 8 seconds after a set.
  const doubleTap = useDoubleTap();
  const logUndoable = useUndoSet({
    exercises,
    form: { kg: kgInput, reps: repsInput, durationSec: durationInput, recKg, recReps, inputDirty, kgDirty, setLogged, editing, notice: adjustNotice },
    show: (form) => {
      const s = useWorkoutStore.getState();
      pendingAdvanceRef.current = s.pendingAdvance;
      setRestCountdown(s.restEndsAt === null ? 0 : Math.max(0, Math.ceil((s.restEndsAt - Date.now()) / 1000)));
      setRestInitialSec(s.restInitialSec);
      setPrFlash(null);
      setEditingSet(null);
      setKgInput(form.kg);
      setRepsInput(form.reps);
      setDurationInput(form.durationSec);
      setRecKg(form.recKg);
      setRecReps(form.recReps);
      setInputDirty(form.inputDirty);
      setKgDirty(form.kgDirty);
      setSetLogged(form.setLogged);
      setEditing(form.editing);
      setAdjustNotice(form.notice);
      const identity = `${safeExIdx}:${currentEngineKey}`;
      recEmitRef.current = { identity, sig: `${identity}:${currentSetIdx}:${form.recKg}:${form.recReps}` };
      leavingToRatingRef.current = false;
    },
    toWorkout: () => router.replace(gotoPath('workout') as never),
  });

  function performLogSet(rating: SetRating, userConfirmed = false): void {
    logUndoable(currentSetIdx + 1, () => writeSet(rating, userConfirmed));
  }

  /** The recommendation for set `setIdx`, on the screen and kept for a remount. */
  function showNext(setIdx: number, next: NextSet): void {
    if (next.corrected) recFromInSessionRef.current = true;
    setRecKg(next.kg);
    setRecReps(next.reps);
    // A load he typed himself stays.
    if (!kgDirty && next.loadNamed) setKgInput(next.kg);
    // The reps always open on the target shown: the count he typed for the LAST set is not
    // the next one's (2026-12-20: target 9, the field still held 11, 11 got logged).
    setRepsInput(next.reps);
    setAdjustNotice(next.msg);
    if (sessionStart) {
      setLiveRec({ sessionStart, exIdx: safeExIdx, ex: currentEngineKey, setIdx, base: next.base, kg: next.kg, reps: next.reps, msg: next.msg });
    }
  }

  function writeSet(rating: SetRating, userConfirmed: boolean): void {
    dropTypedSet();
    // Web parity (Workout.tsx performLogSet): the SAME entry shape reaches
    // history → PostRpe → the durable engine `logs` row. Bodyweight: kgInput is
    // the ADDED load; the logged `kg` is the EFFECTIVE load (bodyweight x
    // fraction + added) so PR / volume / DP read the real training load.
    const engineKey = currentEngineKey;
    const effKg = currentExercise.isBodyweight
      ? Math.max(
          0,
          Math.round(
            ((Number(getCurrentWeightKg()) > 0
              ? Number(getCurrentWeightKg()) * (currentExercise.bwFraction ?? 0)
              : 0) +
              (Number.isFinite(kgInput) ? kgInput : 0)) *
              2,
          ) / 2,
        )
      : kgInput;

    const wasManualOverride = (currentExercise.isBodyweight === true && inputDirty)
      || differsFromRec(engineKey, effKg, currentExercise.isBodyweight ? 0 : recKg, repsInput, recReps);

    // CALIBRATION set: a benchmark over a cold-start rec or a massive manual jump
    // (>= 1.5x rec) is a level-set, not a record. Rides into the durable logs row
    // so prEngine keeps it out of prevBest.
    let setIsCalibration = false;
    if (!currentExercise.isBodyweight) {
      try {
        const coldStartNow = DP.getState(engineKey).lastW === 0;
        const massiveJump = recKg > 0 && effKg >= recKg * 1.5;
        setIsCalibration = coldStartNow || massiveJump;
      } catch {
        /* never break logging */
      }
    }

    logSet(safeExIdx, {
      kg: effKg,
      reps: repsInput,
      rating,
      ...(setIsCalibration ? { calibration: true } : {}),
      ...(userConfirmed ? { confirmed: true } : {}),
      ...(!currentExercise.isBodyweight && recKg > 0 && isEnabled('dp_refused_rungs_v1') ? { recKg, recReps } : {}),
      // Engine identity captured at log time — the logs writeback keys on it.
      engineName: engineKey,
      exerciseName: currentExercise.name,
      ...(currentExercise.isBodyweight ? { addedKg: kgInput } : {}),
      ...(isMetricExercise ? { durationSec: durationInput } : {}),
    });

    debugLog.event(
      'log',
      {
        exercise: currentExercise.name,
        setIdx: currentSetIdx + 1,
        prescribedKg: recKg,
        prescribedReps: recReps,
        recKg,
        recReps,
        enteredKg: effKg,
        enteredReps: repsInput,
        rating,
        deltaKg: effKg - recKg,
        deltaReps: repsInput - recReps,
        wasManualOverride,
        deloadBand: engineIntensityMod,
        kg: effKg,
        reps: repsInput,
      },
      { route: '/app/antrenor/workout', exercise: currentExercise.name, setIdx: currentSetIdx + 1, shownKg: recKg, shownReps: recReps },
      sessionStart ?? undefined,
      engineKey,
    );

    // PR detection against today's sets (plus sets kept from a swapped-away slot
    // of the SAME lift) AND every prior session's logs — against today alone
    // almost every session "beat" its own warm-up (false PR banner).
    type PriorLog = { ex?: string; w?: number; reps?: string | number; baseline?: boolean; calibration?: boolean };
    const exerciseHistory = [
      ...[
        ...(history[safeExIdx] ?? []),
        ...Object.entries(history)
          .filter(([k]) => Number(k) >= RETIRED_SLOT_BASE)
          .flatMap(([, sets]) => sets.filter((h) => h.engineName === engineKey)),
      ].map((h) => ({
        ex: engineKey,
        w: h.kg,
        reps: h.reps,
        ...(h.calibration ? { calibration: true } : {}),
      })),
      // Read-only (filter + map into new rows): the shared parse, not the whole log per set.
      ...((DB.getShared ? DB.getShared<PriorLog[]>('logs') : DB.get<PriorLog[]>('logs')) ?? [])
        .filter((l) => l?.ex === engineKey)
        .map((l) => ({
          ex: engineKey,
          w: Number(l.w),
          reps: Number(l.reps),
          ...(l.baseline ? { baseline: true } : {}),
          ...(l.calibration ? { calibration: true } : {}),
        })),
    ];
    const delta = getPRDelta(engineKey, { w: effKg, reps: repsInput }, exerciseHistory);
    if (delta) {
      if (setIsCalibration) {
        // Calibration reper, not a record — no PR-wall anchor, no confetti.
        if (delta.deltaKg > 0) {
          setPrFlash({ exercise: currentExercise.name, deltaKg: delta.deltaKg, kind: 'calibration' });
        }
      } else {
        markPRHit({
          exercise: currentExercise.name,
          deltaKg: delta.deltaKg,
          kg: delta.kg,
          type: delta.type,
          deltaPct: delta.deltaPct,
          oneRMEstimate: delta.oneRMEstimate,
        });
        // A reps / volume record has no kg gain (deltaKg <= 0) but is badged all the same:
        // the flash and its skin scene follow the badge (pr_flash_any_type_v1).
        if (delta.deltaKg > 0 || isEnabled('pr_flash_any_type_v1')) {
          setPrFlash({ exercise: currentExercise.name, deltaKg: delta.deltaKg, kg: delta.kg, kind: 'pr' });
        }
      }
    }

    // In-session autoregulation (DP.checkInSessionAdjust) + the set shape — only
    // when a next set of the same exercise follows; loaded reps sets only.
    // A bodyweight move has no stack to step: its reps follow the set (dp_bodyweight_next_set_v1).
    const isBw = currentExercise.isBodyweight === true;
    if (!isLastSetOfExercise && !isMetricExercise && (!isBw || isEnabled('dp_bodyweight_next_set_v1'))) {
      showNext(currentSetIdx + 1, nextAfterSet({
        exercise: currentExercise,
        setIdx: currentSetIdx,
        rated: [...(history[safeExIdx] ?? []), { reps: repsInput, rating }],
        recKg, recReps, kg: kgInput, effKg, wasManualOverride, userConfirmed,
        slotAt, shaped: setShape !== null, plainDay: intensityMod === 'normal', sessionStart,
      }));
    }

    if (isLastSetOfExercise) {
      if (isLastExercise) {
        clearRestState();
        leavingToRatingRef.current = true;
        router.push(gotoPath('post-rpe') as never);
        return;
      }
      enterRest(currentExercise.restSec, true);
      return;
    }
    enterRest(currentExercise.restSec, false);
  }

  function proceedAfterAnomaly(rating: SetRating, userConfirmed = false): void {
    aaConfirmedRef.current = userConfirmed;
    if (isMetricExercise) {
      performLogSet(rating, userConfirmed);
      return;
    }
    // On an assisted lift more kg is more help, so there is no overload to slow down.
    if (!(isLastSetOfExercise && isLastExercise) && !isAssisted(currentExercise.engineName ?? currentExercise.name)) {
      const samples = (history[safeExIdx] ?? []).map((h) => ({
        kg: h.kg,
        reps: h.reps,
        timestamp: h.timestamp ?? 0,
      }));
      const signals = getEngineSignals();
      const thresholds = deriveThresholds({
        vitalityScore: signals.vitalityScore,
        adherenceScore: signals.adherenceScore,
      });
      const check = detectAggressiveLoad(
        samples,
        { kg: kgInput, reps: repsInput, timestamp: Date.now() },
        thresholds,
        recKg,
        recReps,
      );
      if (check.trigger && check.reason) {
        setAaReason(check.reason);
        setAaPendingRating(rating);
        setAaModalOpen(true);
        return;
      }
    }
    performLogSet(rating, userConfirmed);
  }

  function handleLogSet(rating: SetRating): void {
    if (doubleTap.second()) return;
    bumpActivity();
    // The rating buttons stay live while the edited kg / reps show an error: 0 reps (or 0 kg
    // on a loaded lift) is not a set (audit 12-21). The fields show why.
    if (!isMetricExercise && (!(repsInput >= 1) || (!currentExercise.isBodyweight && !(kgInput > 0)))) return;
    if (isMetricExercise) {
      proceedAfterAnomaly(rating);
      return;
    }
    const engineKeyForGuard = currentExercise.engineName ?? currentExercise.name;
    const priorLogs = DP.getLogs(engineKeyForGuard, 1) as Array<{ w?: number }>;
    const sanity = sanityCheckSet({
      ex: engineKeyForGuard,
      w: currentExercise.isBodyweight ? 0 : kgInput,
      reps: repsInput,
      lastLoggedW: priorLogs[0]?.w ?? null,
      ownLoads: ownLoadsForGuard(engineKeyForGuard),
      maxKg: (DP.MAX_KG as Record<string, number>)[engineKeyForGuard] ?? null,
      bwKg: Number(getCurrentWeightKg()) || null,
      sex: 'm',
    });
    if (!sanity.ok) {
      setAnomalyResult(sanity);
      setAnomalyPendingRating(rating);
      return;
    }
    proceedAfterAnomaly(rating);
  }

  function handleAnomalyConfirm(): void {
    setAnomalyResult(null);
    if (anomalyPendingRating !== null) {
      const r = anomalyPendingRating;
      setAnomalyPendingRating(null);
      proceedAfterAnomaly(r, true);
    }
  }

  function handleAnomalyFix(suggested: number | null): void {
    const res = anomalyResult;
    setAnomalyResult(null);
    setAnomalyPendingRating(null);
    if (suggested == null || res == null) return;
    if (res.field === 'reps') setRepsInput(suggested);
    else setKgInput(suggested);
    setInputDirty(true);
    if (res.field !== 'reps') setKgDirty(true);
  }

  function handleAaForceContinue(): void {
    setAaModalOpen(false);
    if (aaPendingRating !== null) {
      performLogSet(aaPendingRating, aaConfirmedRef.current);
      setAaPendingRating(null);
      setAaReason(null);
    }
  }

  function handleAaAcknowledge(): void {
    setAaModalOpen(false);
    if (aaPendingRating !== null) {
      performLogSet(aaPendingRating, aaConfirmedRef.current);
      setAaPendingRating(null);
      setAaReason(null);
      const restNow = useWorkoutStore.getState();
      if (restNow.restEndsAt != null) {
        const extendedRest = currentExercise.restSec + 30;
        void scheduleRestEndNotification(extendedRest);
        setRestCountdown(extendedRest);
        setRestInitialSec(extendedRest);
        setRestState({
          restEndsAt: Date.now() + extendedRest * 1000,
          restInitialSec: extendedRest,
          pendingAdvance: restNow.pendingAdvance,
        });
      }
    }
  }

  function handleSkipRest(): void {
    bumpActivity();
    void cancelRestEndNotification();
    setRestCountdown(0);
    if (pendingAdvanceRef.current) {
      runTransitionToNext();
      return;
    }
    clearRestState('logging');
  }

  const advanceOrFinish = useCallback((): void => {
    void cancelRestEndNotification();
    if (isLastExercise) {
      leavingToRatingRef.current = true;
      router.push(gotoPath('post-rpe') as never);
      return;
    }
    advanceExercise(nextActiveIdxRef.current >= 0 ? nextActiveIdxRef.current : undefined);
  }, [isLastExercise, advanceExercise]);

  const handleSkipExercise = useCallback((): void => {
    bumpActivity();
    // During the rest between exercises the card already shows the NEXT one: that is the
    // exercise being skipped, not the one just finished (audit 12-21).
    const nextIdx = !exercises || useWorkoutStore.getState().phase !== 'rest' ? -1
      : pendingAdvanceRef.current ? nextActiveIdxRef.current
      : currentSetIdx === 0 ? safeExIdx : -1;
    const skipped = exercises?.[nextIdx] ?? currentExercise;
    debugLog.event(
      'skip',
      { from: skipped.name },
      undefined,
      sessionStart ?? undefined,
      skipped.engineName ?? skipped.name,
    );
    recordExerciseSkip(skipped.engineName ?? skipped.name);
    if (exercises && nextIdx >= 0) {
      let after = -1;
      for (let i = nextIdx + 1; i < exercises.length; i++) {
        if (!exercises[i] || droppedExercises[i]) continue;
        if ((history[i]?.length ?? 0) < exercises[i]!.sets) { after = i; break; }
      }
      pendingAdvanceRef.current = false;
      if (after < 0) {
        void cancelRestEndNotification();
        clearRestState();
        leavingToRatingRef.current = true;
        router.push(gotoPath('post-rpe') as never);
        return;
      }
      // He still needs the rest: it goes on, for the exercise after the skipped one.
      advanceExercise(after, true);
      return;
    }
    advanceOrFinish();
  }, [bumpActivity, advanceOrFinish, currentExercise, currentSetIdx, safeExIdx, sessionStart, exercises, droppedExercises, history, clearRestState, advanceExercise]);

  const navAdapter = useCallback((to: string | number): void => {
    if (typeof to === 'string') {
      router.push(to as never);
    } else if (to === -1) {
      router.back();
    }
  }, []);

  const {
    missingConfirmOpen,
    pickSheet,
    handleOcupat,
    deferCurrentForPartner,
    handleNuVreau: handleRefusalSwap,
    handleEasier,
    handlePickRow,
    handleDropExercise,
    handleClosePick,
    handleOpenMissingConfirm,
    handleCancelMissing,
    handleConfirmMissing,
    permanentPrompt,
    backToOriginal,
    handleBackToOriginal,
    handleConfirmPermanent,
    handleCancelPermanent,
  } = useWorkoutSwap({
    exercises,
    safeExIdx,
    currentExercise,
    refusalTriedByEx,
    markRefusalTried,
    swapExercise,
    dropExercise,
    deferExercise,
    setExercises,
    currentSetIdx,
    bumpActivity,
    advanceOrFinish,
    navigate: navAdapter as never,
    onBusyDeferred: handleBusyDeferred,
  });
  openEasierRef.current = handleEasier;
  const coachNotice = adjustNotice ?? zeroTry.stuckNote;
  // Before the first set of a lift he never logged. Another line up means it is skipped.
  const liftKey = currentExercise.engineName ?? currentExercise.name;
  const firstTimeHint =
    hasWorkout && currentSetIdx === 0 && intensityMod === 'normal' && coachNotice === null && currentMetricType === 'reps' &&
    !currentExercise.isBodyweight && mayGoOn(liftKey) && DP.getLogs(liftKey, 1, true).length === 0
      ? t('workout.adjust.firstTime')
      : null;

  const handleNuVreau = useCallback((): void => {
    bumpActivity();
    const prescribed = hasWorkout ? currentExercise.sets : 0;
    const mostlyDone =
      currentSetIdx >= Math.ceil(prescribed / 2) || currentSetIdx + 1 >= prescribed;
    if (currentSetIdx >= 1 && mostlyDone) {
      advanceOrFinish();
      toast.show({
        message: t('workout.swap.finishedEarly'),
        variant: 'success',
      });
      return;
    }
    handleRefusalSwap();
  }, [bumpActivity, currentSetIdx, hasWorkout, currentExercise.sets, advanceOrFinish, handleRefusalSwap]);

  const machineNote = useMachineNote(currentExercise.engineName ?? currentExercise.name);
  const finish = useFinishTime(exercises);
  const moveLoggedSet = useMoveSet({ exercises, slotAt, showNext, pendingAdvanceRef });
  const { sheet: lateSetSheet, openSheet: openLateSet } = useLateSet(exercises);
  const { sheet: timeLeftSheet, openSheet: openTimeLeft } = useTimeLeft({
    exercises,
    setExercises,
    safeExIdx,
    blocked: setLogged || editing,
    pendingAdvanceRef,
    onRestLeft: () => { void cancelRestEndNotification(); },
  });

  const handleRestoreExercise = useCallback(
    (slotIdx: number, name: string): void => {
      bumpActivity();
      restoreExercise(slotIdx);
      toast.show({ message: t('workout.swap.restored', { name }), variant: 'success' });
    },
    [bumpActivity, restoreExercise],
  );

  const deferredSlots = useMemo(
    () =>
      exercises === null
        ? []
        : Object.entries(deferredExercises)
            .map(([k, v]) => ({ slotIdx: Number(k), ...v }))
            .filter(({ slotIdx }) => {
              const ex = exercises[slotIdx];
              return (
                slotIdx > safeExIdx &&
                ex !== undefined &&
                !droppedExercises[slotIdx] &&
                (history[slotIdx]?.length ?? 0) < ex.sets
              );
            })
            .sort((a, b) => a.slotIdx - b.slotIdx),
    [deferredExercises, exercises, safeExIdx, droppedExercises, history],
  );

  const handleDoDeferredNow = useCallback(
    (slotIdx: number, name: string): void => {
      bumpActivity();
      const to = currentSetIdx === 0 ? safeExIdx : safeExIdx + 1;
      const pulled = exercises?.[slotIdx];
      if (pulled) withdrawBusy(pulled.engineName ?? pulled.name, { soon: true });
      if (pulled && isEnabled('live_order_sync_v1')) {
        const { engineName: en, of } = markNamesFor(pulled);
        setNowMarks((m) => [...m.filter((b) => Date.now() - b.at < BUSY_SYNC_MS), ownMark(en, { of })]);
      }
      if (to < slotIdx) {
        setExercises((prev) => {
          if (prev === null) return prev;
          const next = prev.slice();
          const [moved] = next.splice(slotIdx, 1);
          next.splice(to, 0, moved!);
          return next;
        });
        bringExerciseForward(slotIdx, to);
      }
      toast.show({
        message: t(to === safeExIdx ? 'workout.swap.deferredNowToast' : 'workout.swap.deferredNextToast', { name }),
        variant: 'success',
      });
    },
    [bumpActivity, currentSetIdx, safeExIdx, bringExerciseForward, exercises],
  );

  const liveTraining = useLiveTraining(
    hasWorkout
      ? {
          exName: currentExercise.name,
          engineName: currentExercise.engineName ?? currentExercise.name,
          of: currentExercise.liveOf,
          setIdx: currentSetIdx,
          sets: currentExercise.sets,
        }
      : null,
    {
      busy: busyMarks,
      onPartnerBusy: (who) => (setLogged || editing ? false : deferCurrentForPartner(who)),
      now: nowMarks,
      // live_order_sync_v1: a friend's busy / "Fa-l acum" on any exercise I have not started.
      onPartnerOrder: (who, kind, mark) =>
        followPartnerOrder(
          who, kind, mark,
          exercises === null ? null : { list: exercises, safeExIdx, history, dropped: droppedExercises },
          currentSetIdx, setLogged || editing,
          { deferCurrentForPartner, setExercises, deferExercise, bringExerciseForward },
        ),
      // live_leader_v1: the host's replacements reach the guests, never the other way.
      swaps: hostSwaps(exercises),
      onLeaderSwaps: (who, swaps) =>
        followLeaderSwaps(
          who, swaps,
          exercises === null ? null : { list: exercises, safeExIdx, history, dropped: droppedExercises },
          // Nor under an open sheet: its choice is about the exercise it was opened on.
          setLogged || editing || pickSheet.open || missingConfirmOpen,
          { setExercises, swapExercise },
        ),
    },
  );

  const liveSlotFor = useCallback(
    (engineName: string, of?: string): number =>
      exercises === null
        ? -1
        : exercises.findIndex(
            (e, i) =>
              i > safeExIdx &&
              (isEnabled('live_order_sync_v1') ? sameLiveExercise([engineName, of], e) : (e.engineName ?? e.name) === engineName) &&
              !droppedExercises[i] &&
              (history[i]?.length ?? 0) < e.sets,
          ),
    [exercises, safeExIdx, droppedExercises, history],
  );

  const handleFollowLive = useCallback(
    (engineName: string, name: string, of?: string): void => {
      const slot = liveSlotFor(engineName, of);
      if (slot > safeExIdx) handleDoDeferredNow(slot, exercises?.[slot]?.name ?? name);
    },
    [liveSlotFor, safeExIdx, handleDoDeferredNow, exercises],
  );

  const droppedSlots = useMemo(
    () =>
      Object.entries(droppedExercises)
        .map(([k, v]) => ({ slotIdx: Number(k), ...v }))
        .sort((a, b) => a.slotIdx - b.slotIdx),
    [droppedExercises],
  );

  function handleOpenWhy(): void {
    bumpActivity();
    if (isEnabled('dp_moat_why_v1')) {
      const reasonKey = whyForExercise(currentExercise, {
        metric: isMetricExercise,
        load: whyLoadFor(currentExercise, intensityMod, {
          pain: sessionContext?.painContext != null,
          userIntensity: sessionContext?.userIntensity,
        }, loadContext),
      });
      if (reasonKey !== null) {
        setWhyText(t(reasonKey, { exercise: currentExercise.name }));
        return;
      }
    }
    const sets = history[safeExIdx] ?? [];
    const lastWeightKg = sets.length > 0 ? sets[sets.length - 1]!.kg : null;
    const summary = getWhyExerciseSummary({
      name: currentExercise.name,
      recommendationKg: targetKg,
      lastWeightKg,
    });
    setWhyText(summary ?? t('why.unavailable'));
  }

  function startEditLoggedSet(idx: number): void {
    const entry = history[safeExIdx]?.[idx];
    if (!entry) return;
    setEditingSet(idx);
    setEditSetKg(String(entry.kg));
    setEditSetReps(String(entry.reps));
    setEditSetRating(entry.rating);
    setEditSetError(null);
  }

  function saveEditLoggedSet(): void {
    if (editingSet === null) return;
    const entry = history[safeExIdx]?.[editingSet];
    if (entry) {
      const edit = readSetEdit(editSetKg, editSetReps, { exercise: currentEngineKey, loggedKg: entry.kg, loggedReps: entry.reps }, editSetError);
      if (edit.error !== undefined) {
        setEditSetError(edit.error);
        return;
      }
      if (edit.kg !== entry.kg || edit.reps !== entry.reps || editSetRating !== entry.rating) {
        editSessionSet(safeExIdx, editingSet, { ...edit, rating: editSetRating });
        const logged = useWorkoutStore.getState().history[safeExIdx] ?? [];
        const next = nextAfterEdit({
          exercise: currentExercise, logged, setIdx: editingSet,
          slotAt, shaped: setShape !== null, plainDay: intensityMod === 'normal', sessionStart, userConfirmed: editSetError !== null,
        });
        if (next) showNext(logged.length, next);
      }
    }
    setEditingSet(null);
  }

  // Seconds and bodyweight sets have nothing to correct inline: the card only deletes.
  const editableInline = editingSet !== null && !isMetricExercise && !currentExercise.isBodyweight && !history[safeExIdx]?.[editingSet]?.durationSec;
  // The set leaves the session: the ones after it move up and the target follows.
  function deleteLoggedSet(): void {
    const logged = history[safeExIdx] ?? [];
    if (editingSet === null || !logged[editingSet]) return;
    const next = targetAfterDelete(editingSet, logged, slotAt, { kg: recKg, reps: recReps });
    deleteSessionSet(safeExIdx, editingSet);
    if (next.kg !== recKg || next.reps !== recReps || editingSet === logged.length - 1) {
      setRecKg(next.kg);
      setRecReps(next.reps);
      if (!currentExercise.isBodyweight) setKgInput(next.kg);
      setRepsInput(next.reps);
      setAdjustNotice(null);
    }
    const setIdx = logged.length - 1;
    if (sessionStart) {
      setLiveRec({ sessionStart, exIdx: safeExIdx, ex: currentEngineKey, setIdx, base: slotAt(setIdx).kg, ...next, msg: null });
    }
    // The last set of the lift gone during the rest after it: the lift is not finished.
    if (phase === 'rest' && pendingAdvanceRef.current) {
      const s = useWorkoutStore.getState();
      pendingAdvanceRef.current = false;
      setRestState({ restEndsAt: s.restEndsAt, restInitialSec: s.restInitialSec, pendingAdvance: false });
    }
    setEditingSet(null);
  }

  const handleExit = useCallback(
    (action: 'continue' | 'pause' | 'discard' | 'finish-early'): void => {
      if (action === 'continue') {
        setExitSheetOpen(false);
        return;
      }
      setExitSheetOpen(false);
      void cancelRestEndNotification();
      if (action === 'pause') {
        pauseSession(workoutTitle);
        scheduleAthleteWidgetRefresh();
        leaveSessionToHub();
        return;
      }
      if (action === 'finish-early') {
        router.push(gotoPath('finish-early-confirm') as never);
        return;
      }
      const live = useWorkoutStore.getState().liveSession;
      if (live) {
        noteLeft(live);
        void endLive(live, {
          exName: '',
          engineName: '',
          setIdx: 0,
          sets: 0,
          restEndsAt: null,
          joinedAt: live.startedAt,
        });
      }
      discardSession();
      scheduleAthleteWidgetRefresh();
      leaveSessionToHub();
    },
    [pauseSession, workoutTitle, discardSession],
  );

  const handleOpenExitSheet = useCallback((): void => setExitSheetOpen(true), []);
  const handleGoPain = useCallback(
    (): void =>
      router.push({
        pathname: gotoPath('pain-button'),
        params: {
          from: 'workout',
          activeExercise: currentExercise.engineName ?? currentExercise.name,
        },
      } as never),
    [currentExercise.engineName, currentExercise.name],
  );
  const handleGoFinishEarly = useCallback((): void => {
    // Finishing from mid-rest: the rest alert must not buzz on the rating screen.
    void cancelRestEndNotification();
    router.push(gotoPath('finish-early-confirm') as never);
  }, []);
  const handleCancelSession = useCallback((): void => handleExit('discard'), [handleExit]);

  if (exercises === null) {
    return (
      <View
        testID="workout"
        accessibilityValue={{ text: 'loading' }}
        style={{ flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: 'transparent' }}
      >
        <ActivityIndicator size="small" color={colors.brick} />
        <Text testID="workout-loading" style={{ fontSize: 14, color: colors.ink2, textAlign: 'center' }}>
          {t('workout.loading')}
        </Text>
      </View>
    );
  }

  if (!hasWorkout) {
    return (
      <View
        testID="workout"
        accessibilityValue={{ text: 'empty' }}
        style={{ flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' }}
      >
        <Text className="font-display" style={{ fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginBottom: 8, textAlign: 'center' }}>
          {t('workout.empty.title')}
        </Text>
        <Text testID="workout-empty-body" style={{ fontSize: 14, color: colors.ink2, marginBottom: 24, textAlign: 'center' }}>
          {t('workout.empty.body')}
        </Text>
        <PulseButton
          testID="workout-empty-back"
          label={t('workout.empty.backCta')}
          onPress={leaveSessionToHub}
        />
      </View>
    );
  }

  const nextExercise = nextActiveIdx >= 0 ? exercises[nextActiveIdx] : undefined;

  const nextOpener = ((): { kg: number; reps: number } | null => {
    if (!nextExercise || nextExercise.isBodyweight || intensityMod === 'minus' || intensityMod === 'plus') return null;
    const shape: ReadonlyArray<{ kg: number; reps: number }> | null =
      Array.isArray(nextExercise.setTargets) && nextExercise.setTargets.length >= 2
        ? nextExercise.setTargets
        : typeof nextExercise.openKg === 'number' &&
            nextExercise.openKg > 0 &&
            nextExercise.openKg < nextExercise.targetKg
          ? [
              { kg: nextExercise.openKg, reps: nextExercise.openReps ?? nextExercise.targetReps },
              ...Array.from({ length: Math.max(1, nextExercise.sets - 1) }, () => ({
                kg: nextExercise.targetKg,
                reps: nextExercise.targetReps,
              })),
            ]
          : null;
    if (!shape) return null;
    return shapeSlot(shape, nextExercise.sets, history[nextActiveIdx]?.length ?? 0) ?? null;
  })();

  const nextExerciseOpenKg = nextExercise
    ? intensityMod === 'normal'
      ? nextOpener?.kg ?? nextExercise.targetKg
      : scaledTargetKg(nextExercise, intensityMod, loadContext)
    : undefined;
  const nextExercisePerHand =
    !!nextExercise && !nextExercise.isBodyweight && isPerHandLoad(nextExercise.engineName ?? nextExercise.name);

  const position = sessionPosition(exercises, safeExIdx);
  const setsTotal =
    exercises.reduce((acc, ex, i) => acc + Math.max(ex.sets, history[i]?.length ?? 0), 0) +
    Object.entries(history).reduce(
      (acc, [k, sets]) => (Number(k) >= RETIRED_SLOT_BASE ? acc + sets.length : acc),
      0,
    );
  const loggedSoFar = Object.values(history).reduce((acc, sets) => acc + sets.length, 0);
  const isMidSet = phase === 'logging' || phase === 'idle' || phase === 'rating';
  const setsDone = Math.min(setsTotal, loggedSoFar + (isMidSet ? 1 : 0));

  const showLogZone = phase === 'logging' || phase === 'idle' || phase === 'rating';
  // The lift he was resting for was skipped: the rest now leads to this one.
  const restForUnstarted = phase === 'rest' && !pendingAdvanceRef.current && currentSetIdx === 0;
  const setEditor = editingSet !== null && (
      <WorkoutCard
        tight
        testID="edit-logged-set"
        style={{ padding: 12, marginBottom: 14, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}
        outerStyle={{ marginBottom: 14 }}
        padding={12}
        innerStyle={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}
      >
        {editableInline && (<>
        <Text className="font-mono" style={{ fontSize: 12, color: colors.ink2 }}>
          {t('workout.editSet.title', { n: editingSet + 1 })}
        </Text>
        <TextInput
          testID="edit-logged-set-kg"
          value={editSetKg}
          onChangeText={(v) => { setEditSetKg(v); setEditSetError(null); }}
          keyboardType="decimal-pad"
          accessibilityLabel={t('workout.editSet.kgAria')}
          style={{
            width: 62,
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            backgroundColor: colors.paper,
            color: colors.ink,
            fontSize: 13,
            textAlign: 'center',
          }}
        />
        <Text style={{ fontSize: 12, color: colors.ink3 }}>{t('common.kg')}</Text>
        <TextInput
          testID="edit-logged-set-reps"
          value={editSetReps}
          onChangeText={(v) => { setEditSetReps(v); setEditSetError(null); }}
          keyboardType="number-pad"
          accessibilityLabel={t('workout.editSet.repsAria')}
          style={{
            width: 52,
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            backgroundColor: colors.paper,
            color: colors.ink,
            fontSize: 13,
            textAlign: 'center',
          }}
        />
        <Text style={{ fontSize: 12, color: colors.ink3 }}>{t('common.reps')}</Text>
        <PressScale
          testID="edit-logged-set-save"
          accessibilityRole="button"
          onPress={saveEditLoggedSet}
          hitSlop={EDIT_SLOP}
          style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.brick }}
        >
          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.onBrick }}>
            {t('workout.editSet.save')}
          </Text>
        </PressScale>
        <PressScale
          testID="edit-logged-set-cancel"
          accessibilityRole="button"
          onPress={() => setEditingSet(null)}
          hitSlop={EDIT_SLOP}
          style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.line }}
        >
          <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('workout.editSet.cancel')}</Text>
        </PressScale>
        <View style={{ width: '100%', flexDirection: 'row', gap: 8 }}>
          {(['usor', 'potrivit', 'greu'] as const).map((r) => {
            const on = editSetRating === r;
            return (
              <PressScale
                key={r}
                testID={`edit-logged-set-rating-${r}`}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${t('istoric.detail.edit.ratingAria')}: ${t(`setRating.options.${r}`)}`}
                onPress={() => setEditSetRating(r)}
                style={{ flex: 1, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: on ? colors.brick : colors.line, backgroundColor: on ? withAlpha(colors.brick, 0.18) : colors.paper, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ fontSize: 14, fontWeight: on ? '700' : '500', color: on ? colors.ink : colors.ink2 }}>{t(`setRating.options.${r}`)}</Text>
              </PressScale>
            );
          })}
        </View>
        {editSetError !== null && (
          <Text testID="edit-logged-set-error" accessibilityRole="alert" style={{ width: '100%', fontSize: 12, color: colors.brickDark }}>
            {editSetError}
          </Text>
        )}
        </>)}
        {phase === 'rest' && (
          <Text testID="edit-logged-set-rest" style={{ width: '100%', fontSize: 13, color: colors.ink2 }}>
            {t('restOverlay.kicker')} {Math.floor(restCountdown / 60)}:{String(restCountdown % 60).padStart(2, '0')}
          </Text>
        )}
        <MoveSetControl
          key={`move-${editingSet}`}
          targets={moveLoggedSet.targets(safeExIdx)}
          onMove={(to) => {
            moveLoggedSet.move(safeExIdx, editingSet, to);
            setEditingSet(null);
          }}
        />
        <DeleteSetControl
          key={editingSet}
          n={editingSet + 1}
          startAsking={!editableInline}
          onDelete={deleteLoggedSet}
          {...(editableInline ? {} : { onKeep: () => setEditingSet(null) })}
        />
      </WorkoutCard>
  );
  const cueKey = getExerciseCueKey(currentExercise.engineName ?? currentExercise.name);

  const overlayOpen =
    headerMenuOpen ||
    exitSheetOpen ||
    aaModalOpen ||
    anomalyResult !== null ||
    missingConfirmOpen ||
    permanentPrompt.open ||
    pickSheet.open ||
    whyText !== null ||
    timeLeftSheet.open ||
    lateSetSheet.open ||
    machineNote.open ||
    prFlash !== null;

  const warmupCardShown =
    showLogZone &&
    safeExIdx === 0 &&
    (history[safeExIdx]?.length ?? 0) === 0 &&
    warmupSteps.length > 0 &&
    sessionStart !== null;
  const warmupActive = warmupCardShown && !warmupResolved;
  const dockVisible = showLogZone && !overlayOpen && !warmupActive;

  function handleDockLayout(e: LayoutChangeEvent): void {
    const h = Math.round(e.nativeEvent.layout.height);
    if (h > 40 && Math.abs(h - dockH) > 4) setDockH(h);
  }

  return (
    <View testID="workout" accessibilityValue={{ text: phase }} style={{ flex: 1, backgroundColor: 'transparent' }}>
      {phase === 'rest' && <SkinScene slot="rest" restLeft={restCountdown} still={prFlash !== null} />}
      {phase === 'rest' && <GymScene scene="bara" />}
      <SessionTimer
        exerciseName={currentExercise.name}
        workoutTitle={workoutTitle}
        exIdx={position.n - 1}
        totalExercises={position.total}
        sessionStart={sessionStart}
        onExit={handleOpenExitSheet}
        onPain={handleGoPain}
        onSkipExercise={handleSkipExercise}
        onFinishEarly={handleGoFinishEarly}
        onLeaveSoon={openTimeLeft}
        onLateSet={openLateSet}
        finish={finish}
        onCancelSession={handleCancelSession}
        onMenuOpenChange={setHeaderMenuOpen}
        setsDone={setsDone}
        setsTotal={setsTotal}
        exerciseCount={position.n}
        exerciseTotal={position.total}
      />

      {/* A record can only follow the rating tap: its pictures get ready meanwhile. */}
      {phase === 'rating' && <SkinWarm slot="pr" />}

      {showLogZone && (
        <View testID="log-zone" style={{ flex: 1 }}>
          <ScrollView
            contentContainerStyle={{
              paddingTop: 20,
              paddingHorizontal: 20,
              paddingBottom: dockVisible ? dockH + 24 : 28,
            }}
            keyboardShouldPersistTaps="handled"
          >
            {warmupCardShown && sessionStart !== null && (
              <WarmupRampCard
                steps={warmupSteps}
                sessionKey={sessionStart}
                onResolved={() => setWarmupResolved(true)}
              />
            )}

            {leftLine && loggedSoFar === 0 && (
              <Text testID="workout-left-for-next" style={{ fontSize: 14, color: colors.ink2, marginBottom: 10 }}>
                {leftLine}
              </Text>
            )}
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}
            >
              <Kicker color={gym ? colors.ink : colors.aquaInk}>
                {t('workout.progress.exercisesLabel_other', { done: position.n, total: position.total })}
              </Kicker>
              <View
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 3,
                  borderRadius: 999,
                  backgroundColor: withAlpha(colors.brick, 0.12),
                  borderWidth: 1,
                  borderColor: withAlpha(colors.brick, 0.28),
                }}
              >
                <Text
                  className="font-mono uppercase"
                  style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.9, color: colors.brick }}
                >
                  {t('workout.setLabel', { current: currentSetIdx + 1, total: currentExercise.sets })}
                </Text>
              </View>
              <Text testID="workout-live-volume" className="font-mono" style={{ fontSize: 11, color: gym ? colors.ink : colors.ink3 }}>
                <Text style={{ fontWeight: '600', color: gym ? colors.ink : colors.aquaInk }}>
                  {liveVolumeDisplay.toLocaleString('en-US')}
                </Text>{' '}
                {t('workout.liveVolumeLabel')}
              </Text>
            </View>

            <LiveStrip
              live={liveTraining}
              myEngineName={currentExercise.engineName ?? currentExercise.name}
              canFollow={(n, of) => liveSlotFor(n, of) > safeExIdx}
              onFollow={handleFollowLive}
            />

            {/* The character trains beside the exercise; once, then still: it must not cost the logging. */}
            <SkinStrip kind={isLastExercise ? 'last' : 'active'} once off={prFlash !== null} bleed={20} lead={12} reserve={false}>
            {/* Exercise Hero + SET X/Y accent pill (1:1 PWA Coach Rail). */}
            <View testID="wv2-exname" style={{ marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                {signed ? (
                  <DisplayTitle size="name" accessibilityRole="text" style={{ flex: 1 }}>
                    {currentExercise.name}
                  </DisplayTitle>
                ) : (
                  <Text
                    className="font-display"
                    style={{
                      flex: 1,
                      fontSize: 27,
                      lineHeight: 31,
                      fontFamily: 'SpaceGrotesk-Bold',
                      color: colors.ink,
                    }}
                  >
                    {currentExercise.name}
                  </Text>
                )}
                {/* The demo is one tap away beside the name: the screen must fit without a scroll. */}
                <PressScale
                  testID="workout-demo-toggle"
                  accessibilityRole="button"
                  accessibilityLabel={t('workout.demo.tapToWatch')}
                  accessibilityState={{ expanded: demoOpen }}
                  onPress={() => setDemoOpen((v) => !v)}
                  hitSlop={sigSlop}
                  style={{
                    marginTop: 2,
                    width: 36,
                    height: 36,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 18,
                    backgroundColor: withAlpha(colors.brick, demoOpen ? 0.3 : 0.14),
                    borderWidth: 1,
                    borderColor: withAlpha(colors.brick, 0.36),
                  }}
                >
                  <Images size={16} color={colors.brick} />
                </PressScale>
                <PressScale
                  testID="wv2-why-trigger"
                  accessibilityRole="button"
                  accessibilityLabel={t('workout.whyAriaLabel')}
                  onPress={handleOpenWhy}
                  hitSlop={sigSlop}
                  style={{
                    marginTop: 2,
                    width: 36,
                    height: 36,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 18,
                    backgroundColor: withAlpha(colors.accent.aqua, 0.16),
                    borderWidth: 1,
                    borderColor: withAlpha(colors.accent.aqua, 0.4),
                  }}
                >
                  <HelpCircle size={16} color={colors.aquaInk} />
                </PressScale>
              </View>
              {currentExercise.sub ? (
                <Text testID="wv2-ex-sub" style={{ fontSize: signed ? SIGNATURE_METRICS.body : 14, color: colors.ink2, marginTop: signed ? 8 : 4 }}>
                  {currentExercise.sub}
                </Text>
              ) : null}
              {machineNote.note ? (
                <Text testID="wv2-machine-note" style={{ fontSize: 14, color: colors.ink2, marginTop: 4 }}>
                  {t('workout.machineNote.line', { note: machineNote.note })}
                </Text>
              ) : null}
            </View>
            </SkinStrip>

            {demoOpen && (
              <WorkoutCard style={{ marginBottom: 12, paddingTop: 12 }} outerStyle={{ marginBottom: 12 }} padding={0}>
                <View testID="workout-demo-panel" style={{ paddingHorizontal: 12, paddingBottom: 12, paddingTop: signed ? 12 : 0 }}>
                  <ExerciseMedia
                    engineName={currentExercise.engineName ?? currentExercise.name}
                    variant="card"
                    testId="workout-exercise-media"
                  />
                  {cueKey ? (
                    <Text
                      testID="exercise-form-cue"
                      style={{ marginTop: 10, fontSize: 12, lineHeight: 17, color: colors.ink3 }}
                    >
                      {t(cueKey)}
                    </Text>
                  ) : null}
                  <MachineNoteButton state={machineNote} />
                </View>
              </WorkoutCard>
            )}

            <ExerciseActionsRow
              onOcupat={handleOcupat}
              onLipsa={handleOpenMissingConfirm}
              onNuVreau={handleNuVreau}
              disabled={setLogged || editing}
            />

            {backToOriginal && (
              <PressScale
                testID="swap-back-to-original"
                accessibilityRole="button"
                disabled={setLogged || editing}
                onPress={handleBackToOriginal}
                style={{ marginBottom: 14, opacity: setLogged || editing ? 0.5 : 1 }}
              >
                <WorkoutCard
                  tight
                  style={{ paddingHorizontal: 12, paddingVertical: 9, alignItems: 'center' }}
                  padding={0}
                  innerStyle={{ paddingHorizontal: 12, minHeight: SIGNATURE_METRICS.minTouch, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ fontSize: 13.5, color: colors.ink2 }}>
                    {t('workout.swap.backToOriginal', { name: backToOriginal.name })}
                  </Text>
                </WorkoutCard>
              </PressScale>
            )}

            {deferredSlots.length > 0 && (
              <View testID="deferred-strip" style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 12, fontWeight: '500', color: colors.ink3, marginBottom: 6 }}>
                  {t('workout.swap.deferredTitle')}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {deferredSlots.map((slot) => (
                    <PressScale
                      key={slot.slotIdx}
                      testID={`deferred-now-${slot.slotIdx}`}
                      accessibilityRole="button"
                      disabled={setLogged || editing}
                      onPress={() => handleDoDeferredNow(slot.slotIdx, slot.name)}
                      hitSlop={sigSlop}
                      style={{ opacity: setLogged || editing ? 0.5 : 1 }}
                    >
                      <WorkoutCard
                        tight
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7 }}
                        padding={0}
                        innerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9 }}
                      >
                        <Text numberOfLines={1} style={{ maxWidth: 160, fontSize: 12, fontWeight: '600', color: colors.ink }}>
                          {slot.name}
                        </Text>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brick }}>
                          {t('workout.swap.deferredNow')}
                        </Text>
                      </WorkoutCard>
                    </PressScale>
                  ))}
                </View>
              </View>
            )}

            {droppedSlots.length > 0 && (
              <View testID="skipped-strip" style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 12, fontWeight: '500', color: colors.ink3, marginBottom: 6 }}>
                  {t('workout.swap.skippedTitle')}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {droppedSlots.map((slot) => (
                    <PressScale
                      key={slot.slotIdx}
                      testID={`skipped-restore-${slot.slotIdx}`}
                      accessibilityRole="button"
                      disabled={setLogged || editing}
                      onPress={() => handleRestoreExercise(slot.slotIdx, slot.name)}
                      hitSlop={sigSlop}
                      style={{ opacity: setLogged || editing ? 0.5 : 1 }}
                    >
                      <WorkoutCard
                        tight
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7 }}
                        padding={0}
                        innerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9 }}
                      >
                        <Text numberOfLines={1} style={{ maxWidth: 160, fontSize: 12, fontWeight: '600', color: colors.ink }}>
                          {slot.name}
                        </Text>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brick }}>
                          {t('workout.swap.skippedRestore')}
                        </Text>
                      </WorkoutCard>
                    </PressScale>
                  ))}
                </View>
              </View>
            )}

            {isLastSetOfExercise && !isLastExercise && nextExercise && (signed ? (
              <WorkoutCard outerStyle={{ marginBottom: 12 }} padding={14}>
                <Text testID="workout-up-next" style={{ fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: SIGNATURE_METRICS.body, color: sig.text }}>
                  {t('workout.upNext', { name: nextExercise.name })}
                </Text>
              </WorkoutCard>
            ) : (
              <Text testID="workout-up-next" style={{ fontSize: 12, fontWeight: '600', color: colors.aquaInk, marginBottom: 8 }}>
                {t('workout.upNext', { name: nextExercise.name })}
              </Text>
            ))}

            {coachNotice !== null && <CoachNote testID="insession-adjust-notice" message={coachNotice} actions={zeroTry.actions} />}

            {noExerciseHistory && coachNotice === null && (
              <CoachNote testID="baseline-note" message={t('workout.adjust.baselineNote')} />
            )}

            {confidenceLine !== null && <CoachNote testID="coach-confidence-note" message={confidenceLine} />}

            {/* Opt-in calibration set (dp_active_probing_v1), offered on the FIRST set only. */}
            {activeProbe !== null && currentSetIdx === 0 && (
              <ActiveProbePrompt key={currentEngineKey} probe={activeProbe} />
            )}

            <SetHistoryChips
              totalSets={currentExercise.sets}
              loggedSets={history[safeExIdx] ?? []}
              currentSetIdx={currentSetIdx}
              isBodyweight={currentExercise.isBodyweight ?? false}
              onEditDone={startEditLoggedSet}
            />

            {setEditor}

            {/* Outlier-quarantined sets of this lift + one-tap "it was real". */}
            <QuarantineNotice engineName={currentEngineKey} />
          </ScrollView>

          {/* Fixed Bottom Logging Dock (1:1 PWA V2 Coach Rail). */}
          {dockVisible && (
            <View
              testID="log-dock"
              onLayout={handleDockLayout}
              onTouchStart={(e) => doubleTap.touch(e.nativeEvent.pageX, e.nativeEvent.pageY)}
              pointerEvents="box-none"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: 10,
                paddingHorizontal: 12,
                paddingTop: 18,
                paddingBottom: 8,
              }}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[
                  'transparent',
                  withAlpha(colors.paper, 0.96),
                  withAlpha(colors.paper, isDark ? 0.98 : 0.99),
                ]}
                locations={[0, 0.1, 1]}
                style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
              />
              <SetLogInput
                kg={kgInput}
                reps={repsInput}
                {...(currentExercise.isBodyweight
                  ? {}
                  : {
                      kgStep: (cur: number, dir: 1 | -1) =>
                        Number(
                          dir > 0
                            ? getNextWeightGym(cur, currentExercise.engineName ?? currentExercise.name)
                            : getPrevWeightGym(cur, currentExercise.engineName ?? currentExercise.name),
                        ),
                    })}
                targetKg={recKg}
                targetReps={recReps}
                perHandLoad={perHandLoad}
                assisted={isAssisted(currentExercise.engineName ?? currentExercise.name)}
                isBodyweight={currentExercise.isBodyweight ?? false}
                plateHint={plateHint}
                firstTimeHint={firstTimeHint}
                metricType={currentMetricType}
                durationSec={durationInput}
                onDurationChange={(n) => {
                  bumpActivity();
                  setInputDirty(true);
                  setDurationInput(n);
                }}
                {...(currentExercise.targetSec !== undefined ? { targetSec: currentExercise.targetSec } : {})}
                mode={editing ? 'editable' : setLogged ? 'post-log' : 'tinta'}
                zeroOk={zeroTry.allowed}
                hold={holdTimer}
                onLog={() => {
                  bumpActivity();
                  if (isEnabled('confirm_closes_keyboard_v1')) Keyboard.dismiss();
                  if (zeroTry.pending) return zeroTry.log();
                  setSetLogged(true);
                }}
                onEdit={() => {
                  bumpActivity();
                  setEditing(true);
                }}
                onKgChange={(n) => {
                  bumpActivity();
                  setInputDirty(true);
                  setKgDirty(n !== recKg); // back on the shown load = untouched
                  setKgInput(n);
                }}
                onRepsChange={(n) => {
                  bumpActivity();
                  setInputDirty(true);
                  setRepsInput(n);
                }}
              />
              {(setLogged || editing) && <SetRatingButtons onRate={handleLogSet} />}
            </View>
          )}
        </View>
      )}

      {/* The set just done can be corrected while he rests. */}
      {phase === 'rest' && currentSetIdx > 0 && (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16 }}>
          <SetHistoryChips
            totalSets={Math.max(currentExercise.sets, currentSetIdx)}
            loggedSets={history[safeExIdx] ?? []}
            currentSetIdx={currentSetIdx}
            isBodyweight={currentExercise.isBodyweight ?? false}
            onEditDone={startEditLoggedSet}
          />
          {setEditor}
        </ScrollView>
      )}

      {phase === 'rest' && editingSet === null && (
        <RestOverlay
          countdownSec={restCountdown}
          initialRestSec={restInitialSec}
          onSkip={handleSkipRest}
          {...(restForUnstarted ? {} : { currentExerciseName: currentExercise.name })}
          nextExerciseName={pendingAdvanceRef.current ? nextExercise?.name : restForUnstarted ? currentExercise.name : undefined}
          nextSetKg={pendingAdvanceRef.current ? nextExerciseOpenKg : recKg}
          nextSetReps={pendingAdvanceRef.current ? nextOpener?.reps ?? nextExercise?.targetReps : recReps}
          nextSetIsBodyweight={
            pendingAdvanceRef.current ? nextExercise?.isBodyweight : currentExercise.isBodyweight
          }
          nextSetPerHand={pendingAdvanceRef.current ? nextExercisePerHand : perHandLoad}
        />
      )}

      {phase === 'transition' && (
        <TransitionScreen
          nextExerciseName={nextExercise?.name}
          coachLine={coachPick('transition', undefined, 0)}
        />
      )}

      <ExitConfirmSheet
        open={exitSheetOpen}
        exIdx={position.n - 1}
        totalExercises={position.total}
        onChoose={handleExit}
      />

      <AaFrictionModal
        open={aaModalOpen}
        reason={aaReason}
        onAcknowledge={handleAaAcknowledge}
        onForceContinue={handleAaForceContinue}
      />

      <AnomalyConfirmModal
        open={anomalyResult !== null}
        result={anomalyResult}
        value={anomalyResult?.field === 'reps' ? repsInput : kgInput}
        onConfirm={handleAnomalyConfirm}
        onFix={handleAnomalyFix}
      />

      {prFlash && (
        <PrFlash
          key={`${prFlash.kind}:${prFlash.exercise}`}
          exercise={prFlash.exercise}
          deltaKg={prFlash.deltaKg}
          kg={prFlash.kg}
          variant={prFlash.kind}
          onClose={closePrFlash}
        />
      )}

      <TimeLeftSheet sheet={timeLeftSheet} />
      <LateSetSheet sheet={lateSetSheet} moves={moveLoggedSet} />
      <MachineNoteSheet state={machineNote} exerciseName={currentExercise.name} />

      <InactivityPrompt
        open={inactivityPromptOpen}
        onContinue={bumpActivity}
        onSaveExit={() => {
          pauseSession(workoutTitle);
          scheduleAthleteWidgetRefresh();
          leaveSessionToHub();
        }}
      />

      <MissingEquipmentConfirmSheet
        open={missingConfirmOpen}
        exerciseName={currentExercise.name}
        onConfirm={handleConfirmMissing}
        onCancel={handleCancelMissing}
      />

      <MissingEquipmentConfirmSheet
        open={permanentPrompt.open}
        variant="refusal"
        exerciseName={permanentPrompt.displayName}
        onConfirm={handleConfirmPermanent}
        onCancel={handleCancelPermanent}
      />

      <SwapPickSheet
        open={pickSheet.open}
        muscleGroup={pickSheet.muscleGroup}
        originalName={pickSheet.originalName}
        rows={pickSheet.rows}
        onPick={handlePickRow}
        onDrop={handleDropExercise}
        onClose={handleClosePick}
      />

      {whyText !== null && (
        <WhyExerciseModal
          whyText={whyText}
          exerciseName={currentExercise.name}
          onClose={() => setWhyText(null)}
        />
      )}
    </View>
  );
}

export default function Workout(): React.JSX.Element {
  const trainingType = useOnboardingStore((s) => s.data.trainingType ?? 'gym');
  if (trainingType === 'aerobic') return <Redirect href="/app/antrenor" />;
  return <WorkoutScreen />;
}
