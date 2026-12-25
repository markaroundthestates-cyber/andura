// ══ SCHEDULE ADAPTER AGGREGATE — workout-composition concern ══════════════
// Hygiene split (barrel re-export, zero behavior change): the planned-exercise
// prescription path (DP / cold-start targetKg/reps/rest), the volume + duration
// estimators, the WP-5 swap builder, and the async pipeline consumer
// composePlannedWorkoutToday live here. ENGINE_WORKOUT_TITLE_FALLBACK +
// buildSwappedExercise + computePlannedVolumeKg + computeEstimatedDurationMin +
// composePlannedWorkoutToday are re-exported by scheduleAdapterAggregate.ts —
// the public API is unchanged.

import { logger } from '../../util/logger.js';
import { getDailyWorkout, isEquipmentMissingExercise } from '../../engine/schedule/scheduleAdapter.js';
import { crowdedLifts } from '../../engine/crowdedStations.js';
import { getReadinessVerdict, getTodayReadiness } from '../../engine/readiness.js';
import { signalBus, type SessionSignalTrace } from './signalBus';
import { buildDecisionTrace } from './decisionTrace';
import { buildRecTrace, watchRec } from '../../engine/recTrace';
import type { RecLike } from '../../engine/recTrace';
import { useOnboardingStore } from '../stores/onboardingStore';
import { useWorkoutStore } from '../stores/workoutStore';
import { setsByWeekday, weeklyMinimums } from '../../engine/schedule/weeklyMevFloor.js';
import { canonicalLoggedName, loggedExerciseNames } from '../../engine/dp/logIdentity.js';
import { daysWithout, fitPickedTime, groupsByTurn, hasUsualMinutes, leftForNextTime, needsBesideWeek, pickedMinutes, setsDone } from './pickedTime';
import { COMPOUND_EX } from '../../constants.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import type { PlannedExercise, PlannedWorkoutOutput, CoachAdaptation } from './engineWrappers';
import { toExerciseDisplay } from './exerciseDisplay';
import { DP } from '../../engine/dp.js';
import { DB } from '../../db.js';
import { isEnabled } from '../../util/featureFlags.js';
import { suggestStartWeight } from '../../engine/coldStartGuidelines.js';
import { resolveMaxKg } from '../../engine/dp/loadModel.js';
import { onGymStations } from '../../engine/dp/gymProfile.js';
import { onUsedVariants, usedVariantEquipmentGate } from '../../engine/dp/usedVariant.js';
import { firstLoadByRisk, pinUnder } from '../../engine/dp/failRisk.js';
import { painMarker, sorePressTarget, soreThrustTarget } from '../../engine/dp/painLifts.js';
import { isHeldForPain } from '../../engine/dp/painMemory.js';
import { doneLately, isSharedSession, keptLifts, regularLifts } from '../../engine/regularLifts.js';
import { onLadders, ownRepsOf, slidesOwnReps } from '../../engine/dp/bodyweightLadder.js';
import { doseOf, isNordic, onOwnDose } from '../../engine/dp/nordicDose.js';
import { availableEquipmentFor } from '../../engine/schedule/scheduleAdapter/availableEquipment.js';
import { getMissingEquipment } from '../../engine/schedule/scheduleAdapter/missingEquipmentStorage.js';
import { onEasierLifts } from '../../engine/dp/tooHeavyFloor.js';
import { barFits, headDown, onReadyBars, overHisAge } from '../../engine/dp/barReady.js';
import { isExcludedMovement, isUnsupportedRow } from '../../engine/movementExclusion.js';
import { t } from '../../i18n/index.js';
import { swapExclusions } from './exclusions';
import { roundToEquipmentWeight, getPrevWeightGym, getNextWeightGym } from '../../config/weights.js';
import { openerFrom, setShapeFrom } from '../../engine/dp/opener.js';
import { bigStepShape } from '../../engine/dp/bigStep.js';
import { isPinnedPainful } from '../../engine/dp/painMemory.js';
import { now as clockNow } from '../../engine/clock.js';
import { warmupRampFor } from '../../engine/warmupRamp.js';
import { isBodyweightExercise, bodyweightFraction } from '../../engine/bodyweightLoad.js';
import { coreLast, inclineFirst } from '../../engine/schedule/bigMuscleIsoOrder.js';
import { ownPressOrder } from '../../engine/dp/pressOrder.js';
import { armsOrShouldersLead, benchOffTheBar, daysThisWeek, hingeRests, safeOrder, twoOnTheBack } from '../../engine/schedule/sessionSafety.js';
import { isBarBench, isHeavyHinge } from '../../engine/dp/backLoad.js';
import { strengthBand } from '../../engine/dp/strengthBand.js';
import { pullForPush } from '../../engine/schedule/pullForPush.js';
import { storedPainReports } from '../../engine/injuredDayCap.js';
import { getMetricType } from '../../engine/metricType.js';
import { openLighter } from '../../engine/dp/firstBackSet.js';
import { stackMaxedOut } from '../../engine/dp/stackTop.js';
import { readyForFree, repsAfterAssisted } from '../../engine/dp/freeLift.js';
import { startBelowZero } from '../../engine/dp/zeroTry.js';
import { assistedStartKg, helpAboveZero, isAssisted, loadOf } from '../../engine/dp/assistedLift.js';
import { takesPlate } from '../../engine/dp/bodyAdded.js';
import { bodyweightNextSession } from '../../engine/dp/bodyweightNextSet.js';
import { allLoggedRows, loggedRowMatcher } from '../../engine/dp/logIdentity.js';
import { getCurrentWeightKg } from './userTdee';
import { resolveActivePhase, resolveEnergyMagnitude } from './engineWrappers.nutrition';
import { findFreeProposal, findProposal, withAcceptedSwaps } from '../../engine/liftProposal.js';
import { readProposals } from '../../engine/liftProposalStorage.js';
import type { LiftProposal } from '../../engine/liftProposalStorage.js';
import { lastDoneByLift } from '../../engine/schedule/returnSets.js';
import { detectStagnation } from '../../engine/stagnationDetector.js';
import { exercisePenaltyMap } from '../../engine/dp/exercisePain.js';
import { getRefusalPenalties } from '../../engine/schedule/scheduleAdapter/refusalFlowStorage.js';
import { mergePenalties } from '../../engine/schedule/scheduleAdapter/lumbarDedup.js';
import { loggedToday } from '../../engine/schedule/scheduleAdapter/secondSession.js';
import { cachedPlan } from './planCache';
import { restOfLift } from './restOfLift';
import { composeStep, composeYield, ComposeSuperseded } from '../../engine/composeSteps.js';
import type { ComposeRun } from '../../engine/composeSteps.js';
import { energyVolumeFactor } from '../../engine/dp/ceiling.js';
import {
  emphasizedGroups as resolveEmphasizedGroups,
  deEmphasizedGroups as resolveDeEmphasizedGroups,
  effectiveFocusPreset,
} from '../../engine/schedule/scheduleAdapter/focus.js';
import { contraindicatedGroupsFromPainCdl, soreHipSince, sorePressReps } from '../../engine/movementExclusion.js';
import { mayGetLift, movementKey } from '../../engine/sessionBuilder.js';
import { deriveExerciseTags } from '../../engine/focusPolicy.js';
import { experienceToEngine } from './scheduleAdapterAggregate.session';
import {
  buildUserStateForPipeline,
  hardLiftsDone,
  tierForExperience,
  profileTierNow,
  readinessScoreForUser,
  readStrongPerformanceSignal,
} from './scheduleAdapterAggregate.builder';
import { resolvePersonaId } from '../../engine/periodization/volumeLandmarks.js';
import { phaseRirShift } from '../../engine/periodization/mesocycle.js';
import { BIG11_RO_TO_EN_MAP, ISRAETEL_BASELINES } from '../../engine/periodization/constants.js';
import { mevSafeTrim } from './mevSafeTrim';
import { cutToNeeds, holdToMinutes, mevTopUp, shaveToMinutes } from './mevTopUp';
import { gluteShare, withGluteCredit } from '../../engine/schedule/gluteCredit.js';
import {
  personaMrvCeilings,
  recomputeWeeklyDelivered,
  resolveMrvCeilingDirective,
  applyMrvCeilingScale,
  plannedSetsByDay,
} from '../../engine/schedule/scheduleAdapter/mrvCeiling.js';

// Engine workout-title fallback SENTINEL — a non-localized machine marker the
// adapter emits when the pipeline produces no real title. The render boundaries
// (CoachTodayCard / WorkoutPreview) detect it and substitute the locale-aware
// fallback via t(); the source NEVER carries Romanian copy (i18n leak harness).
export const ENGINE_WORKOUT_TITLE_FALLBACK = '__engine_workout_title_fallback__';

// DP.getSmartRecommendation return slice we read for the planned target (kg +
// repsTarget). DP emits a richer object (status/statusLabel/repsRange/...) but
// the planner only needs the prescriptive numbers. `kg` already rounded to the
// equipment step inside DP.recommend (which getSmartRecommendation wraps);
// `repsTarget` is phase-aware (DP reads phase-override for CUT). When readiness
// < 60 on an INCREASE day, getSmartRecommendation HOLDS the weight at lastW
// (readiness gate) — that suppression IS the wire fix #1.
interface DpRecommendation {
  kg?: number;
  repsTarget?: number;
  // Return-after-gap deload (detraining): when the DP brain detects a training
  // GAP for this exercise it deloads the comeback load AND trims one working set.
  // setsAdjust is the per-exercise set delta (−1 on the comeback / ramp), applied
  // here against a MIN floor of 1 so a session never drops below one working set.
  setsAdjust?: number;
  // F5-W0 — the engine's machine status enum for THIS recommendation (EASE BACK /
  // CONSOLIDATE / INIT / ON TARGET / INCREASE / …) + its pre-localized RO
  // progression sentence. Already computed by getSmartRecommendation; carried onto
  // the PlannedExercise (recReason) so the moat "why?" / replay can read the real
  // branch instead of re-guessing.
  status?: string;
  progressionNote?: string;
  // #1/H active-probing calibration set (flag dp_active_probing_v1). DESCRIPTOR
  // only — getSmartRecommendation attaches it WITHOUT changing kg/sets, so it never
  // affects the prescription. noteKind is a structured token (UI resolves the copy).
  activeProbe?: { kg: number; reps: number; sigma?: number; noteKind?: string };
}

// Fix #4 — default rest fallback (the prior hardcode) used only when the engine
// emits no rest range (empty user / goalAdaptation blueprint absent).
const DEFAULT_REST_SEC = 90;

// Rest floor for the heavy LOWER-BODY / glute barbell-class compounds (squat,
// deadlift, RDL, leg press, split squat, hip thrust). A cut template caps the
// compound rest band at 90s — genuinely too short to recover between sets of an
// 80kg squat, which is a neuromuscular demand a calorie deficit doesn't shorten.
// 150s (~2.5min) is a sane floor; the goal band still wins when it asks for more
// (e.g. forta 240s). Only lower/glute compounds are floored — upper-body compounds
// keep the goal ceiling. (Daniel live audit 2026-07-05: "pauza dupa squats e un joke".)
const HEAVY_LOWER_REST_FLOOR_SEC = 150;

// Synchronous engine work in one storage read scope: each stored key is fetched once
// instead of on every memo check (native storage copies the value per read). Perf
// 2026-12-19: a cold plan read the log ~3000 times. See DB.readScope.
function readScoped<T>(fn: () => T): T {
  return DB.readScope ? DB.readScope(fn) : fn();
}

// Post-session subjective rating of the LAST finished session, persisted by the
// workout store (PostRpe → setLastRating). Read via getState() (safe outside
// React). Null when no session has been rated yet (cold start). Mirrors the
// readinessScoreForUser() idiom — this layer reads persisted store state directly
// so the prescription consumes the post-session 'grea' signal (Daniel bug
// 2026-05-31: rating was stored but never wired into the next weight).
function readLastSessionRating(before?: number): 'usoara' | 'normala' | 'grea' | null {
  try {
    if (before !== undefined) return useWorkoutStore.getState().sessionsHistory.filter((s) => s.ts < before).at(-1)?.rating ?? null;
    // dp_session_rating_on_summary_v1 (Codex audit 12-15, session #8) — lastRating lives
    // only in memory, and the next workout comes after an app restart: the "last
    // session was hard → hold the weight" gate never fired. The rating now rides on
    // the saved session; an unrated last session (abandoned) reads as no rating.
    const w = useWorkoutStore.getState();
    if (isEnabled('dp_session_rating_on_summary_v1') && w.lastSession) return w.lastSession.rating ?? null;
    return w.lastRating ?? null;
  } catch {
    return null;
  }
}

/**
 * PLANNING rest — the rest the time-budget trim + duration estimate reason about.
 * From the engine's goal-adaptation rest range [minSec, maxSec] (template × phase ×
 * mode): compounds (COMPOUND_EX) take the range MAX, isolation the MIN. Range
 * absent/malformed → DEFAULT_REST_SEC (90s). Pure.
 *
 * This stays the LEGACY classification ON PURPOSE: the heavy-compound rest bump
 * (displayRestSec) is a TIMER concern, not a planning one. Feeding a longer squat
 * rest into the duration estimate would inflate the session time → the time-budget
 * trim would cut working sets to fit the cap → fewer sets + broken composition
 * invariants (a real regression). Keeping the planner on legacy rest means the
 * user gets full volume; the session simply runs a little over the shown estimate.
 *
 * @param engineName English canonical exercise name (COMPOUND_EX keys on it)
 * @param restRange engine rest-time prescription [minSec, maxSec] or null
 */
function resolveRestSec(
  engineName: string,
  restRange: readonly [number, number] | null,
): number {
  if (
    !Array.isArray(restRange) ||
    restRange.length < 2 ||
    !Number.isFinite(restRange[0]) ||
    !Number.isFinite(restRange[1])
  ) {
    return DEFAULT_REST_SEC;
  }
  const [minSec, maxSec] = restRange;
  return COMPOUND_EX.includes(engineName) ? maxSec : minSec;
}

/**
 * DISPLAY rest — the per-set rest TIMER the user actually sees, applied as the last
 * transform on the FINAL exercise list (post-trim), so it NEVER moves composition.
 *
 * The legacy COMPOUND_EX list named only 9 lifts and OMITTED the barbell squat,
 * deadlift, split squat, hip thrust — so the single most rest-hungry lift in the
 * room fell to the isolation MIN band (45-60s in a cut: "pauza dupa squats e un
 * joke"). This classifies heavy compounds by the library's force_demand ('high' =
 * the tier-1 barbell-class compounds), unioned with the legacy list so nothing that
 * already rested long regresses, and floors the lower-body/glute compounds to
 * HEAVY_LOWER_REST_FLOOR_SEC (an 80kg squat needs ~2.5min regardless of a cut).
 * Upper-body compounds keep the goal ceiling (the range MAX). Flag OFF → identical
 * to resolveRestSec (legacy) → byte-identical timer + fp.
 *
 * @param engineName English canonical exercise name (library metadata keys on it)
 * @param restRange engine rest-time prescription [minSec, maxSec] or null
 */
export function displayRestSec(
  engineName: string,
  restRange: readonly [number, number] | null,
): number {
  const planned = resolveRestSec(engineName, restRange);
  const validRange =
    Array.isArray(restRange) &&
    restRange.length >= 2 &&
    Number.isFinite(restRange[0]) &&
    Number.isFinite(restRange[1]);
  if (!isEnabled('dp_rest_heavy_compound_v1') || !validRange) return planned;
  const [minSec, maxSec] = restRange;
  const meta = getExerciseMetadata(engineName);
  const isHeavyCompound =
    COMPOUND_EX.includes(engineName) || meta?.force_demand === 'high';
  if (!isHeavyCompound) return minSec;
  // Floor only the heavy lower-body / glute compounds (squat/deadlift/RDL/leg
  // press/split squat/hip thrust). Upper-body compounds keep the range MAX.
  const primary =
    typeof meta?.muscle_target_primary === 'string' ? meta.muscle_target_primary : '';
  const isHeavyLower = primary.startsWith('picioare') || primary === 'fese';
  return isHeavyLower ? Math.max(maxSec, HEAVY_LOWER_REST_FLOOR_SEC) : maxSec;
}

// #7 metric-type prescription honoring (behind dp_metric_types_v1). Default
// PRESCRIBED DURATION (seconds) for a time / carry movement, so a non-reps
// exercise gets a sane "hold X seconds" / "carry X seconds" target instead of a
// phantom rep count. Conservative round figures (the per-exercise DP tuning of
// duration is a future refinement; these are honest starting prescriptions):
//   - time (isometric hold): 30s — a standard plank/hold working set.
//   - carry (loaded carry):  40s — a typical farmer's-walk working bout.
// Keyed loosely; absent → the metric's generic default below.
const METRIC_DEFAULT_SEC: Readonly<Record<'time' | 'carry', number>> = {
  time: 30,
  carry: 40,
};

/** The whole log, parsed once per stored value and shared: read only, never change it. */
const sharedLog = (): unknown[] => ((DB.getShared ? DB.getShared('logs') : DB.get('logs')) as unknown[] | null) ?? [];

/** All rows of a lift newest-first, the 0 kg ones included (DP.getLogs keeps only kg > 0). */
export function zeroKgRows(name: string): Array<{ ts?: number }> {
  const all = (allLoggedRows() ?? DB.get('logs') ?? []) as ReadonlyArray<{ ex?: string; ts?: number }>;
  const mine = loggedRowMatcher(name);
  return all.filter((l) => l && mine(l)).sort((a, b) => Number(b.ts) - Number(a.ts));
}

/**
 * Map engine exercise (sessionBuilder output `{ name, sets }`) to
 * PlannedExercise consumer shape. Engine emits only name + sets count; the
 * prescriptive targetKg/targetReps come from the DP progressive-overload brain
 * (CRIT C1 — was hardcoded targetKg:20 / targetReps:10 for every exercise).
 *
 *   - User WITH logged history (DP.getLogs(name) non-empty): targetKg/
 *     targetReps from DP.getSmartRecommendation(name, readinessScore, null) —
 *     the readiness-GATED double-progression output keyed on the ENGLISH
 *     canonical name. On an INCREASE day with readiness < 60 the engine holds
 *     the weight at lastW instead of adding a step ("don't push heavy when you
 *     slept badly"). readinessScore null (no energy-check today) → engine runs
 *     the plain double-progression (no gate), identical to the prior behavior.
 *   - NEW user / cold start (no logs): targetKg from suggestStartWeight(name,
 *     experienceEn) population prior; targetReps from DP's phase-aware INIT
 *     repsTarget (rMin, CUT-capped via phase-override).
 *
 * CRIT parity: the engine name is an English canonical key (PR records,
 * alternativeEngine maps, DP REP_RANGES). The `id` slug + the DP/cold-start
 * lookups all use that English name; only `name`/`sub` carry the Romanian
 * display form (Romanian-first app) via exerciseDisplay.toExerciseDisplay.
 *
 * @param readinessScore live today readiness (getComputedReadinessScore) read
 *   ONCE by the composer and threaded in — null when no energy-check logged.
 * @param restRange engine goal-adaptation rest prescription [minSec, maxSec]
 *   (template × phase × mode), threaded from the plan. Compounds rest at the
 *   range MAX, isolation at MIN (resolveRestSec). null → 90s fallback.
 */
function toPlannedExercise(
  engineEx: { name: string; sets: number; ownReps?: { reps: number; last: number }; restAs?: string },
  idx: number,
  experienceEn: string,
  readinessScore: number | null,
  restRange: readonly [number, number] | null,
  coldStartProfile: { bodyweightKg: number | null; sex: string | null } | null = null,
  // Intra-session synergist pre-fatigue: the exercises positioned EARLIER in this
  // session plan (ordered). DP.getSmartRecommendation reads their synergist load
  // (muscle_target_secondary × sets × force) and shaves a modest, capped amount
  // off a small-muscle isolation that follows a compound which used it as a
  // synergist (e.g. a biceps curl after back rows no longer starts as if fresh).
  // Empty / omitted → no discount (the exercise is treated as the session's first
  // work). The cold-start (no history) branch is untouched — the discount only
  // applies to the history-driven DP weight inside getSmartRecommendation.
  priorExercises: ReadonlyArray<{ name: string; sets: number }> = [],
  // F2 #2 — Goal Adaptation rep + RIR target modifiers (session-level [min,max]
  // bands from the goalAdaptation blueprint). Threaded into DP.getSmartRecommendation
  // as an opts context arg. rep_range_modifier narrows the prescribed reps
  // (intersected with DP's phase-aware range, never widened); rir_target_modifier
  // shifts the displayed intensity label only (no load change). null/omitted →
  // byte-identical (DP keeps its phase-aware default band + rir-derived label).
  goalModifiers: {
    repRange?: readonly [number, number] | null;
    rirTarget?: readonly [number, number] | null;
    // F3 #6 — Periodization %1RM intensity corridor {floor,ceiling}. Threaded into
    // getSmartRecommendation opts; behind dp_intensity_corridor_v1 (default OFF) it
    // bounds the prescribed kg's implied %1RM. null/omitted → DP no-op.
    intensityCorridor?: { floor: number; ceiling: number } | null;
    // dp_strength_reps_gentle_v1 - the first load is priced for at least this many reps.
    firstLoadReps?: number | null;
    // As planned before this moment: today's own session is not the last one (restOfLift).
    before?: number;
    // A scheduled or reactive deload: the plan gets lighter, so no body lift gets a new plate.
    lighterWeek?: boolean;
    // dp_session_back_load_v1 - the strength reps of this lift: a load he did fewer with comes down.
    loadFollowsReps?: boolean;
    // The same rule - sets under five are his here; the first ones come with the next pin.
    lowRepsEarned?: boolean;
  } = {},
): PlannedExercise {
  const slug = engineEx.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const display = toExerciseDisplay(engineEx.name);
  // English canonical name — DP records + cold-start guideline key on it.
  // getSmartRecommendation wraps DP.recommend + applies the readiness gate
  // (holds weight on INCREASE days when readinessScore < 60). This is the
  // cycle-4 fix completion: the prescribed kg now consumes today's readiness.
  // Post-session rating from the LAST finished session (workoutStore.lastRating):
  // an honest coach must not blindly push when the user said it was hard. Passed
  // into getSmartRecommendation, which demotes an INCREASE day to a HOLD on 'grea'
  // (per-set 'greu' already blocks the increase via logs.rpe; this closes the
  // post-session signal that was previously stored but never wired into load).
  const sessionRating = readLastSessionRating(goalModifiers.before);
  // F6c #37 — resolve the active energy phase (read-only) ONLY when the flag is on,
  // threaded into getSmartRecommendation opts so the dp.js climb can throttle a
  // NEW-max push in a deficit + reframe a CUT hold as success. dp.js never imports
  // nutrition — the resolved token is passed in. Flag OFF → null → no throttle →
  // byte-identical.
  const energyPhase = isEnabled('dp_deficit_throttle_v1') ? resolveActivePhase() : null;
  // F6c #35 — read the CHRONOLOGICAL onboarding age ONLY when the flag is on, threaded
  // into getSmartRecommendation opts so the dp.js climb can cap the per-session
  // load-rate for an older lifter (tendon adapts slower than muscle). dp.js never
  // reads onboarding — the number is passed in. Flag OFF → undefined → no cap →
  // byte-identical. (Onboarding age is chronological 18-99, NOT trainingAge.)
  const ageRaw = useOnboardingStore.getState().data.age;
  const ageYears =
    isEnabled('dp_tendon_cap_v1') && typeof ageRaw === 'number' && Number.isFinite(ageRaw)
      ? ageRaw
      : undefined;
  // H1 (2026-06-14): pass the real onboarding sex so the strength CEILING uses the
  // female factor (ceiling.js CEILING_SEX_FACTOR f=0.78) for women instead of the
  // male default. Always passed (the ceiling runs under dp_ceiling_v1, already ON);
  // absent/invalid → omitted → ceilingE1RM falls back to male = byte-identical legacy.
  const sexRaw = useOnboardingStore.getState().data.sex;
  // dp_rec_trace_v1 (idea #6, default OFF) — same single call, with its inner stages noted.
  const traceOn = isEnabled('dp_rec_trace_v1');
  const recommendWith = (dp: typeof DP, lighterWeek = goalModifiers.lighterWeek === true): DpRecommendation | null => dp.getSmartRecommendation(
    engineEx.name,
    readinessScore,
    null,
    undefined,
    sessionRating,
    priorExercises,
    {
      repRangeModifier: goalModifiers.repRange ?? null,
      rirTargetModifier: goalModifiers.rirTarget ?? null,
      // His triples count for the estimate too: with more reps asked, they alone hold the load down.
      intensityCorridor: goalModifiers.intensityCorridor && goalModifiers.loadFollowsReps
        ? { ...goalModifiers.intensityCorridor, fromReps: 1 } : goalModifiers.intensityCorridor ?? null,
      energyPhase,
      ...(lighterWeek ? { lighterWeek: true } : {}),
      ...(goalModifiers.loadFollowsReps ? { loadFollowsReps: true } : {}),
      ...(goalModifiers.lowRepsEarned ? { lowRepsEarned: true } : {}),
      ...(ageYears !== undefined ? { ageYears } : {}),
      ...(sexRaw === 'm' || sexRaw === 'f' ? { sex: sexRaw } : {}),
    },
  ) as DpRecommendation | null;
  const watched = traceOn ? watchRec(DP, (dp) => recommendWith(dp)) : null;
  const rec = watched ? watched.rec : recommendWith(DP);
  const hasHistory = DP.getLogs(engineEx.name, 1).length > 0;
  const targetReps =
    rec && typeof rec.repsTarget === 'number' ? rec.repsTarget : 10;
  // With history → DP weight (double-progression). Cold start → population
  // prior scaled by experience AND bodyweight/sex when a profile is supplied
  // (DP INIT default 20/10 is too coarse for a new user; suggestStartWeight is
  // per-exercise calibrated and now bodyweight-aware so a heavy trained user
  // does not start at the equipment floor).
  const csProfile = coldStartProfile
    ? { bodyweightKg: coldStartProfile.bodyweightKg, sex: coldStartProfile.sex }
    : undefined;
  // Bodyweight model: for a bodyweight movement the prescribed kg is NOT a
  // barbell-style target — the load is the user's own bodyweight. targetKg
  // therefore carries the ADDED weight (belt/dumbbell), defaulting to 0 (pure
  // bodyweight). We do NOT run suggestStartWeight (population priors are tuned
  // for external loads) — a bodyweight "start" is bodyweight reps. With history,
  // the DP recommendation kg IS the added weight (the user logged effective
  // load — see logSet — but the recommendation tracks the same axis), so we
  // keep it; cold-start added = 0.
  const isBw = isBodyweightExercise(engineEx.name);
  const seedReps = Math.max(targetReps, goalModifiers.firstLoadReps ?? 0);
  // F3 #4 — cross-exercise transfer cold-start (flag dp_transfer_coldstart_v1,
  // default OFF → null → today's suggestStartWeight path, byte-identical). For a
  // NEW external-load lift with no history, seed from a RELATED lift the user has
  // e1RM for (normalizing the rep scheme) before falling to the population prior.
  const transferSeed =
    !isBw && !hasHistory && isEnabled('dp_transfer_coldstart_v1')
      ? DP.coldStartTransfer(engineEx.name, seedReps, sexRaw)
      : null;
  // F6c #33 — population-prior cold-start (flag dp_population_prior_v1, default OFF
  // → null → byte-identical). Fires ONLY when transfer found NO related lift: seed
  // the new external-load lift's start from the user's OWN demographic profile
  // (sex/BW/experience) via the shipped static POPULATION_E1RM_PRIOR table, before
  // falling to suggestStartWeight. PRIVACY: on-device static lookup, no data
  // collection. Chain: transfer → population prior → suggestStartWeight.
  const populationSeed =
    !isBw && !hasHistory && !transferSeed && isEnabled('dp_population_prior_v1')
      ? DP.coldStartPopulationSeed(engineEx.name, seedReps, {
          bodyweightKg: csProfile?.bodyweightKg ?? null,
          sex: csProfile?.sex ?? null,
          experience: experienceEn,
          // #80 chronological age → cold-start age damper (older→lighter, policy §1).
          age: typeof ageRaw === 'number' && Number.isFinite(ageRaw) ? ageRaw : null,
        })
      : null;
  // On an assisted lift the kg is help: its own start, no load cap, no lighter opener.
  const assisted = isAssisted(engineEx.name);
  const rawColdStartKg = assisted && !hasHistory
    ? assistedStartKg(DP, engineEx.name, { reps: targetReps, bodyKg: csProfile?.bodyweightKg ?? null, sex: sexRaw ?? null, experience: experienceEn })
    : transferSeed && transferSeed.kg > 0
      ? transferSeed.kg
      : populationSeed && populationSeed.kg > 0
        ? populationSeed.kg
        : firstLoadByRisk(engineEx.name, suggestStartWeight(engineEx.name, experienceEn, csProfile), (kg) => roundToEquipmentWeight(kg, engineEx.name), (kg) => getPrevWeightGym(kg, engineEx.name));
  // F2 (Daniel live 2026-06-10) — clamp the COLD-START external load to the
  // exercise's defensive MAX_KG cap. The cap (loadModel.resolveMaxKg: curated
  // MAX_KG, else metadata-derived behind dp_load_model_v1 — e.g. Y Raise umeri/db
  // → 18) is enforced inside dp.recommend's at-cap brake, but that brake keys on
  // the PRIOR logged weight (lastW) so it is INERT at cold-start (lastW=0). The
  // population-prior / suggestStartWeight seed then snapped to the ladder TOP
  // (umeri raise → 25) with no ceiling → an ego-load preview. The same cap, applied
  // where the cold-start rec is BORN. With-history rows already come capped from
  // dp.recommend, so this is scoped to the cold-start branch only.
  const coldStartCap = isBw || assisted
    ? null
    : resolveMaxKg({
        curated: (DP.MAX_KG as Record<string, number>)[engineEx.name],
        meta: getExerciseMetadata(engineEx.name),
        flagOn: isEnabled('dp_load_model_v1'),
      });
  const cappedColdStartKg =
    coldStartCap != null && coldStartCap > 0
      ? Math.min(rawColdStartKg, coldStartCap)
      : rawColdStartKg;
  // dp_bw_added_axis_v1 (Codex audit 12-15, weight #1) — a bodyweight set LOGS its
  // effective load (bodyweight x fraction + added, see Workout performLogSet), so
  // the DP rec is on that axis too: the plan prefilled "+80 kg" on a pull-up and,
  // accepted, the next log doubled. Take the bodyweight share back out (the same
  // bodyweight the log side adds); unknown bodyweight → nothing was added → 0.
  const bwShareKg = isBw && Number(getCurrentWeightKg()) > 0
    ? Number(getCurrentWeightKg()) * bodyweightFraction(engineEx.name)
    : 0;
  const addedKg = (kg: number): number => (isEnabled('dp_bw_added_axis_v1') ? Math.max(0, Math.round((kg - bwShareKg) * 2) / 2) : kg);
  const rawTargetKg = isBw
    ? hasHistory && rec && typeof rec.kg === 'number'
      ? addedKg(rec.kg)
      : 0
    : hasHistory
      ? rec && typeof rec.kg === 'number'
        ? rec.kg
        : cappedColdStartKg
      : cappedColdStartKg;
  // Snap the prescribed EXTERNAL load to a weight the machine/dumbbell can
  // actually be set to — covers the cold-start suggestStartWeight path that
  // otherwise surfaced impossible weights (smoke 2026-06-01: Flat DB Press 18kg
  // when the rack is 17.5/20). Bodyweight added-load stays raw (0/belt). The
  // history branch already comes snapped from DP.recommend, so this is idempotent
  // there. engineEx.name is the English engine key the equipment map expects.
  // dp_assisted_to_free_v1 — free dips / pull-ups after the assisted ones: his few reps, no added weight.
  const fromAssisted = isBw
    ? repsAfterAssisted(DP, engineEx.name, zeroKgRows(engineEx.name), { now: clockNow(), body: getCurrentWeightKg(), rMin: DP.getRepsRange(engineEx.name)[0] ?? 8 })
    : null;
  const snappedKg = isBw
    ? rawTargetKg
    : roundToEquipmentWeight(rawTargetKg, engineEx.name);
  // dp_cold_cap_after_snap_v1 (Codex audit 12-15, weight #10) — the cap was applied
  // BEFORE the snap, and the nearest rung can sit above it (cable 40 → 41): one rung down.
  const coldOverCap = !isBw && !(hasHistory && rec && typeof rec.kg === 'number')
    && coldStartCap != null && coldStartCap > 0 && snappedKg > coldStartCap
    && isEnabled('dp_cold_cap_after_snap_v1');
  const rungBelow = coldOverCap ? getPrevWeightGym(snappedKg, engineEx.name) : snappedKg;
  const startKg = rungBelow > 0 && rungBelow < snappedKg ? rungBelow : snappedKg;
  // dp_zero_reps_v1 — a first load he could not lift once is not offered again (no set of the lift yet).
  const plannedKg = fromAssisted || engineEx.ownReps ? 0 : isBw || hasHistory ? startKg : isAssisted(engineEx.name) ? helpAboveZero(engineEx.name, startKg, targetReps, [], clockNow()) : startBelowZero(engineEx.name, startKg, targetReps, (kg) => getPrevWeightGym(kg, engineEx.name));
  // dp_pain_safer_lift_v1 — the one press of a sore shoulder: 10 to 15 easy reps, the same on every set. A hip
  // thrust that is new to a sore hip: light, and no heavier until it is over.
  const soreReps = sorePressReps(engineEx.name, clockNow());
  const hipSince = soreHipSince(engineEx.name, clockNow());
  const planned = { kg: plannedKg, reps: targetReps };
  const under = (kg: number): number => pinUnder(kg, (w) => roundToEquipmentWeight(w, engineEx.name), (w) => getPrevWeightGym(w, engineEx.name));
  const sore = soreReps ? sorePressTarget(DP, engineEx.name, planned, under)
    : hipSince !== null ? soreThrustTarget(DP, engineEx.name, planned, under, hipSince) : null;
  const targetKg = sore?.kg ?? plannedKg;
  // "Mai usor" is picked after the plan is made: no first or heavier plate then either.
  const lighter = isBw && targetKg > 0 && goalModifiers.lighterWeek !== true && takesPlate(engineEx.name) ? recommendWith(DP, true) : null;
  const lighterKg = typeof lighter?.kg === 'number' ? addedKg(lighter.kg) : targetKg;
  const lighterDay = lighterKg < targetKg ? { kg: lighterKg, reps: lighter?.repsTarget ?? targetReps } : null;
  // #7 prescription METRIC. The metric_type DATA is always stamped (consumers
  // read it whether or not the honoring flag is on). The BEHAVIORAL honoring —
  // suppressing the weight × reps prescription for a time / carry movement — is
  // gated behind dp_metric_types_v1 (default OFF → byte-identical reps path; the
  // full-path-sim never enables it, so the determinism hash holds).
  const metricType = getMetricType(engineEx.name);
  const honorMetric =
    isEnabled('dp_metric_types_v1') && (metricType === 'time' || metricType === 'carry');
  // A non-reps exercise no longer gets a rep target: targetReps → 0 (no "× reps"),
  // and a prescribed DURATION (targetSec) is emitted instead. A load may still ride
  // (a weighted plank / a farmer's-walk carry) — targetKg is kept as-is.
  // dp_bodyweight_reps_progress_v1 — logged at 0 kg, so DP sees no history: reps from the log.
  const bwNext = engineEx.ownReps ?? fromAssisted ?? (isBw && !hasHistory && !honorMetric && isEnabled('dp_bodyweight_reps_progress_v1')
    ? bodyweightNextSession(zeroKgRows(engineEx.name), DP.getRepsRange(engineEx.name)[1] ?? 12)
    : null);
  const finalTargetReps = honorMetric ? 0 : bwNext?.reps ?? sore?.reps ?? targetReps;
  // dp_set_shape_v1 — his whole usual set shape (opener → top → back-offs); else
  // dp_opener_set_v1 — set 1 offers his usual opener.
  const shapeEligible = hasHistory && !isBw && !assisted && !honorMetric && !sore && engineEx.sets >= 2;
  const snapTo = (kg: number): number => roundToEquipmentWeight(kg, engineEx.name);
  const shapeLogs = shapeEligible ? DP.getLogs(engineEx.name, 40) : [];
  const setShape = shapeEligible && isEnabled('dp_set_shape_v1')
    ? setShapeFrom(shapeLogs, targetKg, finalTargetReps, engineEx.sets, snapTo, { keepTop: isEnabled('dp_shape_keeps_top_v1'), repsAtLoad: isEnabled('dp_shape_reps_at_load_v1') })
    : null;
  const opener = !setShape && shapeEligible && isEnabled('dp_opener_set_v1')
    ? openerFrom(shapeLogs, targetKg, snapTo)
    : null;
  // dp_big_step_one_set_v1 — a large step to the next load: one set there, the others follow as
  // he can do them (dp/bigStep.js). Not over a lighter opener of his, a comeback or a pain pin.
  const climbsToTop = opener !== null || (setShape !== null && setShape[0]!.kg < targetKg);
  const stepShape = shapeEligible && !climbsToTop && !(rec as { returnDeload?: unknown } | null)?.returnDeload && isEnabled('dp_big_step_one_set_v1') && !isPinnedPainful(engineEx.name)
    ? bigStepShape(shapeLogs, {
        kg: targetKg, reps: finalTargetReps, sets: engineEx.sets, now: clockNow(),
        rMin: Math.min((rec as { strengthMin?: number } | null)?.strengthMin ?? Infinity, DP.getPhaseAwareRepRange(engineEx.name, false)[0] ?? 8),
        prev: (kg) => getPrevWeightGym(kg, engineEx.name),
        rirOf: (rpe) => DP._rirFromRpe(rpe, engineEx.name),
      })
    : null;
  const setTargets = stepShape ?? setShape;
  // dp_first_back_set_v1 — a main lift on the first day back after weeks off, unless he opens
  // lighter anyway. The lighter set itself waits for the day's final sets (openLighter).
  const firstBack = shapeEligible && !climbsToTop && getExerciseMetadata(engineEx.name)?.tier === 1
    && (rec as { returnDeload?: { session?: number } } | null)?.returnDeload?.session === 0;
  const targetSec = honorMetric ? METRIC_DEFAULT_SEC[metricType] : undefined;
  // Only on a lift with history: a cold start has no steps, its load is a seed.
  const recTrace = watched && rec && hasHistory
    ? buildRecTrace({
        raw: watched.raw,
        base: watched.base,
        final: rec as RecLike,
        plan: { kg: targetKg, reps: finalTargetReps },
        readinessScore,
      })
    : null;
  return {
    id: `${slug}-${idx}`,
    name: display.name,
    // English canonical name preserved for WP-5 substitution + DP/library keys.
    engineName: engineEx.name,
    ...(display.sub !== undefined ? { sub: display.sub } : {}),
    // Return-after-gap deload trims one working set on the comeback / ramp
    // (rec.setsAdjust, −1). Composes with the schedule layer's own recovery-aware
    // set count (engineEx.sets already reflects volume + recovery cuts) by
    // subtracting on top, floored at 1 so a session never drops below one set.
    // dp_sets_adjust_floor_two_v1 (founder 2026-11-16: "1 serie?"): the trim stops at
    // MIN_SETS_PER_EX like every other set cut — Pec Deck 2 → 1 on its return ramp
    // read as broken. An exercise the engine already gave 1 set keeps it.
    sets:
      rec && typeof rec.setsAdjust === 'number'
        ? Math.max(
          isEnabled('dp_sets_adjust_floor_two_v1') ? Math.min(engineEx.sets, MIN_SETS_PER_EX) : 1,
          engineEx.sets + rec.setsAdjust,
        )
        : engineEx.sets,
    targetReps: finalTargetReps,
    // R6c — the rep BAND for preview display ("10–15"). DP attaches repsRange on
    // every recommendation; targetReps stays the numeric per-set prefill target.
    // Suppressed for time/carry metrics (no rep band on a plank).
    ...(soreReps && sore ? { repsBand: `${Math.max(soreReps[0], sore.reps - 1)}–${Math.min(soreReps[1], sore.reps + 1)}` }
      : !honorMetric && !bwNext && rec && typeof (rec as { repsRange?: unknown }).repsRange === 'string'
      ? { repsBand: (rec as unknown as { repsRange: string }).repsRange }
      : {}),
    targetKg,
    ...(lighterDay ? { lighterDay } : {}),
    ...(setTargets ? { setTargets } : {}),
    ...(opener ? { openKg: opener.kg, ...(opener.reps ? { openReps: opener.reps } : {}) } : {}),
    ...(firstBack ? { firstBack: true as const } : {}),
    // Fix #4 — rest from the engine rest range (compound=MAX / isolation=MIN),
    // NOT the prior hardcoded 90 for every exercise.
    restSec: resolveRestSec(engineEx.restAs ?? engineEx.name, restRange),
    // Bodyweight flag + fraction so the UI + volume/PR math resolve the
    // effective load (bodyweight x fraction + targetKg added).
    ...(isBw ? { isBodyweight: true, bwFraction: bodyweightFraction(engineEx.name) } : {}),
    // #7 always-on metric data + the gated prescribed duration.
    metricType,
    ...(targetSec !== undefined ? { targetSec } : {}),
    // F5-W0 — carry the DP decision REASON (status + progression note) forward.
    // Already computed in `rec` above; historically dropped here. Additive +
    // byte-identical: no current consumer reads recReason (grep: 0 matches), so
    // every existing PlannedExercise consumer ignores it. CARRIED ONLY.
    ...(sore && targetKg < plannedKg ? { recReason: { status: hasHistory ? 'CONSOLIDATE' : 'INIT' } } : rec && rec.status
      ? {
          recReason: {
            status: !bwNext ? String(rec.status) : bwNext.last === 0 ? 'INIT' : bwNext.reps > bwNext.last ? 'CATCH UP' : 'ON TARGET',
            ...(bwNext
              ? { note: `Ultima data: ${bwNext.last} reps · azi ${bwNext.reps}.` }
              : rec.progressionNote !== undefined ? { note: rec.progressionNote } : {}),
            ...((rec as { returnDeload?: { lift?: boolean } }).returnDeload?.lift ? { liftBack: true as const } : {}),
          },
        }
      : {}),
    ...(recTrace && recTrace.length > 0 ? { recTrace } : {}),
    // F5-W0 — carry the strength-posterior UNCERTAINTY (sigma) + observation count.
    // DP._posteriorConfidence is a pure recompute from the e1RM log stream (no DB
    // write, driver-flag-independent), returning { sigma:null, n:0 } for a
    // cold-start / e1RM-ineligible exercise. One extra deterministic read; the
    // PRESCRIPTION (kg/reps/sets) above is untouched. CARRIED ONLY — nothing
    // consumes confidence yet.
    ...(rec ? { confidence: DP._posteriorConfidence(engineEx.name) } : {}),
    // #1/H — carry the active-probing calibration-set descriptor (flag
    // dp_active_probing_v1). DESCRIPTOR ONLY: getSmartRecommendation attaches
    // rec.activeProbe WITHOUT changing kg/reps/sets, so the prescription above is
    // byte-identical whether or not a probe is offered. The Workout UI renders it as
    // an OPT-IN affordance. Absent when the flag is off / posterior narrow / fatigued.
    ...(rec && rec.activeProbe && !sore
      ? { activeProbe: rec.activeProbe }
      : {}),
  };
}

/**
 * WP-5 moat substitution — build a ready-to-render PlannedExercise for an
 * alternative swapped IN for a blocked/refused exercise. Re-uses the SAME
 * prescription path as the initial plan (toPlannedExercise) so the alternative
 * arrives with a real DP / cold-start targetKg/targetReps/rest, then stamps the
 * substitution marker (`swapReason` → WorkoutPreview "Inlocuit · {motiv}").
 *
 * Reads experience (cold-start scaling) + live readiness (DP gate) at this
 * boundary — the same sources composePlannedWorkoutToday threads in — so a
 * mid-session swap is prescribed consistently with the rest of the session.
 * Rest range is not re-derived per swap (the goal-adaptation range needs the
 * full pipeline); restSec falls back to the engine default inside
 * toPlannedExercise (null restRange → 90s), which matches an un-planned swap.
 *
 * @param engineName English canonical name of the alternative
 * @param idx position in the session (id slug)
 * @param swapReason short RO reason surfaced in the display sub slot
 * @param prescribedSets the set count the REPLACED slot carried — the swap keeps
 *   the session's own volume decision instead of stamping a constant. Omitted /
 *   invalid → SWAP_FALLBACK_SETS (the legacy 3).
 * @param rungReps the reps of a body-weight version picked for him (dp/bodyweightLadder.js)
 */
export function buildSwappedExercise(
  engineName: string,
  idx: number,
  swapReason: string,
  prescribedSets?: number,
  rungReps?: { reps: number; last: number },
): PlannedExercise {
  const experienceEn = experienceToEngine(
    useOnboardingStore.getState().data.experience,
  );
  const readinessScore = readinessScoreForUser();
  // Same cold-start profile the main composer threads, so a swapped-in
  // alternative with no history is prescribed consistently (bodyweight-scaled).
  const coldStartProfile = {
    bodyweightKg: getCurrentWeightKg(),
    sex: useOnboardingStore.getState().data.sex,
  };
  // dp_swap_keeps_prescribed_sets_v1 (founder live 2026-08-28: "daca dadeam
  // replace... imi recomanda 3 seturi in loc de 2... adauga un set din burta").
  // The hardcoded 3 OVERWROTE whatever the pipeline had decided for that slot, so
  // a swap silently discarded the readiness scale, the deficit/energy volume cut,
  // the MRV ceiling and the time-budget trim — adding a set on a 2-set slot and
  // REMOVING one on a 4-set slot. Keep the slot's prescribed count; 3 stays the
  // honest fallback when the caller has no slot to quote (flag OFF → legacy).
  const sets =
    isEnabled('dp_swap_keeps_prescribed_sets_v1') &&
    Number.isFinite(prescribedSets) &&
    (prescribedSets as number) > 0
      ? Math.round(prescribedSets as number)
      : SWAP_FALLBACK_SETS;
  const dose = doseOf(engineName, zeroKgRows(engineName), clockNow());
  const ownReps = dose?.ownReps ?? rungReps ?? (slidesOwnReps(engineName) || availableEquipmentFor({
    equipmentProfile: useOnboardingStore.getState().data.equipmentProfile ?? [],
    bodyweightOnly: useWorkoutStore.getState().sessionBodyweightOnly,
  }, getMissingEquipment()).noStation
    ? ownRepsOf(engineName, { who: { ...coldStartProfile, experience: experienceEn, age: Number(useOnboardingStore.getState().data.age) || null }, rowsOf: zeroKgRows })
    : null);
  const planned = toPlannedExercise(
    { name: engineName, sets: dose ? Math.min(sets, dose.sets) : sets, ...(ownReps ? { ownReps } : {}) },
    idx,
    experienceEn,
    readinessScore,
    null,
    coldStartProfile,
  );
  // dp_swap_heavy_rest_v1 — a squat or leg press swapped in keeps the heavy-lift rest.
  const restSec = isEnabled('dp_swap_heavy_rest_v1') ? displayRestSec(engineName, [planned.restSec, planned.restSec]) : planned.restSec;
  return { ...planned, restSec, swapReason };
}

// Secunde estimate per set de lucru (timp sub tensiune + re-rack/cretat/micro-
// pauze/check forma). Calibrat 2026-06-10 pe sesiunile reale Daniel: 40s subevalua
// executia reala a unui set; 50s aduce 7ex in 55-70 min si 8ex in 65-80 min.
export const SET_WORK_SEC = 50;
// Tranzitie/setup per EXERCITIU (mers la aparat, schimbat greutatile, reglat
// banca, gasit un loc liber). SET_WORK_SEC + restSec acopera doar timpul DIN
// cadrul unui exercitiu; aceasta constanta adauga timpul DINTRE exercitii pe care
// estimarea il rata. Calibrat 2026-06-10: ~105s o medie reala pentru o sala plina.
const EXERCISE_TRANSITION_SEC = 105;

/**
 * Tonajul planificat REAL (kg) — suma sets × targetReps × targetKg peste
 * exercitiile prescrise. Inlocuieste hardcode-ul volumeKg:0 din engine (care
 * facea WorkoutPreview sa arate "0 kg"). Returns null cand NU exista exercitii
 * (sau toate cu greutate 0, ex: bodyweight) → caller cade pe fallback-ul UI.
 * Pure. Rotunjit la kg.
 */
export function computePlannedVolumeKg(
  exercises: ReadonlyArray<{
    sets: number;
    targetReps: number;
    targetKg: number;
    isBodyweight?: boolean;
    bwFraction?: number;
    engineName?: string;
  }>,
  bodyweightKg: number | null = null,
): number | null {
  if (!Array.isArray(exercises) || exercises.length === 0) return null;
  const bw = Number(bodyweightKg);
  const hasBw = Number.isFinite(bw) && bw > 0;
  let total = 0;
  for (const ex of exercises) {
    const sets = Number(ex.sets);
    const reps = Number(ex.targetReps);
    const added = Number(ex.targetKg);
    // Bodyweight: effective load = bodyweight x fraction + added. Loaded: kg as
    // entered. A pure-bodyweight set (added 0) now contributes REAL tonnage
    // (bodyweight x reps x sets) instead of 0 — the old bug under-counted it.
    const kg = ex.isBodyweight
      ? (hasBw ? bw * (Number(ex.bwFraction) || 0) : 0) + (Number.isFinite(added) ? added : 0)
      : loadOf(ex.engineName, added);
    if (Number.isFinite(sets) && Number.isFinite(reps) && Number.isFinite(kg)) {
      total += sets * reps * kg;
    }
  }
  // Tonaj 0 (toate bodyweight / greutati 0) → null ca UI sa cada pe fallback,
  // NU sa afiseze "0 kg" (acelasi simptom pe care il reparam).
  return total > 0 ? Math.round(total) : null;
}

/**
 * Durata estimata (minute) REAL din volumul de seturi: fiecare set ~ SET_WORK_SEC
 * de lucru + restSec de odihna, sumat peste exercitii, plus incalzirea. Inlocuieste
 * hardcode-ul estimatedDurationMin:50 din engine. Returns null cand fara exercitii
 * → caller cade pe fallback. Pure. Rotunjit la minut.
 */
export function computeEstimatedDurationMin(
  exercises: ReadonlyArray<{ sets: number; restSec: number }>,
  warmupMin: number = 0,
): number | null {
  if (!Array.isArray(exercises) || exercises.length === 0) return null;
  let totalSec = 0;
  let countedExercises = 0;
  for (const ex of exercises) {
    const sets = Number(ex.sets);
    const restSec = Number(ex.restSec);
    if (Number.isFinite(sets) && sets > 0) {
      const rest = Number.isFinite(restSec) ? restSec : 0;
      totalSec += sets * (SET_WORK_SEC + rest);
      // Tranzitia/setup INTRE exercitii (mers la aparat, incarcat discuri) pe care
      // doar sets×(work+rest) o rata → timp real de sala mai onest.
      countedExercises += 1;
    }
  }
  if (totalSec <= 0) return null;
  totalSec += countedExercises * EXERCISE_TRANSITION_SEC;
  const warmup = Number.isFinite(warmupMin) && warmupMin > 0 ? warmupMin : 0;
  return Math.round(totalSec / 60) + Math.round(warmup);
}

/**
 * dp_pace_duration_v1 (founder 2026-11-16: Andura said 49 min for his Monday, he took
 * 72) — the user's own pace: the median of real durationMin / this estimator's minutes
 * over his last 8 logged sessions (each re-estimated from its logged sets with today's
 * rest band). Needs 4 usable sessions (≥15 min, ≥6 sets); clamped to [0.8, 1.8]; else `unknown`.
 * Display only — the time-budget trim keeps the standard estimate. Pure.
 */
export function personalPaceFactor(
  sessions: ReadonlyArray<{ durationMin?: number; exercises?: ReadonlyArray<{ engineName?: string; exerciseName?: string; sets?: ReadonlyArray<unknown> }> }>,
  restRange: readonly [number, number] | null,
  unknown: number = 1,
): number {
  const ratios: number[] = [];
  for (const s of sessions.slice(-8)) {
    const real = Number(s?.durationMin);
    const exs = (s?.exercises ?? []).map((e) => ({
      sets: Array.isArray(e?.sets) ? e.sets.length : 0,
      restSec: resolveRestSec(String(e?.engineName ?? e?.exerciseName ?? ''), restRange),
    }));
    if (!(real >= 15) || exs.reduce((n, e) => n + e.sets, 0) < 6) continue;
    const est = computeEstimatedDurationMin(exs);
    if (est !== null && est > 0) ratios.push(real / est);
  }
  if (ratios.length < 4) return unknown;
  ratios.sort((a, b) => a - b);
  const mid = Math.floor(ratios.length / 2);
  const median = ratios.length % 2 ? ratios[mid]! : (ratios[mid - 1]! + ratios[mid]!) / 2;
  return Math.min(1.8, Math.max(0.8, median));
}
/** An exercise whose primary group has NO weekly minimum (MEV 0: abs, forearms). */
function hasNoWeeklyMinimum(e: TrimmableExercise): boolean {
  const g = (getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string } | null)?.muscle_target_primary;
  if (!g) return false;
  const en = BIG11_RO_TO_EN_MAP[g as keyof typeof BIG11_RO_TO_EN_MAP];
  return (en ? ISRAETEL_BASELINES[en as keyof typeof ISRAETEL_BASELINES]?.MEV ?? 0 : 0) === 0;
}

/**
 * dp_pace_trim_v1 — while the session is over `capMin` in the user's own minutes
 * (standard estimate × pace), drop exercises whose primary group has NO weekly minimum
 * (MEV 0: abs, forearms), last first, never below MIN_EXERCISES_FLOOR exercises. Groups
 * with an MEV are never touched. Pace ≤ 1 → unchanged. Pure.
 */
export function dropNoMinimumOverCap(
  exercises: ReadonlyArray<TrimmableExercise>,
  warmupMin: number,
  pace: number,
  capMin: number,
  // dp_abs_direct_v1 — an exercise the plan placed on purpose (today's ab slot) is held.
  isHeld?: (list: ReadonlyArray<TrimmableExercise>, idx: number) => boolean,
): TrimmableExercise[] {
  let out = [...exercises];
  if (!(pace > 1)) return out;
  const realMin = (xs: TrimmableExercise[]): number => (computeEstimatedDurationMin(xs, warmupMin) ?? 0) * pace;
  for (let i = out.length - 1; i >= 0 && realMin(out) > capMin; i--) {
    const e = out[i];
    if (e && hasNoWeeklyMinimum(e) && !isHeld?.(out, i) && out.length > MIN_EXERCISES_FLOOR) out = out.filter((_, j) => j !== i);
  }
  return out;
}


// ── Persona-aware session TIME budget (rest-inclusive) ─────────────────────
// The chassis sizes a session from the weekly volume budget (exercise count
// [4,8] × sets [2,5]) but never bounds the resulting session DURATION, so a
// high-volume day could run ~2.5-3h. A real coach caps the session at a time
// budget; rest periods dominate that time (a heavy compound rests 2-3 min
// between sets), so the cap is measured on the REST-INCLUSIVE duration
// (computeEstimatedDurationMin) — NOT a work-only estimate.
//
// Hard caps (minutes) per persona — older / less-recovered trainees tolerate a
// shorter session (recovery + adherence), a trained Marius a longer one. The
// soft TARGET (~cap − 15) is the comfortable mid-band the trim aims for; the
// HARD cap is the absolute ceiling the trim guarantees the session lands under.
// null / unknown persona → gigica (conservative middle, mirrors resolvePersonaId).
const PERSONA_TIME_CAP_MIN: Readonly<Record<string, number>> = {
  maria: 60,
  gigica: 75,
  marius: 90,
};
const TIME_TARGET_OFFSET_MIN = 15; // soft target = hard cap − this
// Absolute sanity ceiling for an EXPLICIT user time budget (founder 2026-08-28:
// "degeaba ma intreaba andura cat timp am... ca tot imi da sub 60 min"). The
// persona cap is a DEFAULT for someone who never said anything — once the user
// states a budget, that is the honest ceiling; only this hard bound still applies
// (a mis-tap of 600 min must not compose a 10-hour session). Volume safety stays
// where it belongs downstream: the MRV ceiling + per-muscle budgets.
const ABSOLUTE_SESSION_CAP_MIN = 120;
const DEFAULT_PERSONA_TIME_CAP_MIN = PERSONA_TIME_CAP_MIN.gigica ?? 75;

// Trim floor — never gut the session below a real workout. A trimmed group
// re-surfaces as lagging next session (M2 weakness amplification + M1 recovery
// re-prioritize it), so trimming today is SAFE and self-correcting; the floor
// only stops the trim from producing a stub.
// Fallback set count for a swap whose caller cannot quote the replaced slot (the
// legacy hardcode — kept only as the honest unknown case, see buildSwappedExercise).
const SWAP_FALLBACK_SETS = 3;
const MEV_TOPUP_MAX_MIN = 75;  // founder: no day over ~75 min in his own pace
const KEPT_DAY_MAX_MIN = 90;  // over 60 on four kept days: no day over this, the weekly minimums included
const MIN_EXERCISES_FLOOR = 4; // never below ~4 exercises
const MIN_SETS_PER_EX = 2;     // never below MIN_SETS (matches chassis clamp)
const MIN_SESSION_MIN = 25;    // never trim below a ~25min session
const COMPOUND_MIN_SETS = 3;   // last-resort floor for the TOP compound (idx 0)

// HARD user time-cap floor (dp_hard_time_cap_v1) — when the USER explicitly states
// a tight session budget (workoutStore.sessionTimeBudgetMin), the persona floor
// above stops the trim short of the stated minutes (4 heavy compounds at 3 sets
// with 180s rests is ~52min and never reaches a 35-min cap). For a USER-SET hard
// cap ONLY, the floor is allowed to pierce DOWN to these tighter bounds so the
// session actually fits: a real compound-dense ~35-min session is 3 exercises at
// ~2 sets (supersets), NOT 1 token lift. The FOCUS is still protected by the
// focus-floor drop-guard; these are the absolute lower bounds the trim respects.
const HARDCAP_MIN_EXERCISES = 3; // user-hard-cap floor — never below 3 exercises
const HARDCAP_MIN_SETS = 2;      // user-hard-cap floor — never below 2 working sets
const HARDCAP_MIN_SESSION_MIN = 20; // user-hard-cap session floor (a real 3x2 superset day)

/** Resolve the per-persona HARD time cap (minutes) — the absolute ceiling the
 * trim guarantees. Unknown persona → gigica (conservative). Pure. */
export function personaTimeCapMin(personaId: string | null | undefined): number {
  if (typeof personaId === 'string' && personaId in PERSONA_TIME_CAP_MIN) {
    return PERSONA_TIME_CAP_MIN[personaId]!;
  }
  return DEFAULT_PERSONA_TIME_CAP_MIN;
}

/** Soft TARGET session length (minutes) = hard cap − TIME_TARGET_OFFSET_MIN —
 * the comfortable mid-band (e.g. marius ~75). Floored at MIN_SESSION_MIN so the
 * target never drops below the session floor. Pure. */
export function personaTimeTargetMin(personaId: string | null | undefined): number {
  return Math.max(MIN_SESSION_MIN, personaTimeCapMin(personaId) - TIME_TARGET_OFFSET_MIN);
}

// Per-session-type FATIGUE factor scaling the flat persona cap. Not all minutes
// cost the same: a leg / lower-body day is far more systemically fatiguing per
// minute than an arms / upper day — heavy squat / leg-press load the CNS hard,
// drive whole-body systemic fatigue, and demand long inter-set rests. So the
// effective time ceiling must be LOWER for high-fatigue session types (2h of
// legs is more tiring than 2h of upper). FULL-body sits in between: taxing, but
// the load is distributed across the body rather than concentrated. UPPER / PUSH
// / PULL move smaller muscles with less systemic cost → no reduction. Unknown /
// missing type → 1.0 (graceful: identical to the flat-cap behavior).
const CLUSTER_FATIGUE_FACTOR: Readonly<Record<string, number>> = {
  LEGS: 0.8,  // most fatiguing — heavy lower-body compounds, CNS + systemic load
  LOWER: 0.8, // synonym of LEGS in the engine's session tags
  FULL: 0.9,  // taxing but distributed across the whole body
  UPPER: 1.0, // smaller muscles, less systemic cost
  PUSH: 1.0,
  PULL: 1.0,
};
const DEFAULT_CLUSTER_FATIGUE_FACTOR = 1.0; // unknown/missing → no reduction

/** Per-session-type fatigue multiplier for the time cap. Legs/lower (0.80) <
 * full (0.90) < upper/push/pull (1.00). Unknown/missing → 1.0 (graceful, no
 * reduction → identical to the flat cap). Case-insensitive on the engine tag.
 * Pure. */
export function clusterFatigueFactor(sessionType: string | null | undefined): number {
  if (typeof sessionType !== 'string') return DEFAULT_CLUSTER_FATIGUE_FACTOR;
  const key = sessionType.toUpperCase();
  return key in CLUSTER_FATIGUE_FACTOR
    ? CLUSTER_FATIGUE_FACTOR[key]!
    : DEFAULT_CLUSTER_FATIGUE_FACTOR;
}

// ── F6c #12 — STIMULUS-per-minute optimizer (F6c spec §7) ───────────────────
// The trim below is BLIND tail-first: it drops the positionally-LAST exercise
// among the trimmable tail, optimizing for priority order, NOT training-value-
// per-minute — so a short "27-min legs" day can lose a high-stimulus compound to a
// low-density isolation merely because the compound sits later. #12 DEEPENS the
// drop decision (it does NOT replace the trim): among the TRIMMABLE tail it drops
// the LOWEST stimulus-per-minute candidate instead of strictly the last, so the
// remaining session is DENSER. The FRONT (priority/weak — kept at the head by
// prioritizeWeakGroups) is still never dropped, and every floor still holds.
//
// stimulusScore reuses signals already loaded — NO new data source: a compound
// (COMPOUND_EX) scores higher than an isolation, and a wider muscle-target breadth
// (primary + secondary, getExerciseMetadata) adds to the score. UNVERIFIED weighting
// (spec §9) — the constants are a Daniel/research sanity-check item before the flag
// flips ON; the SHAPE (compound + breadth = more stimulus) is the verified principle.
const STIMULUS_COMPOUND_BONUS = 2; // a compound carries more systemic stimulus
const STIMULUS_PER_SECONDARY = 0.5; // each extra muscle worked adds stimulus breadth
const STIMULUS_BASE = 1; // an isolation single-muscle baseline

/** A coarse training-VALUE score for an exercise: compound vs isolation + muscle-
 * target breadth (primary + secondary). Reuses the library metadata already loaded.
 * UNVERIFIED weighting (spec §9). Pure. */
export function stimulusScore(engineName: string | undefined | null): number {
  const name = typeof engineName === 'string' ? engineName : '';
  let score = STIMULUS_BASE;
  if (COMPOUND_EX.includes(name)) score += STIMULUS_COMPOUND_BONUS;
  const meta = getExerciseMetadata(name) as {
    muscle_target_secondary?: unknown;
  } | null;
  const secondary = meta && Array.isArray(meta.muscle_target_secondary)
    ? meta.muscle_target_secondary.length
    : 0;
  score += secondary * STIMULUS_PER_SECONDARY;
  return score;
}

/** Stimulus-PER-MINUTE for one exercise = stimulusScore / its rest-inclusive minute
 * cost (computeEstimatedDurationMin on the single exercise). Higher = denser
 * training value. A zero/invalid minute cost → score itself (avoid div-by-zero;
 * a 0-set row is already protected by the floor). Pure. */
export function stimulusPerMin(ex: TrimmableExercise): number {
  const minutes = computeEstimatedDurationMin([ex], 0) ?? 0;
  const score = stimulusScore(ex.engineName ?? ex.name);
  return minutes > 0 ? score / minutes : score;
}

type TrimmableExercise = PlannedExercise;

// #1 (Daniel coach audit 2026-06-10) — a MAIN lift's working sets must not be cut
// below 3 by the volume reducers (the deficit/readiness set-scalers + the time-budget
// trim). His live v-taper push (goal=slabire → deficit) had the chest PRESS cut to 2
// while the emphasized shoulder kept its volume: the deficit/readiness scalers + the
// trim all floored at MIN_SETS_PER_EX (2), not compound-aware. A real coach in a cut
// sheds ACCESSORY/isolation volume + drops tail work but keeps each major group's
// press/pull/hinge at a real 3-set effective dose (load preserves muscle; volume is
// trimmed off the fluff, not the main lift). So a tier-1 compound floors at 3.
function compoundSetFloor(ex: TrimmableExercise): number {
  const tier = (getExerciseMetadata(ex.engineName ?? ex.name) as { tier?: number } | null)?.tier;
  return tier === 1 || ex.keepsSets ? COMPOUND_MIN_SETS : MIN_SETS_PER_EX;
}
// The trim's per-position floor: idx 0 (the day's lead compound) always 3; any other
// tier-1 compound also 3; isolations MIN_SETS_PER_EX.
//
// hardCap (dp_hard_time_cap_v1, user-set sessionTimeBudgetMin) — when a USER explicitly
// states a tight budget, the compound's 3-set floor stops the trim short of the stated
// minutes (4 compounds × 3 sets × 180s rest ≈ 52min never reaches 35). For a user hard
// cap ONLY, EVERY position floors at HARDCAP_MIN_SETS (2) — including the lead compound —
// so the session can shave to a real ~2-set superset density that fits the user's minutes.
// hardCap=false → the persona-cap behavior is byte-identical (idx 0 / tier-1 → 3).
function trimSetFloor(ex: TrimmableExercise, idx: number, hardCap: boolean): number {
  if (hardCap) return HARDCAP_MIN_SETS;
  return idx === 0 ? COMPOUND_MIN_SETS : compoundSetFloor(ex);
}

// FOCUS-FLOOR DROP-GUARD (dp_split_rebalance_v1) — build the predicate the time-budget
// trim consults so a slot-starved full-body FOCUS day never gets a maintained MAJOR
// region zeroed by the BLIND tail-first drop. The buildSession slot-guarantee places a
// floor slot for each de-emphasized major region + each emphasized arm head, but those
// land in the TAIL (compounds lead), so the time-trim was dropping the sole leg / sole
// biceps slot — the exact orphan the /10 eval flagged (v-taper legs=0, arms biceps=0).
//
// Two protected notions, each evaluated against the trim's CURRENT list so a region with
// a SURPLUS still yields it (only the LAST slot is held):
//  • a de-emphasized REGION (v-taper/upper → legs = quads+hams+glutes+calves) keeps ≥1
//    slot of the WHOLE region;
//  • a SIGNATURE GROUP kept individually (arms → biceps + triceps, so the 2nd arm head
//    is never squeezed out by the 1st).
// The group of an exercise is its library muscle_target_primary (RO Big-11). Returns
// null when there is nothing to protect (balanced / no de-emphasis & not arms) → the
// trim runs byte-identical. RO group keys.
const ARMS_SIGNATURE_GROUPS: ReadonlyArray<string> = ['biceps', 'triceps'];
function buildFocusFloorDropGuard(
  focusPreset: string | null | undefined,
  // #R6b — spate (disc/lower-back) injury active this session. When true, the
  // hamstring leg-curl guarantee (sessionBuilder) seated a spine-neutral Leg Curl as
  // the ONLY safe hamstring mover (the whole hinge/erector family is excluded). It
  // lands in the tail (an isolation behind the lead compounds), so the blind tail-
  // first time-trim would drop it → re-orphan hamstrings (the 14/32 p7 hams=0). Hold
  // its LAST hams slot here so the backfill survives the trim. Off → no extra hold.
  spateInjured = false,
  // #LEG posterior+quad floor (dp_posterior_chain_floor_v1, FULL day). The
  // sessionBuilder floor seats a quad AND a posterior (hams|glutes) mover so a
  // full-body day never zeroes legs under an upper focus. Both land in the tail
  // (isolations/secondary compounds behind the lead presses), so the de-emphasized
  // REGION guard above (which holds only the region's single LAST slot) would yield
  // one of them and the time-trim would re-orphan it (the quad: it sorts positionally
  // last → dropped while the glute drive survives). When true, protect the LAST quad
  // slot AND the LAST posterior slot INDEPENDENTLY so the trim keeps both halves of
  // the posterior chain. false → no extra hold → byte-identical.
  posteriorFloorFull = false,
  // #WIDTH lateral-delt guarantee (dp_lateral_delt_guarantee_v1). On a v-taper/shoulders
  // focus the sessionBuilder guarantee seats a direct LATERAL raise (the #1 width driver)
  // when the umeri work was OHP-only. It lands in the TAIL (a tier-2 isolation behind the
  // lead press), and the emphasized-umeri guard below only holds ONE umeri slot — which the
  // OHP (placed first) already satisfies, so the blind tail-first trim drops the lateral and
  // re-creates the OHP-only day. When true, protect the LAST lateral-raise slot specifically
  // (a surplus 2nd lateral still yields) so the width driver survives the trim. Mirrors the
  // #R6b leg-curl hold. false → no extra hold → byte-identical.
  lateralDeltGuard = false,
  // CALF DELIVERY FLOOR (dp_calf_delivery_floor_v1, LEG day). The sessionBuilder calf
  // floor seats >=1 calf slot on a leg-training day to honor the MEV-floored budget, but a
  // calf raise is a tail ISOLATION (behind the lead leg compounds) so on a tight-time forta
  // leg day the blind tail-first trim drops it → re-orphans calves (forta freq-4/5 calves 0
  // even after the seat). When true, protect the LAST calf slot (a surplus 2nd calf still
  // yields) so the maintained calf survives the trim. Mirrors the #R6b leg-curl /
  // posterior-floor holds. false → no extra hold → byte-identical.
  calfDeliveryGuard = false,
): ((list: ReadonlyArray<TrimmableExercise>, idx: number) => boolean) | null {
  // Region = the de-emphasized groups as ONE protected region (keep ≥1 of the set).
  const region = [...resolveDeEmphasizedGroups(focusPreset)];
  // Per-group protected signatures: arms keeps biceps + triceps individually.
  const perGroup = focusPreset === 'arms' ? [...ARMS_SIGNATURE_GROUPS] : [];
  // EMPHASIZED-SIGNATURE LEAD (2026-06-13) — the user's emphasized look groups must
  // remain the day's volume signature, so the blind tail-first trim never drops the
  // emphasized width work below a NON-focus competitor. A shoulders focus's UPPER/PUSH
  // day otherwise loses its lateral + rear-delt (the tail, behind the compounds) to the
  // trim while two back compounds survive → back ~12 out-volumes umeri ~6 (eval p7/p9
  // @4-5d INVERTED). The emphasized group's slot is held whenever dropping it would let
  // its count fall to OR below the largest non-emphasized group's count, so the focus
  // leads on slot-count (and thus weekly volume). Non-focus tail accessories are dropped
  // instead; the cap is still met via set-shaves.
  //
  // SCOPED to the UPPER-BODY emphasized groups (umeri/piept/spate) — the only ones that
  // compete on an UPPER/PUSH day where this trim runs. A LEG-emphasized focus (lower)
  // earns its lead from the SPLIT's day allocation (more leg days), NOT the trim, and
  // protecting legs on a lower-focus FULL day would instead drop the sole delt slot
  // (zeroing a non-focus major) — so leg groups are deliberately excluded here. RO keys.
  const UPPER_BODY_EMPH = new Set(['umeri', 'piept', 'spate']);
  const emphSet = new Set(
    [...resolveEmphasizedGroups(focusPreset)].filter((g) => UPPER_BODY_EMPH.has(g)),
  );
  if (
    region.length === 0 && perGroup.length === 0 && emphSet.size === 0
    && !spateInjured && !posteriorFloorFull && !lateralDeltGuard && !calfDeliveryGuard
  ) {
    return null;
  }
  const groupOf = (ex: TrimmableExercise): string | undefined =>
    (getExerciseMetadata(ex.engineName ?? ex.name) as
      { muscle_target_primary?: string } | null)?.muscle_target_primary;
  // #R6b — a spine-neutral leg curl (movementKey token `leg-curl` = knee flexion, no
  // axial load) is the ONLY safe hamstring mover under a spate exclusion. Detected by
  // the SAME movementKey vocabulary buildSession uses so the protection never drifts.
  const isLegCurl = (ex: TrimmableExercise): boolean => {
    const name = ex.engineName ?? ex.name;
    const meta = getExerciseMetadata(name);
    return movementKey(name, meta).split('::')[1] === 'leg-curl';
  };
  // #WIDTH — a direct LATERAL raise (the side-delt width driver) detected by the SAME
  // side_delt tag derivation buildSession's guarantee uses, so the protection never drifts.
  const isLateral = (ex: TrimmableExercise): boolean => {
    const name = ex.engineName ?? ex.name;
    const meta = getExerciseMetadata(name);
    return deriveExerciseTags(name, meta, movementKey).has('side_delt');
  };
  const regionSet = new Set(region);
  return (list, idx) => {
    // #WIDTH lateral-delt hold: protect the LAST direct lateral-raise slot so the
    // sessionBuilder width-driver guarantee survives the tail-first trim (a surplus 2nd
    // lateral still yields). Evaluated first so it holds regardless of group resolution.
    if (lateralDeltGuard && isLateral(list[idx]!)) {
      const lateralCount = list.reduce((n, e) => n + (isLateral(e) ? 1 : 0), 0);
      if (lateralCount <= 1) return true;
    }
    const g = groupOf(list[idx]!);
    // CALF delivery floor hold: protect the LAST calf (gambe) slot so the sessionBuilder
    // calf-delivery floor survives the tail-first trim (a surplus 2nd calf still yields).
    if (calfDeliveryGuard && g === 'gambe') {
      const calfCount = list.reduce((n, e) => n + (groupOf(e) === 'gambe' ? 1 : 0), 0);
      if (calfCount <= 1) return true;
    }
    // (d) spate-injury hamstring backfill: protect the LAST spine-neutral leg-curl
    //     slot so the trim cannot re-orphan hamstrings (a surplus 2nd leg curl still
    //     yields). Evaluated before the group gate so it holds regardless of how the
    //     leg curl's primary group resolves in the library.
    if (spateInjured && isLegCurl(list[idx]!)) {
      const legCurlCount = list.reduce((n, e) => n + (isLegCurl(e) ? 1 : 0), 0);
      if (legCurlCount <= 1) return true;
    }
    if (!g) return false;
    // #LEG posterior+quad floor: on a FULL day under the floor, hold the LAST QUAD
    // slot AND the LAST POSTERIOR (hams|glutes) slot INDEPENDENTLY (not collapsed into
    // the one-slot region guard) so the trim cannot re-orphan either half. A surplus
    // 2nd quad / 2nd posterior slot still yields. Evaluated before the de-emphasized
    // region gate (which would otherwise treat the two leg halves as interchangeable).
    if (posteriorFloorFull) {
      if (g === 'picioare-quads') {
        const quadCount = list.reduce((n, e) => n + (groupOf(e) === 'picioare-quads' ? 1 : 0), 0);
        if (quadCount <= 1) return true;
      }
      if (g === 'picioare-hamstrings' || g === 'fese') {
        const postCount = list.reduce((n, e) => {
          const eg = groupOf(e);
          return n + (eg === 'picioare-hamstrings' || eg === 'fese' ? 1 : 0);
        }, 0);
        if (postCount <= 1) return true;
      }
      // SYMMETRY (no NEW orphan): seating the quad + posterior floor on a slot-starved
      // micro full-body day (1-2 day weeks: effectiveSessionSize 5-6) can push the
      // session one slot over its size; the time-trim then drops the lowest-priority
      // TAIL — which would be a small UPPER major's ONLY slot (a chest-focus 2d day's
      // sole rear-delt / sole back row). The legs floor must NEVER cost another major
      // its last slot. So under the floor, also hold the LAST slot of each trained UPPER
      // MAJOR (chest / back / shoulders); the trim drops a genuine SURPLUS (a 2nd chest
      // press) instead, and if none exists the session is left slightly over the cap
      // (the documented MIN_SESSION_MIN / step-4 fallback) rather than orphan a major.
      if (g === 'piept' || g === 'spate' || g === 'umeri') {
        const majorCount = list.reduce((n, e) => n + (groupOf(e) === g ? 1 : 0), 0);
        if (majorCount <= 1) return true;
      }
    }
    // (a) per-group signature floor: this group's LAST slot is protected.
    if (perGroup.includes(g)) {
      const count = list.reduce((n, e) => n + (groupOf(e) === g ? 1 : 0), 0);
      if (count <= 1) return true;
    }
    // (b) de-emphasized region floor: the region's LAST slot (any region group) is
    //     protected — dropping it would zero the whole maintained region.
    if (regionSet.has(g)) {
      const regionCount = list.reduce((n, e) => {
        const eg = groupOf(e);
        return n + (eg && regionSet.has(eg) ? 1 : 0);
      }, 0);
      if (regionCount <= 1) return true;
    }
    // (c) emphasized-signature lead: an emphasized group keeps enough slots to stay
    //     the day's volume leader — hold its slot while dropping it would tie/trail
    //     the largest NON-emphasized group on the current list. (A surplus emphasized
    //     slot beyond that lead still yields, so the cap can be met.)
    if (emphSet.has(g)) {
      const counts = new Map<string, number>();
      for (const e of list) {
        const eg = groupOf(e);
        if (eg) counts.set(eg, (counts.get(eg) ?? 0) + 1);
      }
      const emphCount = counts.get(g) ?? 0;
      let maxNonEmph = 0;
      for (const [grp, n] of counts) {
        if (!emphSet.has(grp) && n > maxNonEmph) maxNonEmph = n;
      }
      // Dropping this slot → emphCount-1; protect while that would not stay strictly
      // above the largest non-focus group (the emphasized region must LEAD).
      if (emphCount - 1 <= maxNonEmph) return true;
    }
    return false;
  };
}

/**
 * Bound a built session by a persona-aware TIME budget (rest-inclusive).
 *
 * When the session's rest-inclusive duration (computeEstimatedDurationMin)
 * exceeds the persona HARD cap, trim volume until it fits — shaving sets from /
 * dropping the LOWEST-priority exercises FIRST. The session list is already
 * priority-ordered (buildSession → prioritizeWeakGroups puts weak / priority /
 * imbalance-corrected groups at the FRONT), so the trim walks the TAIL and never
 * touches the front: priority/weak groups always survive ("the whole workout
 * optimized and maximized, don't gut the important part").
 *
 * Trim order is COMPOUND-PROTECTIVE — it removes whole TAIL accessories before
 * it ever crushes the FRONT compounds' set counts, so a tight cap yields 2-3
 * REAL lifts (e.g. ~[4,3]) instead of a flat [2,2,2,2,2] of token exercises.
 * Repeated until duration ≤ cap or a floor is hit:
 *   1. Stop once the projected session would fall under MIN_SESSION_MIN.
 *   2. Shave ONE set off the LAST exercise IF it still has > MIN_SETS_PER_EX
 *      (gentle single-set shaves for small overshoots — tail first).
 *   3. ELSE (last exercise already at the set floor) DROP the LAST exercise,
 *      but only while length > MIN_EXERCISES_FLOOR. Dropping tail accessories
 *      keeps the front compounds at full set counts.
 *   4. ELSE (at the exercise floor AND last exercise at the set floor) as a
 *      LAST RESORT shave the last exercise above its floor scanning from the
 *      end — but never shave index 0 (top compound) below COMPOUND_MIN_SETS.
 *      If nothing remains shavable/droppable, break (accept a session slightly
 *      over the cap; MIN_SESSION_MIN keeps the chassis minimum alive — M1/M2
 *      re-balance over the week).
 *
 * Pure + deterministic: same persona + warmup + exercises → identical result.
 * No random, no wall-clock. A session already under the cap (or a tiny/empty
 * one the floor protects) is returned UNCHANGED.
 *
 * @param exercises priority-ordered planned exercises (front = highest priority)
 * @param warmupMin warmup minutes folded into the rest-inclusive duration
 * @param capMin persona hard time cap (minutes)
 */
export function trimSessionToTimeBudget(
  exercises: ReadonlyArray<TrimmableExercise>,
  warmupMin: number,
  capMin: number,
  // FOCUS-FLOOR DROP-GUARD (dp_split_rebalance_v1) — when supplied, an exercise that
  // is the LAST remaining carrier of a protected MAJOR-muscle REGION (a de-emphasized
  // region the slot-guarantee maintained at its floor) or a protected SIGNATURE GROUP
  // (arms → biceps/triceps) must NOT be dropped by step 3: dropping the sole leg /
  // sole biceps slot on a slot-starved full-body FOCUS day is exactly the orphan the
  // /10 eval flagged. The guard ONLY blocks the DROP step (sets can still be shaved to
  // the floor); the trim still meets the time cap via set-shaves + dropping NON-protected
  // tail work. undefined (flag OFF / balanced / no de-emphasis) → no protection →
  // byte-identical to the pre-guard trim. `dropProtected(list, idx)` returns true when
  // removing list[idx] would orphan a protected region/group in the CURRENT list.
  dropProtected?: (list: ReadonlyArray<TrimmableExercise>, idx: number) => boolean,
  // HARD USER TIME-CAP (dp_hard_time_cap_v1) — true when `capMin` is a USER-STATED hard
  // budget (workoutStore.sessionTimeBudgetMin), distinct from the persona-derived cap.
  // The persona cap keeps a comfortable floor (>=4 ex / per-position sets / >=25min) so a
  // high-volume day trims to a REAL session, never a stub — a GOOD default. But that floor
  // STOPS the trim short of a tight user budget (4 heavy compounds at 3 sets, 180s rests
  // ≈ 52min never reaches 35), the /10 eval's "~50% over a hard 35-min cap" defect. When
  // true, the floors PIERCE down to HARDCAP_MIN_EXERCISES (3) / HARDCAP_MIN_SETS (2) /
  // HARDCAP_MIN_SESSION_MIN (20) so the session actually FITS the user's minutes — a real
  // compound-dense ~35-min superset day, not a stub. The FOCUS is still protected: the
  // drop-guard above keeps the focus / maintained-major's last slot present even in the
  // shrunk session. false / omitted → the persona-cap floor (byte-identical pre-fix trim).
  hardCap: boolean = false,
  // dp_time_left_v1 — the REST of a running session, ordered by what matters most this week
  // (timeLeft.ts): strictly from the tail, down to one exercise, and that one down to one set.
  restOfSession: boolean = false,
): TrimmableExercise[] {
  const out: TrimmableExercise[] = exercises.map((e) => ({ ...e }));
  if (out.length === 0) return out;

  // Hard-cap-aware floors: a USER-stated tight budget pierces the persona floor so the
  // session fits the stated minutes; otherwise the persona floor holds (byte-identical).
  const minExercises = restOfSession ? 1 : hardCap ? HARDCAP_MIN_EXERCISES : MIN_EXERCISES_FLOOR;
  const minSessionMin = restOfSession ? 0 : hardCap ? HARDCAP_MIN_SESSION_MIN : MIN_SESSION_MIN;

  // F6c #12 — when ON, the DROP step (3) removes the lowest stimulus/min tail
  // candidate instead of strictly the positional last (denser remaining session).
  // OFF → strict tail-first (out.pop) → byte-identical.
  const stimulusTrimOn = !restOfSession && isEnabled('dp_stimulus_per_min_v1');
  const noMinimumFirst = !restOfSession && isEnabled('dp_trim_no_minimum_first_v1');
  // No guard supplied (flag OFF / no focus) → a predicate that protects NOTHING, so
  // every branch below is byte-identical to the pre-guard trim.
  const isDropProtected =
    typeof dropProtected === 'function'
      ? dropProtected
      : () => false;

  // computeEstimatedDurationMin returns null only for an empty/zero session;
  // the floor protects that (we never trim a session already at/under floor).
  const duration = (list: ReadonlyArray<TrimmableExercise>): number =>
    computeEstimatedDurationMin(list, warmupMin) ?? 0;

  // Deterministic guard — every pass either shaves one set or drops one
  // exercise (both monotonic volume reductions), so the loop strictly shrinks
  // each pass; the bound is a hard ceiling against any future non-monotonic
  // edit (never an expected exit). The drop path can run once per exercise on
  // top of the per-exercise set shaves, so the bound scales with both.
  let guard = 0;
  const maxIterations = out.length * 10 + 10;

  while (duration(out) > capMin && guard < maxIterations) {
    guard += 1;

    // 1) Never trim below the chassis minimum session (the user-hard-cap path uses
    //    a tighter floor so a stated 35-min budget is actually reachable).
    if (duration(out) <= minSessionMin) break;

    const last = out.length - 1;

    // 2) Gentle single-set shave off the LAST (lowest-priority) exercise while
    //    it is above the set floor — preserves the good behavior for small
    //    overshoots without touching the front compounds.
    //    F6c #12: when ON, shave the LOWEST stimulus/min TAIL exercise still above
    //    the floor (positions >= MIN_EXERCISES_FLOOR) instead of strictly the last,
    //    so set-volume is shed from the least-dense work first and the high-stimulus
    //    compounds keep their sets. OFF → the last (legacy) → byte-identical. The
    //    front prefix (< MIN_EXERCISES_FLOOR) is never shaved here (only the last-
    //    resort step 4 may touch it, exactly as before).
    if (stimulusTrimOn) {
      let shaveIdx = -1;
      let lowest = Infinity;
      for (let i = out.length - 1; i >= minExercises; i -= 1) {
        if (out[i]!.sets > trimSetFloor(out[i]!, i, hardCap)) {
          const spm = stimulusPerMin(out[i]!);
          if (spm < lowest) { lowest = spm; shaveIdx = i; }
        }
      }
      // No tail candidate above the floor → fall back to the legacy last-position
      // shave (covers the case where the only shavable rows are in the front prefix,
      // handled identically to OFF below).
      if (shaveIdx >= 0) {
        out[shaveIdx] = { ...out[shaveIdx]!, sets: out[shaveIdx]!.sets - 1 };
        continue;
      }
    }
    if (out[last]!.sets > trimSetFloor(out[last]!, last, hardCap)) {
      out[last] = { ...out[last]!, sets: out[last]!.sets - 1 };
      continue;
    }

    // 3) Last exercise already at the set floor — DROP it (a whole tail
    //    accessory) instead of crushing the front compounds, but never below
    //    the exercise floor. This is what keeps the front sets healthy. (The
    //    user-hard-cap path may drop to a tighter 3-exercise floor so a stated
    //    tight budget is reachable; the focus drop-guard still protects the focus.)
    if (out.length > minExercises) {
      // FOCUS-FLOOR DROP-GUARD — never DROP an exercise whose removal would orphan a
      // protected de-emphasized region / signature group (the last leg / last biceps
      // slot the slot-guarantee maintained). dropProtected reads the CURRENT list so a
      // region with TWO slots still yields its surplus; only the floor slot is held.
      // OFF (no guard) → isDropProtected is always false → identical drop selection.
      // F6c #12 — STIMULUS-per-minute drop: instead of strictly the positional
      // last, drop the LOWEST stimulus/min candidate among the TRIMMABLE TAIL
      // (positions >= MIN_EXERCISES_FLOOR — the FRONT prefix that the floor keeps
      // is priority/weak and is never a drop candidate), so the remaining session
      // is denser. Behind dp_stimulus_per_min_v1 (default OFF) → strict tail-first
      // (out.pop()) → byte-identical. A density tie → the positionally-last (keeps
      // the legacy ordering deterministic).
      let dropIdx = -1;
      // dp_trim_no_minimum_first_v1 (founder 2026-11-16: "nu vreau sa avem sub volum pe ele")
      // — the stimulus-per-minute pick dropped his friend's Seated Calf Raise (calves MEV 8)
      // and kept a Cable Crunch (abs, no weekly minimum). A no-minimum exercise goes first.
      if (noMinimumFirst) {
        for (let i = out.length - 1; i >= minExercises; i -= 1) {
          if (!isDropProtected(out, i) && hasNoWeeklyMinimum(out[i]!)) { dropIdx = i; break; }
        }
      }
      if (dropIdx >= 0) {
        out.splice(dropIdx, 1);
        continue;
      }
      if (stimulusTrimOn) {
        let lowest = Infinity;
        for (let i = out.length - 1; i >= minExercises; i -= 1) {
          if (isDropProtected(out, i)) continue; // floor slot — never dropped
          const spm = stimulusPerMin(out[i]!);
          // strict < keeps the positionally-last on a density tie (legacy determinism).
          if (spm < lowest) { lowest = spm; dropIdx = i; }
        }
        // No guard supplied → the loop always finds a candidate (identical to before);
        // the default `last` baseline is set only when nothing was protected-out.
        if (dropIdx < 0 && typeof dropProtected !== 'function') dropIdx = out.length - 1;
      } else {
        // Strict tail-first: drop the LAST non-protected exercise in the trimmable tail.
        for (let i = out.length - 1; i >= minExercises; i -= 1) {
          if (isDropProtected(out, i)) continue;
          dropIdx = i; break;
        }
        if (dropIdx < 0 && typeof dropProtected !== 'function') dropIdx = out.length - 1;
      }
      if (dropIdx >= 0) {
        out.splice(dropIdx, 1);
        continue;
      }
      // Every trimmable-tail candidate is a protected floor slot → do NOT force a drop
      // that would orphan a region. Fall through to step 4 (shave a set) so the cap is
      // still pursued without zeroing a maintained major.
    }

    // 4) At BOTH floors (exercise floor + last exercise at set floor). Last
    //    resort: shave the last exercise still above its floor, scanning from
    //    the end — but never shave index 0 (top compound) below
    //    COMPOUND_MIN_SETS. If everything left is protected, break (accept a
    //    session slightly over the cap; the chassis minimum survives and M1/M2
    //    re-balance over the week).
    let shaved = false;
    for (let i = out.length - 1; i >= 0; i -= 1) {
      const setFloor = restOfSession ? 1 : trimSetFloor(out[i]!, i, hardCap);
      if (out[i]!.sets > setFloor) {
        out[i] = { ...out[i]!, sets: out[i]!.sets - 1 };
        shaved = true;
        break;
      }
    }
    if (!shaved) break;
  }

  return out;
}

/**
 * The set multiplier for a session the user is about to train. The REST verdict carries 0
 * ("do not train"), which both scalers read as "no scaling": the most tired user got the
 * full session while the light band got 0.7. Training anyway = the light session
 * (dp_rest_readiness_light_v1).
 */
const LIGHT_SET_MULTIPLIER = 0.7; // readiness.js LIGHT band
function readinessSetMultiplier(
  score: number | null,
  opts: { isInCut: boolean; hasHistory: boolean },
): number {
  const { volumeMultiplier } = getReadinessVerdict(score, opts);
  return volumeMultiplier === 0 && isEnabled('dp_rest_readiness_light_v1')
    ? LIGHT_SET_MULTIPLIER
    : volumeMultiplier;
}

/**
 * F2 #1 — apply the readiness verdict's GRADED volumeMultiplier to the session
 * set counts. readiness.js getReadinessVerdict() emits a per-band multiplier
 * (PR_DAY 1.0, 1.1 with dp_pr_day_normal_sets_v1 off / NORMAL·SOLID 1.0 / MODERATE 0.85 / LIGHT 0.7 / REST 0) that was
 * COMPUTED but never consumed — the only live readiness effect was the binary
 * dp.js < 60 weight-HOLD cliff, so MODERATE vs LIGHT produced zero plan
 * difference. This scales SETS (Path A — dimensionally safe), NOT weight: the
 * cliff still owns the load (kg). multiplier 1.0 → byte-identical. Floored at
 * MIN_SETS_PER_EX (the same trim floor) so a tired day never guts a lift below
 * one real working set; rounded to whole sets. score null (no energy-check) →
 * verdict.volumeMultiplier 1.0 → no change. Applied BEFORE the time-budget trim
 * so the trim measures the readiness-scaled session. Pure + deterministic.
 *
 * @param exercises planned exercises (sets to scale)
 * @param readinessScore live readiness score, or null (no energy-check today)
 * @param isInCut active CUT phase — suppresses the PR_DAY ×1.1 set boost (a deficit
 *   is the exact case the readiness model suppresses; getReadinessVerdict already
 *   maps a high-readiness CUT to SOLID 1.0, not PR_DAY 1.1). Default false →
 *   byte-identical to the prior no-opt call.
 * @param hasHistory the user has at least one finished session. Default true (engine
 *   callers) so existing behavior is unchanged. When false, getReadinessVerdict does
 *   NOT promote PR_DAY (a PR-day claim is dishonest with no history to beat) — so a
 *   no-history user no longer silently gets the PR_DAY ×1.1 set BOOST while the card
 *   shows NORMAL (the card consumer getReadiness already threads hasHistory).
 */
export function scaleSetsByReadiness(
  exercises: ReadonlyArray<TrimmableExercise>,
  readinessScore: number | null,
  isInCut = false,
  hasHistory = true,
): TrimmableExercise[] {
  const volumeMultiplier = readinessSetMultiplier(readinessScore, { isInCut, hasHistory });
  // 1.0 (NORMAL / no-score) or a non-positive/non-finite guard → no-op.
  // Identity keeps the common case byte-identical.
  if (!Number.isFinite(volumeMultiplier) || volumeMultiplier <= 0 || volumeMultiplier === 1) {
    return exercises.map((e) => ({ ...e }));
  }
  return exercises.map((e) => ({
    ...e,
    sets: Math.max(MIN_SETS_PER_EX, Math.round(e.sets * volumeMultiplier)),
  }));
}

/**
 * #76 — energy → VOLUME modulation (magnitude-aware). Scales the session set
 * counts by the deficit/surplus MAGNITUDE-derived volumeFactor (energyVolumeFactor,
 * dp/ceiling.js): a deeper deficit cuts volume toward −30% (recovery impaired), a
 * surplus allows a small extra tolerance toward +10% (MRV-bounded). This is the
 * DEEPER half of the nutrition→workout bridge — #37 only throttles the LOAD climb
 * rate; this throttles the VOLUME, scaled by severity.
 *
 * CRITICAL INVARIANT — KEEP LOAD: this scales ONLY sets (path A — the same
 * dimension scaleSetsByReadiness owns); the prescribed targetKg/targetReps are
 * passed through UNTOUCHED. Heavy load preserves muscle in a deficit; nutrition
 * modulates volume + fatigue-management, never the kg.
 *
 * MEV floor conserved: sets are floored at MIN_SETS_PER_EX (the same floor the
 * readiness scaler + trim use) so a deep cut never guts a lift below one real
 * working set. Composes MIN-style with readiness in practice (applied AFTER the
 * readiness scale, on its already-reduced sets) so the two never double-cut
 * catastrophically below the floor. Behind dp_energy_volume_v1 (default OFF) →
 * magnitude null OR factor 1.0 → byte-identical. Pure + deterministic.
 *
 * @param exercises planned exercises (sets to scale; kg/reps untouched)
 * @param volumeFactor the energyVolumeFactor multiplier (1.0 = no change)
 */
export function scaleSetsByEnergy(
  exercises: ReadonlyArray<TrimmableExercise>,
  volumeFactor: number,
  emphasizedGroups?: ReadonlySet<string> | null,
  returning?: ReadonlySet<string>,
): TrimmableExercise[] {
  // 1.0 / non-positive / non-finite guard → identity (byte-identical common case).
  if (!Number.isFinite(volumeFactor) || volumeFactor <= 0 || volumeFactor === 1) {
    return exercises.map((e) => ({ ...e }));
  }
  // #70-D1 — EMPHASIS FLOOR: the deficit volume cut must COMPOSE with the
  // composition cuts (emphasis / coherent-alloc already trimmed sets upstream), not
  // STACK on top and drag an EMPHASIZED group BELOW its band. The composition-core
  // already lands the v-taper back at its band (≈20); a further −30% energy cut then
  // pulled it to ≈14 (under the muscle-preserving cut band — the gold _REF cut band
  // is 16-20). In a deficit the EMPHASIZED muscle is exactly the one to PRESERVE
  // (cut the rest of the session's volume, keep the priority work), so an exercise
  // whose PRIMARY muscle is emphasized is FLOORED at its pre-cut sets — the cut
  // trims toward the floor, never through it. Non-emphasized groups take the full
  // cut, so the deficit still reduces overall session volume (KEEP-LOAD intact —
  // sets only). No emphasized set / no focus → identical to the plain cut.
  const emphSet = emphasizedGroups ?? null;
  const isEmphasized = (e: TrimmableExercise): boolean => {
    if (!emphSet || emphSet.size === 0) return false;
    const meta = getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string } | null;
    const g = meta?.muscle_target_primary;
    return typeof g === 'string' && emphSet.has(g);
  };
  // dp_energy_cut_mev_floor_v1 (founder 2026-11-16: "nu vreau sa avem sub volum pe
  // ele") — the cut never takes a group below min(its pre-cut sets, its WEEKLY minimum
  // MEV) in the session: cutting into a minimum dose preserves nothing. His Monday
  // triceps (3+3 → 2+2, 4 of MEV 6) and Friday legs (hamstrings 7 → 5 of 6) sat under
  // MEV only through this cut. After the per-exercise cut, a group short of that floor
  // gets sets back, in plan order, up to each exercise's pre-cut count. Groups with MEV
  // 0 (abs/forearms) and the share above MEV still take the cut.
  const cut = exercises.map((e) => {
    // #1 — a non-emphasized tier-1 COMPOUND floors at 3 (main lift keeps its dose in a
    // cut); an emphasized group floors at its pre-cut sets (priority muscle preserved);
    // everything else takes the full cut down to MIN_SETS_PER_EX. KEEP-LOAD intact.
    // dp_return_sets_v1 — a compound that comes back with 2 sets is not raised to the floor.
    const lo = isEmphasized(e) || returning?.has(e.id) ? e.sets : compoundSetFloor(e);
    const sets = Math.max(lo, Math.round(e.sets * volumeFactor));
    return {
      ...e,
      // KEEP-LOAD: only sets move. targetKg / targetReps pass through unchanged.
      sets,
    };
  });
  if (!isEnabled('dp_energy_cut_mev_floor_v1')) return cut;
  const primaryOf = (e: TrimmableExercise): string | null => {
    const meta = getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string } | null;
    return typeof meta?.muscle_target_primary === 'string' ? meta.muscle_target_primary : null;
  };
  const before = new Map<string, number>();
  const after = new Map<string, number>();
  exercises.forEach((e, i) => {
    const g = primaryOf(e);
    if (!g) return;
    before.set(g, (before.get(g) ?? 0) + e.sets);
    after.set(g, (after.get(g) ?? 0) + (cut[i]?.sets ?? 0));
  });
  for (const [g, pre] of before) {
    const en = BIG11_RO_TO_EN_MAP[g as keyof typeof BIG11_RO_TO_EN_MAP];
    const mev = en ? ISRAETEL_BASELINES[en as keyof typeof ISRAETEL_BASELINES]?.MEV : undefined;
    if (typeof mev !== 'number' || mev <= 0) continue;
    let short = Math.min(pre, mev) - (after.get(g) ?? 0);
    for (let i = 0; i < cut.length && short > 0; i++) {
      const c = cut[i];
      const orig = exercises[i];
      if (!c || !orig || primaryOf(orig) !== g) continue;
      const add = Math.min(short, orig.sets - c.sets);
      if (add > 0) {
        cut[i] = { ...c, sets: c.sets + add };
        short -= add;
      }
    }
  }
  return cut;
}

/**
 * #76 — fold the energy-derived RIR shift into a Goal-Adaptation rir_target_modifier
 * [min,max] band. A deeper deficit pushes FURTHER from failure (positive shift →
 * higher RIR target); a surplus trains slightly CLOSER (negative shift). The band
 * is the DISPLAY/intensity-label channel only (dp.js getSmartRecommendation uses it
 * for the label, NEVER the kg) — so the KEEP-LOAD invariant holds. When no base
 * band exists the shift seeds one from a sane default RIR; rirShift 0 → the base
 * band unchanged (byte-identical). Floored at RIR ≥ 0. Pure.
 *
 * @param base the existing rirTargetModifier band (or null)
 * @param rirShift the energyVolumeFactor RIR shift (reps; + = further from failure)
 */
export function shiftRirBand(
  base: readonly [number, number] | null,
  rirShift: number,
): readonly [number, number] | null {
  if (!Number.isFinite(rirShift) || rirShift === 0) return base;
  // Default band when none supplied — a moderate hypertrophy 1-2 RIR target, the
  // baseline the engine trains toward; the shift moves it from there.
  const [lo, hi] = base ?? [1, 2];
  return [Math.max(0, lo + rirShift), Math.max(0, hi + rirShift)];
}

export function barProfile(): { bodyweightKg: number | null; sex: string | null; experience: string; age: number | null } {
  const { sex, experience, age } = useOnboardingStore.getState().data;
  return { bodyweightKg: getCurrentWeightKg(), sex, experience: experienceToEngine(experience), age: typeof age === 'number' ? age : null };
}

const groupOfLift = (n: string) => (getExerciseMetadata(n) as { muscle_target_primary?: string } | null)?.muscle_target_primary;

/** The lifts that stay his whatever the coach would choose, and what he did in the last weeks (regularLifts.js). */
export function hisLifts(sessions: ReadonlyArray<unknown> = useWorkoutStore.getState().sessionsHistory ?? [], nowMs = clockNow()): { kept: Map<string, number> | null; lately: Set<string> | null } {
  return isEnabled('dp_lift_access_v1') ? { kept: keptLifts(sessions, nowMs, groupOfLift), lately: doneLately(sessions, nowMs) } : { kept: null, lately: null };
}

/** One of the things he ticked for a home without machines. */
function atHomeWith(user: { equipmentProfile?: unknown }, type: 'barbell' | 'dumbbell'): boolean {
  const has = Array.isArray(user.equipmentProfile) ? user.equipmentProfile : [];
  return has.includes(type) && !has.includes('machine') && !has.includes('cable');
}

/** The reps a first load is worked out for. */
function barReps(name: string, firstLoadReps?: number | null): number {
  return Math.max(DP.getPhaseAwareRepRange(name, false)[0] ?? 8, firstLoadReps ?? 0);
}

/** Not a bar he cannot lift yet, nor a press head down he never did (dp/barReady.js). */
function barReady(name: string): boolean {
  return !isEnabled('dp_bar_ready_v1') || (barFits(DP, name, barReps(name), barProfile()) && !headDown(DP, name, barProfile()));
}

/** A lift the coach may put in front of him: ready for it, and not one that waits at his age. */
export function mayPickBar(name: string): boolean {
  return !overHisAge(name, barProfile()) && barReady(name);
}

/** Not on his "Nu pot face asta" list, not pinned as painful, not a movement he refuses. */
function mayPlan(name: string, refused: ReturnType<typeof swapExclusions>): boolean {
  return !isEquipmentMissingExercise(name) && !isHeldForPain(name)
    && !(refused !== null && isExcludedMovement(name, movementKey(name, getExerciseMetadata(name)).split('::')[1] ?? '', refused));
}

/** The check for every lift the coach brings in outside the pool: a proposal, the first row of a swap, a busy
 *  station (dp_pain_safer_lift_v1). The planner's own gate, with what only the app knows. Ask for it once per
 *  list: who he is comes from his whole log. */
export function bringInGate(profileTier?: string | null): (name: string) => boolean {
  if (!isEnabled('dp_pain_safer_lift_v1')) return mayPickBar;
  const who = {
    profileTier: profileTier === undefined ? profileTierNow() : profileTier,
    logged: [...(loggedExerciseNames() ?? []), ...hardLiftsDone()], excluded: swapExclusions(),
    ...hisLifts(), saidTier: tierForExperience(useOnboardingStore.getState().data.experience),
    barred: (n: string) => isEquipmentMissingExercise(n) || isHeldForPain(n) || !mayPickBar(n),
  };
  return (name) => mayGetLift(name, who);
}

/** Today's lift proposal: his regular lifts, and only what he may do at his gym. */
function proposalFor(
  names: string[],
  userState: { recentSessions: ReadonlyArray<unknown> },
  nowMs: number,
  refused: ReturnType<typeof swapExclusions>,
  equipmentOk: (name: string) => boolean,
): LiftProposal | null {
  const sessions = userState.recentSessions as ReadonlyArray<{ ts?: number }>;
  const groupOf = (n: string) => (getExerciseMetadata(n) as { muscle_target_primary?: string } | null)?.muscle_target_primary;
  const state = readProposals();
  const refusals = getRefusalPenalties(nowMs) as Record<string, number>;
  const pains = exercisePenaltyMap(nowMs) as Record<string, number>;
  const logs = sharedLog() as Parameters<typeof detectStagnation>[1];
  // Holding the load is the goal of a cut, not a plateau.
  const cut = resolveActivePhase() === 'CUT';
  // A machine that is often taken is no lift to switch to (dp_crowded_station_v1): not asked now.
  const crowded = isEnabled('dp_crowded_station_v1') ? crowdedLifts(nowMs) : null;
  const mayAskFor = (n: string) => equipmentOk(n) && !(refusals[n] || pains[n]) && !crowded?.(n) && mayPlan(n, refused) && barReady(n);
  const mayBringIn = bringInGate((userState as { profileTier?: string | null }).profileTier ?? null);
  const asked = {
    nowMs,
    firstMs: sessions.reduce((a, s) => Math.min(a, Number(s.ts) || a), nowMs),
    state,
    regular: withAcceptedSwaps(regularLifts(sessions, nowMs, groupOf), sessions, state.swaps, nowMs),
    lastDone: lastDoneByLift(sessions, nowMs),
    advanced: (userState as { profileTier?: string }).profileTier === 'T2',
    allowed: (n: string) => mayAskFor(n) && mayBringIn(n),
    stalledWeeks: (n: string) => (cut ? 0 : detectStagnation(n, logs).stagnationWeeks),
    maxedOut: (n: string) => !cut && stackMaxedOut(n, DP.getLogs(n, 24)),
  };
  // dp_assisted_to_free_v1 — ready to try dips / pull-ups without help: that question comes first, at any age.
  const readyFor = (n: string): string[] => (pains[n] || isHeldForPain(n) ? [] : readyForFree(n, DP.getLogs(n, 24), {
    now: nowMs, body: getCurrentWeightKg(), rMin: DP.getPhaseAwareRepRange(n, cut)[0] ?? 8,
  }));
  return findFreeProposal(names, { ...asked, allowed: mayAskFor, readyFor }) ?? findProposal(names, asked);
}

/**
 * Phase 6 task_02 real wire. Async pipeline consumer — caller (5 consumers
 * React) handles loading state via useState + useEffect pattern. Returns
 * null pe rest day OR pipeline hard halt OR thrown exception (fail-silent).
 */
export async function composePlannedWorkoutToday(
  now: Date = new Date(),
  options: {
    differentMuscle?: boolean;
    /** The user's own pick among the ranked alternatives (see getDailyWorkout). */
    differentMuscleCluster?: string;
    /** Today is a rest day in the calendar but the user started a session anyway. */
    trainOnRestDay?: boolean;
    _mrvRecompute?: boolean;
    /** The rest of the week as seen by a day without a limit: whole workouts (dp_time_per_day_v1). */
    _noUsualMinutes?: boolean;
    /** The compose run (composeSteps): yields between steps, stops when superseded. */
    _run?: ComposeRun | null;
  } = {},
): Promise<PlannedWorkoutOutput | null> {
  const run = options._run ?? null;
  try {
    const userState = await composeStep(run, 'userState', buildUserStateForPipeline);
    // "Different group" ephemeral override threaded into the engine (the engine
    // swaps today's scheduled cluster for the most-recovered alternative, in-memory
    // only). Default {} → byte-identical to the prior single-arg behavior.
    const plan = await getDailyWorkout(userState, now, options);
    if (plan === null) return null;
    await composeYield(run);
    // Signal-bus sink (dev-gated, default OFF → no-op). The engine attaches the
    // PURE computed-vs-applied trace as an additive `__signalTrace` field; only
    // this React boundary persists it (engine stays React-free).
    signalBus.record((plan as { __signalTrace?: SessionSignalTrace }).__signalTrace);
    // RO onboarding experience → EN engine bucket once (cold-start weight
    // scaling). RO strings never reach the engine (CRIT C1 map above).
    const experienceEn = experienceToEngine(
      useOnboardingStore.getState().data.experience,
    );
    // Cold-start profile — bodyweight (canonical: last logged > onboarding) +
    // sex. Threaded into suggestStartWeight so a new HEAVY/trained user starts at
    // a realistic load instead of the equipment floor (the "Flat DB Press 10kg
    // for a 110kg user" bug). Only the no-history path consumes this; the DP
    // double-progression path (logs present) is untouched.
    const coldStartProfile = {
      bodyweightKg: getCurrentWeightKg(),
      sex: useOnboardingStore.getState().data.sex,
    };
    // Fix #1 — live readiness read ONCE here, threaded into every exercise's
    // DP.getSmartRecommendation. Null when no energy-check logged today (engine
    // skips the gate). Same source the readiness card + "why" explainer use.
    const readinessScore = readinessScoreForUser();
    // Fix #4 — engine goal-adaptation rest range [minSec, maxSec] threaded into
    // each exercise's restSec (compound=MAX / iso=MIN). null → 90s fallback.
    const restRangeRaw = plan.restTimeRange as [number, number] | null | undefined;
    const restRange =
      Array.isArray(restRangeRaw) && restRangeRaw.length >= 2 ? restRangeRaw : null;
    // F2 #2 — Goal Adaptation rep + RIR modifiers ([min,max] bands, session-level).
    // Same guard as restRange: only a finite [min,max] pair is threaded; anything
    // else → null → DP keeps its phase-aware default band + rir-derived label.
    const repRangeRaw = plan.repRangeModifier as [number, number] | null | undefined;
    const repRangeMod =
      Array.isArray(repRangeRaw) &&
      repRangeRaw.length >= 2 &&
      Number.isFinite(repRangeRaw[0]) &&
      Number.isFinite(repRangeRaw[1])
        ? repRangeRaw
        : null;
    const rirRangeRaw = plan.rirTargetModifier as [number, number] | null | undefined;
    const rirTargetModBase =
      Array.isArray(rirRangeRaw) &&
      rirRangeRaw.length >= 2 &&
      Number.isFinite(rirRangeRaw[0]) &&
      Number.isFinite(rirRangeRaw[1])
        ? (rirRangeRaw as readonly [number, number])
        : null;
    // #76 — resolve the active energy MAGNITUDE (phase + deficit/surplus severity)
    // ONCE, behind dp_energy_volume_v1 (default OFF → null → no modulation). It feeds
    // BOTH the per-exercise RIR shift (folded into the rir band below) AND the
    // session-volume scale (scaleSetsByEnergy after the readiness scale). The
    // magnitude comes from the coherent kcal-sizing model (resolveEnergyMagnitude) —
    // sessionBuilder/dp never import nutrition; the resolved {phase,severity} token
    // is passed read-only. Flag OFF → null → factor 1.0 + rirShift 0 → byte-identical.
    const energyMagnitude = isEnabled('dp_energy_volume_v1') ? resolveEnergyMagnitude() : null;
    // Performance temper (founder 2026-08-28): the deficit ramp is halved when the
    // user demonstrably handles it (recent PR + low `greu` share) — a deep cut no
    // longer forces the MAXIMUM volume/RIR dose on someone visibly recovering.
    // Flag OFF → null → byte-identical legacy modulation.
    const energyMod = energyMagnitude
      ? energyVolumeFactor(energyMagnitude, readStrongPerformanceSignal(now.getTime()))
      : null;
    // RIR shift folded into the rir DISPLAY band only (never the kg — KEEP-LOAD). 0
    // shift / no magnitude → the base band unchanged (byte-identical).
    const rirEnergyMod = energyMod
      ? shiftRirBand(rirTargetModBase, energyMod.rirShift)
      : rirTargetModBase;
    // W-Meso — intra-block RIR ramp (dp_meso_rir_v1, default OFF). The mesocycle
    // phase (LOAD/LOAD+/PEAK/DELOAD) shifts the rir DISPLAY band so the early weeks
    // run HIGHER RIR (more in reserve) ramping to LOWER RIR at PEAK — the standard
    // accumulation→intensification feel. Folded through the SAME shiftRirBand
    // channel as #76 (label only, never the kg — KEEP-LOAD invariant). DELOAD →
    // shift 0 (the deload machinery already owns its recovery cut). Flag OFF / no
    // phase / shift 0 → the band passes through unchanged (byte-identical).
    const mesoPhase = plan.mesocyclePhase as 'LOAD' | 'LOAD+' | 'PEAK' | 'DELOAD' | null | undefined;
    const mesoRirShift =
      isEnabled('dp_meso_rir_v1') && typeof mesoPhase === 'string' ? phaseRirShift(mesoPhase) : 0;
    const rirTargetMod =
      mesoRirShift !== 0 ? shiftRirBand(rirEnergyMod, mesoRirShift) : rirEnergyMod;
    // F3 #6 — Periodization %1RM intensity corridor {floor,ceiling}. Same guard:
    // only a finite floor<=ceiling pair is threaded; anything else → null → DP
    // no-op. Behind dp_intensity_corridor_v1 (default OFF) DP bounds the prescribed
    // kg's implied %1RM into this band.
    const corridorRaw = plan.intensityCorridor as { floor?: number; ceiling?: number } | null | undefined;
    const intensityCorridor =
      corridorRaw &&
      Number.isFinite(corridorRaw.floor) &&
      Number.isFinite(corridorRaw.ceiling) &&
      (corridorRaw.floor as number) > 0 &&
      (corridorRaw.ceiling as number) >= (corridorRaw.floor as number)
        ? { floor: corridorRaw.floor as number, ceiling: corridorRaw.ceiling as number }
        : null;
    // F-workout-preview/T1 — Engine Warm-up blueprint surface. Engine emits
    // duration_min (5-10 adaptive) + ui_label "Incalzire ~X min" via
    // src/engine/warmup/index.js:289-300. Map to consumer-friendly {line,
    // durationMin}. Null when ui_label missing/empty (defensive guard). Resolved
    // BEFORE the time-budget trim so its minutes fold into the rest-inclusive
    // duration the trim measures against (warmup counts toward the session cap).
    const warmupRaw = plan.warmup as { duration_min?: number; ui_label?: string } | null;
    const warmupLine = typeof warmupRaw?.ui_label === 'string' ? warmupRaw.ui_label : '';
    const warmupDuration = typeof warmupRaw?.duration_min === 'number' ? warmupRaw.duration_min : 0;
    const warmup = warmupRaw !== null && warmupLine.length > 0
      ? { line: warmupLine, durationMin: warmupDuration }
      : null;
    // F2 #3 — Tempo session-level cue. The Tempo engine's preSetIntro (notation +
    // form cue, persona-aware) was computed but dropped. Surfaced as a UNIFORM
    // session narration (per-exercise movementId is a Faza-3 input dep — the
    // engine emits one generic cue, so a per-exercise cue would be faked). Display
    // only — touches NO weight/sets/reps. Null when the line is empty/absent.
    const tempoRaw = plan.tempoCue as {
      line?: string | null;
      notation?: string | null;
      cueId?: string | null;
      persona?: string | null;
    } | null;
    const tempoLine = typeof tempoRaw?.line === 'string' ? tempoRaw.line : '';
    const tempoCue =
      tempoRaw !== null && tempoLine.length > 0
        ? {
            line: tempoLine,
            notation: typeof tempoRaw?.notation === 'string' ? tempoRaw.notation : null,
            // Structured fields for locale-aware rendering (the render boundary
            // localizes cueId via i18n; `line` is the back-compat fallback only).
            cueId: typeof tempoRaw?.cueId === 'string' ? tempoRaw.cueId : null,
            persona: typeof tempoRaw?.persona === 'string' ? tempoRaw.persona : null,
          }
        : null;
    // F2 #4 — Energy Adjustment reconcile passthrough (direction + tier-gated
    // magnitude). Surfaced unchanged so Workout.tsx can use the engine magnitude
    // in place of the flat ±% constants (NOT a new multiplier). Guard the shape;
    // only a UP/DOWN direction with a finite magnitude in the engine band is kept,
    // else null → Workout.tsx falls back to the legacy constant (byte-identical).
    const energyRaw = plan.energyAdjustment as { direction?: string; magnitudePct?: number } | null;
    const energyDir =
      energyRaw?.direction === 'UP' || energyRaw?.direction === 'DOWN' ? energyRaw.direction : 'NONE';
    const energyMag = Number(energyRaw?.magnitudePct);
    const energyAdjustment =
      energyDir !== 'NONE' && Number.isFinite(energyMag) && energyMag !== 0
        ? { direction: energyDir as 'UP' | 'DOWN', magnitudePct: energyMag }
        : null;
    const refusedNow = swapExclusions();
    const stationed = isEnabled('dp_gym_station_name_v1') && isEnabled('dp_gym_exercise_equivalents_v1')
      ? onGymStations(plan.exercises ?? [], isEnabled('dp_exclusion_firm_v1') ? (n) => mayPlan(n, refusedNow) : undefined)
      : plan.exercises ?? [];
    // dp_used_variant_v1 — a library twin he never trains → the twin he does (dp/usedVariant).
    const usedExercises = isEnabled('dp_used_variant_v1')
      ? onUsedVariants(
        stationed,
        (n, token) => refusedNow !== null && isExcludedMovement(n, token, refusedNow),
        // dp_used_variant_equipment_v1 — only a lift his equipment allows (the composer's gate).
        isEnabled('dp_used_variant_equipment_v1') ? usedVariantEquipmentGate(userState.user) : undefined,
        // dp_known_lifts_v1 — what he did with a friend is no preference.
        isEnabled('dp_known_lifts_v1') ? (userState.recentSessions as Array<{ ts: number }>).filter(isSharedSession).map((s) => s.ts) : undefined,
      )
      : stationed;
    // dp_bottom_rung_swap_v1 — its lightest load beat him twice → an easier lift, same movement.
    const equipmentOk = usedVariantEquipmentGate(userState.user);
    const mayTake = (n: string) => equipmentOk(n) && mayPlan(n, refusedNow);
    // The evening half of a workout started in the morning: its sets are the ones still owed.
    const finishing = ((plan.coachAdaptations ?? []) as ReadonlyArray<{ kind?: string; cause?: string }>)
      .some((a) => a.kind === 'second-session' && a.cause === 'finish');
    // dp_session_back_load_v1 — which heavy lifts share the day, their order and their strength reps.
    const backLoad = isEnabled('dp_session_back_load_v1');
    const regular = backLoad
      ? regularLifts(userState.recentSessions as ReadonlyArray<unknown>, now.getTime(), (n) => (getExerciseMetadata(n) as { muscle_target_primary?: string } | null)?.muscle_target_primary)
      : new Map<string, number>();
    const easyDay = backLoad && (getTodayReadiness() === 1 || storedPainReports(now.getTime()).length > 0);
    const bandOf = (n: string): { repRange: readonly [number, number] | null; firstLoadReps: number | null; loadFollowsReps?: boolean; lowRepsEarned?: boolean } => {
      const plain = { repRange: repRangeMod, firstLoadReps: plan.firstLoadReps ?? null };
      if (!backLoad || !repRangeMod || useOnboardingStore.getState().data.goal !== 'forta' || (getExerciseMetadata(n) as { tier?: number } | null)?.tier !== 1) return plain;
      const band = strengthBand(n, repRangeMod, { regular, easyDay, rows: DP.getLogs(n, 60), now: now.getTime(), next: (kg) => getNextWeightGym(kg, n) });
      return band === repRangeMod && band[0] < 5 ? { ...plain, lowRepsEarned: true } : { repRange: band, firstLoadReps: Math.max(band[1], plan.firstLoadReps ?? 0), loadFollowsReps: true };
    };
    type Slot = (typeof usedExercises)[number] & { easierOf?: string; ownReps?: { reps: number; last: number }; restAs?: string; keepsSets?: boolean };
    const easierExercises: ReadonlyArray<Slot> = isEnabled('dp_bottom_rung_swap_v1')
      ? onEasierLifts(usedExercises, {
        now: now.getTime(),
        minReps: (n) => Math.min(DP.getPhaseAwareRepRange(n, false)[0] ?? 8, bandOf(n).repRange?.[0] ?? Infinity),
        allowed: mayTake,
      })
      : usedExercises;
    // dp_bar_ready_v1 — an empty bar over his load → a lift of the same movement that starts lower.
    const readyExercises: ReadonlyArray<Slot> = isEnabled('dp_bar_ready_v1')
      ? onReadyBars(DP, easierExercises, {
        profile: { ...barProfile(), tier: userState.profileTier, saidTier: userState.saidTier, ...hisLifts(userState.recentSessions, now.getTime()) },
        repsOf: (n) => barReps(n, bandOf(n).firstLoadReps),
        allowed: mayTake,
        chosen: new Set(readProposals().swaps.map((s) => s.to)),
        // A sore lower back, or the deadlift refused (movementExclusion.js).
        noHinge: refusedNow?.tokens.has('deadlift') === true,
        soreShoulder: refusedNow?.tokens.has(painMarker('umeri') ?? '') === true,
        dumbbellsToo: atHomeWith(userState.user, 'barbell') && atHomeWith(userState.user, 'dumbbell'),
      })
      : easierExercises;
    // dp_bodyweight_ladder_v1 — nothing to load at home: the variant he can do, with its reps.
    const noStation = availableEquipmentFor(userState.user, getMissingEquipment()).noStation;
    const ladderWho = { ...coldStartProfile, experience: experienceEn, age: Number(useOnboardingStore.getState().data.age) || null };
    const fittedExercises: ReadonlyArray<Slot> = noStation
      ? onLadders(readyExercises, {
        who: ladderWho,
        rowsOf: zeroKgRows,
        // dp_pike_careful_v1 — the ladder does not climb to a press he is not given head down.
        allowed: (n: string) => mayTake(n) && !headDown(DP, n, barProfile()) && !overHisAge(n, barProfile()),
        now: now.getTime(),
      })
      : readyExercises;
    const leading = resolveEmphasizedGroups(useOnboardingStore.getState().data.focusPreset);
    // A shoulder or arms focus opens with its own lift; a bar bench he does regularly opens one day a week.
    const rowsNow = backLoad ? sharedLog() as ReadonlyArray<{ ex?: string; ts?: number }> : [];
    const benchFirst = backLoad && [...regular.keys()].some(isBarBench) && daysThisWeek(rowsNow, now, isBarBench) === 0;
    const keepFirst = armsOrShouldersLead(leading) && !benchFirst;
    // What he said "Nu vreau" to, or skipped in pain, is no replacement as long as the planner holds it back (0.5);
    // nor is one he is not ready for.
    const heldBack = backLoad ? mergePenalties(exercisePenaltyMap(now.getTime()), getRefusalPenalties(now.getTime())) : null;
    const safePick = {
      allowed: (n: string) => mayTake(n) && mayPickBar(n) && !((heldBack?.[n] ?? 0) >= 0.5),
      regular,
      // This morning's lifts, first to last (the log is newest first).
      done: finishing ? [...loggedToday([...rowsNow].reverse() as Array<{ ex: string; ts: number }>, now, () => undefined)?.names ?? []].map(canonicalLoggedName) : [],
    };
    const hamsNeed = (plan as { __mevNeeds?: Record<string, number> }).__mevNeeds?.['picioare-hamstrings'];
    const hinged: ReadonlyArray<Slot> = backLoad
      ? hingeRests(fittedExercises, {
        days: daysThisWeek(rowsNow, now, isHeavyHinge),
        // In the evening half only the sets still owed.
        need: finishing ? 0 : hamsNeed ?? COMPOUND_MIN_SETS,
      }, safePick)
      : fittedExercises;
    // dp_lift_access_v1 — a Nordic and a first Glute-Ham Raise at their own few reps: last, on the hamstring lifts that stay.
    const planExercises: ReadonlyArray<Slot> = isEnabled('dp_lift_access_v1')
      ? onOwnDose(hinged, { rowsOf: zeroKgRows, allowed: mayTake, now: now.getTime(), chosen: new Set(readProposals().swaps.map((s) => s.to)), need: hamsNeed ?? 0 })
        .map((e: Slot): Slot => {
          const own = slidesOwnReps(e.name) && !e.ownReps ? ownRepsOf(e.name, { who: ladderWho, rowsOf: zeroKgRows }) : null;
          return own ? { ...e, ownReps: own } : e;
        })
      : hinged;
    // dp_incline_first_v1 — the list keeps its places until it is finished (the trims read positions);
    // the loads are priced for the order he will train in.
    const inclineLeads = !finishing && isEnabled('dp_incline_first_v1') && useOnboardingStore.getState().data.goal !== 'forta';
    const inSafeOrder = <T,>(xs: ReadonlyArray<T>, nameOf: (e: T) => string): ReadonlyArray<T> => (backLoad
      ? safeOrder(xs, nameOf, { leading, keepFirst }) : xs);
    const inTrainedOrder = <T,>(xs: ReadonlyArray<T>, nameOf: (e: T) => string): ReadonlyArray<T> => inSafeOrder(inclineLeads
      ? ownPressOrder(inclineFirst(xs, nameOf), nameOf, sharedLog()) : xs, nameOf);
    const trainedOrder = inTrainedOrder(planExercises, (e) => e.name);
    // Deload engine emits intensity_modifier object always (IDLE state =
    // {rir_increment:0, intensity_pct_decrement:0}). 'minus' only when
    // ACTIVE deload (any non-zero modifier field). Phase 7+ wires 'plus'
    // via Energy Adjustment composite output.
    const mod = plan.intensityModifier as { rir_increment?: number; intensity_pct_decrement?: number } | null;
    const hasActiveDeload = mod !== null && (
      (mod.rir_increment ?? 0) > 0 || (mod.intensity_pct_decrement ?? 0) > 0
    );
    // One step per exercise (each a full DP recommendation): the UI breathes in between.
    const priced = async (idx: number, prior: ReadonlyArray<{ name: string; sets: number }>, ex: Slot = planExercises[idx]!): Promise<PlannedExercise> => {
      const easierNote = ex.easierOf
        ? { swapReason: t(ex.ownReps ? 'workout.preview.tooHardVariant' : 'workout.preview.tooHeavyAtBottom', { original: toExerciseDisplay(ex.easierOf).name }) } : null;
      const step = await composeStep(run, 'exercise', () => {
      // priorExercises = the exercises positioned BEFORE this one in today's plan,
      // so a small-muscle isolation later in the session is discounted for the
      // synergist load the earlier compounds already imposed on it (intra-session
      // pre-fatigue). idx 0 → [] → no discount (nothing precedes it).
      const build = (sets: number, before?: number): PlannedExercise => toPlannedExercise(
        { ...ex, sets },
        idx,
        experienceEn,
        readinessScore,
        restRange,
        coldStartProfile,
        prior,
        { ...(sorePressReps(ex.name, now.getTime()) ? { repRange: null, intensityCorridor: null, firstLoadReps: plan.firstLoadReps ?? null } : { ...bandOf(ex.name), intensityCorridor }), rirTarget: rirTargetMod, lighterWeek: hasActiveDeload, ...(before !== undefined ? { before } : {}) },
      );
      return (finishing ? restOfLift(ex.name, ex.sets, now, build) : null) ?? build(ex.sets);
      });
      return { ...step, ...easierNote, ...(ex.keepsSets ? { keepsSets: true } : {}) };
    };
    // `list` with other lifts or sets in the same places: only a new lift gets a new load.
    const withLifts = async (list: ReadonlyArray<PlannedExercise>, next: ReadonlyArray<{ name: string; sets: number }>): Promise<PlannedExercise[]> => {
      const order = inTrainedOrder(next, (e) => e.name);
      const out: PlannedExercise[] = [];
      for (const [i, e] of list.entries()) {
        const { name, sets } = next[i]!;
        if (name !== (e.engineName ?? e.name)) out.push({ ...await priced(i, order.slice(0, order.indexOf(next[i]!)), { name, sets }), sets });
        else out.push(sets === e.sets ? e : { ...e, sets });
      }
      return out;
    };
    const mapped: PlannedExercise[] = [];
    for (let idx = 0; idx < planExercises.length; idx++) {
      mapped.push(await priced(idx, trainedOrder.slice(0, trainedOrder.indexOf(planExercises[idx]!))));
    }
    // Persona-aware TIME budget — bound the session by a realistic, rest-
    // inclusive duration. resolvePersonaId reads user.persona / age (the same
    // userState slice the pipeline + specialization Gate 1 consume); null/unknown
    // → gigica. The trim is a pure tail-first transform: it shaves sets from /
    // drops the LOWEST-priority (TAIL) exercises until the session fits the hard
    // cap, never touching the FRONT priority/weak/imbalance groups, and never
    // below the floor (~4 exercises / 2 sets / ~25min). Warmup is folded into the
    // duration the trim measures against (rest-inclusive, same estimator).
    // Mirror the builder's persona resolution exactly (meta.persona Gate 1):
    // pass age ONLY when it is a real number, else {} → resolvePersonaId default
    // 'gigica'. A null age must NOT coerce to 0 (Number(null)=0 → marius); the
    // {} guard keeps an empty/cold-start user on the conservative gigica cap.
    const personaUser = userState.user as { persona?: string; age?: unknown };
    const personaAge = Number(personaUser.age);
    const personaId = resolvePersonaId(
      typeof personaUser.persona === 'string'
        ? { persona: personaUser.persona }
        : Number.isFinite(personaAge)
          ? { age: personaAge }
          : {},
    );
    // Fatigue-aware cap: scale the flat persona ceiling by the session's
    // systemic fatigue cost (clusterFatigueFactor) — a LEGS/LOWER day caps lower
    // than an UPPER/PUSH/PULL day at the SAME persona (heavy lower-body = CNS +
    // systemic load + long rests). plan.sessionType is the engine's day-of-week
    // tag (PUSH/PULL/LEGS/LOWER/UPPER/FULL). Missing/unknown → factor 1.0 →
    // identical to the flat cap. Round so the cap stays a whole-minute ceiling.
    const sessionTypeTag = typeof plan.sessionType === 'string' ? plan.sessionType : null;
    const personaFatigueCap = Math.round(
      personaTimeCapMin(personaId) * clusterFatigueFactor(sessionTypeTag),
    );
    // User-chosen pre-session TIME budget ("I only have N min today", EnergyCheck).
    // It only ever SHRINKS the cap — min(personaFatigueCap, userTimeMin) — never
    // EXTENDS past the persona/fatigue ceiling (safety: a generous user choice
    // can't blow past the realistic load the persona model allows). null / unset
    // → byte-identical to the prior persona+fatigue-derived cap. The trim floor
    // (>=4 ex / >=2 sets / >=25 min) still protects an impossibly-short pick.
    const userTimeMin = options._noUsualMinutes ? null : pickedMinutes(now);
    const hasUserTimeCap =
      typeof userTimeMin === 'number' && Number.isFinite(userTimeMin) && userTimeMin > 0;
    // dp_user_time_budget_extends_v1 — the stated budget governs in BOTH directions.
    // Legacy took min(persona, user), so an answer LARGER than the persona ceiling
    // was silently discarded: a 36-year-old resolves to gigica (cap 75, soft target
    // 60; on a LEGS day 75x0.8 = 60 cap / 45 target), so "I have 90 minutes" changed
    // nothing and every session still came back under an hour — Andura asked a
    // question and then ignored the answer. ON: an explicit budget sets the cap,
    // bounded only by ABSOLUTE_SESSION_CAP_MIN. No budget → the persona cap exactly
    // as before (byte-identical; the sims never set one).
    const timeCapMin = hasUserTimeCap
      ? isEnabled('dp_user_time_budget_extends_v1')
        ? Math.min(userTimeMin as number, ABSOLUTE_SESSION_CAP_MIN)
        : Math.min(personaFatigueCap, userTimeMin as number)
      : personaFatigueCap;
    // dp_no_limit_full_session_v1 — no minutes picked = the whole planned session: none of
    // the time trims below runs. The set caps that are not about time stay.
    const noTimeLimit = !hasUserTimeCap && isEnabled('dp_no_limit_full_session_v1');
    // HARD USER TIME-CAP fit (dp_hard_time_cap_v1) — the persona-derived floor (>=4 ex /
    // per-position sets / >=25min) stops the trim short of a tight USER budget (4 heavy
    // compounds at 3 sets, 180s rests ≈ 52min never reaches a stated 35-min cap — the
    // /10 eval's "~50% over a hard cap" defect). The hard-cap floor-pierce is armed ONLY
    // when (a) the user EXPLICITLY set sessionTimeBudgetMin AND (b) that user budget is
    // the BINDING cap (tighter than the persona/fatigue ceiling — a generous user pick
    // never pierces) AND (c) the flag is ON. Persona-cap-only sessions keep their floor
    // byte-identical; the focus drop-guard still protects the focus in the shrunk session.
    const userHardCap =
      hasUserTimeCap &&
      (userTimeMin as number) <= personaFatigueCap &&
      isEnabled('dp_hard_time_cap_v1');
    // F2 #1 — scale set counts by the readiness verdict's graded volumeMultiplier
    // (LIGHT 0.7 / MODERATE 0.85 / NORMAL and PR 1.0), floored at MIN_SETS_PER_EX.
    // This consumes the dropped readiness ramp (Path A — sets, not weight); the
    // dp.js < 60 HOLD cliff still owns the load. Applied BEFORE the trim so the
    // time budget measures the readiness-scaled session. 1.0 → byte-identical.
    // CUT-AWARE (dp_readiness_cut_no_prboost_v1): in an active CUT a high-readiness
    // user must NOT get the PR_DAY ×1.1 set BOOST (+~10% volume in a deficit — the
    // exact case the readiness model suppresses; getReadinessVerdict maps a CUT-high
    // to SOLID 1.0). OFF → isInCut false → the prior boost-in-cut behavior (byte-
    // identical, pinned OFF in fp).
    const readinessInCut =
      isEnabled('dp_readiness_cut_no_prboost_v1') && resolveActivePhase() === 'CUT';
    // hasHistory — a no-history user must NOT silently get the PR_DAY ×1.1 set boost
    // (the card via getReadiness already gates PR-day on history; this seam dropped it,
    // defaulting hasHistory=true → a phantom boost while the card showed NORMAL). Same
    // source the card consumer reads (useWorkoutStore.sessionsHistory).
    const readinessHasHistory = useWorkoutStore.getState().sessionsHistory.length > 0;
    // #70-D1 — the emphasized focus groups (the user's look preset) so the energy
    // cut FLOORS them at their pre-cut sets (preserve the priority muscle in a
    // deficit) instead of dragging the emphasized region below its band. balanced /
    // no focus → empty set → the cut is the plain MIN-compose (byte-identical).
    const emphasizedRoGroups = energyMod
      ? resolveEmphasizedGroups(useOnboardingStore.getState().data.focusPreset)
      : null;
    // NUTR-VOL-1 (dp_readiness_energy_min_v1) — the readiness verdict's volumeMultiplier
    // and the energy magnitude's volumeFactor are BOTH Path-A volume cuts. Running the
    // two scalers back-to-back MULTIPLIED them (0.85×0.70 = 0.595, ~40% loss) — but both
    // the compose.ts + ceiling.js docstrings DOCUMENT a MIN-style ~30% never-double-cut
    // floor. When ON, the two cuts compose with a single MIN applied ONCE (the deeper
    // stressor governs, never their product). A SURPLUS (energyVol > 1) keeps the prior
    // sequential apply (a surplus must stay MRV-bounded + must NOT cancel a readiness
    // cut). OFF → the prior back-to-back multiply (byte-identical, pinned OFF in fp).
    // dp_return_sets_v1 — a heavy lift on its first session back keeps its 2-3 sets below.
    const returningIds = new Set(mapped.filter((_, i) => (planExercises[i] as { returning?: boolean }).returning).map((e) => e.id));
    const readinessVolMult = readinessSetMultiplier(readinessScore, {
      isInCut: readinessInCut, hasHistory: readinessHasHistory,
    });
    const energyVolFactor = energyMod ? energyMod.volumeFactor : 1;
    const minCompose =
      isEnabled('dp_readiness_energy_min_v1') &&
      Number.isFinite(readinessVolMult) && readinessVolMult > 0 && readinessVolMult < 1 &&
      Number.isFinite(energyVolFactor) && energyVolFactor > 0 && energyVolFactor < 1;
    let energyScaled: TrimmableExercise[];
    if (minCompose) {
      // Both are cuts → apply the deeper one ONCE via scaleSetsByEnergy (which carries
      // the emphasis/compound floors), starting from the UNSCALED sets so the total cut
      // is MIN(readiness, energy), never their product.
      energyScaled = scaleSetsByEnergy(mapped, Math.min(readinessVolMult, energyVolFactor), emphasizedRoGroups, returningIds);
    } else {
      // #76 — energy → VOLUME modulation applied AFTER the readiness scale (surplus /
      // single-stressor / flag-OFF path) and BEFORE the time-budget trim. KEEP-LOAD:
      // only sets move, the prescribed kg is untouched. energyMod null → factor 1.0 →
      // byte-identical to the readiness-scaled session.
      const readinessScaled = scaleSetsByReadiness(mapped, readinessScore, readinessInCut, readinessHasHistory);
      energyScaled = energyMod
        ? scaleSetsByEnergy(readinessScaled, energyMod.volumeFactor, emphasizedRoGroups, returningIds)
        : readinessScaled;
    }
    // The set minimums above are for a whole day: one owed set came back as three.
    if (finishing) {
      energyScaled = energyScaled.map((e, i) => ({ ...e, sets: Math.min(e.sets, planExercises[i]!.sets) }));
    }
    // FOCUS-FLOOR DROP-GUARD (dp_split_rebalance_v1) — on a slot-limited FOCUS day the
    // BLIND tail-first time-trim dropped the sole maintained leg / sole biceps slot OR
    // the emphasized width work (slot-guarantee + focus-policy place them, but they sit
    // in the tail behind the lead compounds). Build the drop-guard so those FLOOR slots
    // survive the trim. Gated on the split-rebalance flag (forced OFF in fp → undefined
    // → byte-identical). Applies on FULL days (the de-emphasis/region floor — the freq≤3
    // slot-crunch) AND on UPPER/PUSH days (the EMPHASIZED-signature lead — a freq≥4
    // shoulders/chest UPPER day whose lateral/flye otherwise loses to a non-focus 2nd
    // back compound under a tight time cap). PULL/LEGS carry no emphasized upper-body
    // signature, so the guard adds nothing there. balanced / no focus → null → no guard.
    const guardDayType =
      typeof plan.sessionType === 'string' ? plan.sessionType.toUpperCase() : '';
    // #R6b — spate (disc/lower-back) injury active this session (read with the SAME
    // injected clock getDailyWorkout's exclusion uses, so they agree). When ON, the
    // drop-guard ALSO holds the spine-neutral leg-curl backfill through the trim — and
    // because that hold is independent of focus, it builds the guard on a LEG day too
    // (LOWER/LEGS), where a disc user's only safe hamstring mover is most at risk of
    // being trimmed. Gated on dp_legcurl_guarantee_v1 (pinned OFF in fp). No injury →
    // false → byte-identical guard.
    const spateInjured =
      isEnabled('dp_legcurl_guarantee_v1') &&
      contraindicatedGroupsFromPainCdl(now.getTime()).includes('spate');
    // #LEG posterior+quad floor — protect the FULL-day quad + posterior slots the
    // sessionBuilder floor seated from the tail-first time-trim (else the quad re-orphans).
    const posteriorFloorFull =
      isEnabled('dp_posterior_chain_floor_v1') && guardDayType === 'FULL';
    // #WIDTH lateral-delt guarantee (dp_lateral_delt_guarantee_v1) — on a v-taper/shoulders
    // focus the sessionBuilder seats a direct lateral raise; hold it through the tail-first
    // trim so the OHP-only day is not re-created. Scoped to v-taper/shoulders (the only
    // width-look focuses the guarantee fires for). false → byte-identical guard.
    const guardFocusPreset = useOnboardingStore.getState().data.focusPreset;
    const lateralDeltGuard =
      isEnabled('dp_lateral_delt_guarantee_v1') &&
      (guardFocusPreset === 'v-taper' || guardFocusPreset === 'shoulders');
    // CALF delivery floor (dp_calf_delivery_floor_v1) — on a LEG-training day (FULL/LOWER/
    // LEGS) the sessionBuilder calf floor seats a calf slot; hold its last slot through the
    // tail-first trim so a tight-time forta leg day does not re-orphan calves. false →
    // byte-identical guard.
    const calfDeliveryGuard =
      isEnabled('dp_calf_delivery_floor_v1') &&
      (guardDayType === 'FULL' || guardDayType === 'LOWER' || guardDayType === 'LEGS');
    const wantsDropGuard =
      (isEnabled('dp_split_rebalance_v1') &&
        (guardDayType === 'FULL' || guardDayType === 'UPPER' || guardDayType === 'PUSH')) ||
      (spateInjured &&
        (guardDayType === 'FULL' || guardDayType === 'LOWER' || guardDayType === 'LEGS')) ||
      posteriorFloorFull ||
      lateralDeltGuard ||
      calfDeliveryGuard;
    const dropGuard = wantsDropGuard
      ? buildFocusFloorDropGuard(
        guardFocusPreset, spateInjured, posteriorFloorFull, lateralDeltGuard, calfDeliveryGuard,
      )
      : null;
    // dp_abs_direct_v1 — on an ab day the ab slot is part of the plan: the trims that drop
    // MEV-0 groups first (abs, forearms) must not undo it. Sets can still be shaved.
    const absHeld = plan.absDirect
      ? (list: ReadonlyArray<TrimmableExercise>, idx: number): boolean => {
        const e = list[idx];
        return !!e && (getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string } | null)
          ?.muscle_target_primary === 'core';
      }
      : null;
    const trimGuard = absHeld
      ? (list: ReadonlyArray<TrimmableExercise>, idx: number): boolean =>
        absHeld(list, idx) || (dropGuard ? dropGuard(list, idx) : false)
      : dropGuard;
    // The user's own pace (median real / estimated duration over his last sessions).
    const pace = isEnabled('dp_pace_duration_v1') || isEnabled('dp_pace_trim_v1')
      ? personalPaceFactor(useWorkoutStore.getState().sessionsHistory ?? [], restRange)
      : 1;
    // dp_user_cap_own_pace_v1 (Codex audit 12-15 program #11) — the minutes he picked are
    // HIS minutes: a slower pace fits the pick in his pace. The persona cap stays standard.
    const trimCapMin = isEnabled('dp_user_cap_own_pace_v1') && hasUserTimeCap && timeCapMin === userTimeMin && pace > 1
      ? timeCapMin / pace
      : timeCapMin;
    const fatigueTrimmed = noTimeLimit ? energyScaled : trimSessionToTimeBudget(
      energyScaled,
      warmup?.durationMin ?? 0,
      trimCapMin,
      trimGuard ?? undefined,
      userHardCap,
    );
    // dp_lone_day_mev_time_v1 — the fatigue-scaled cap (legs 75 x 0.8) may not take a group
    // trained once a week under its weekly MEV: trim from the plan to the persona cap in
    // his own minutes, taking only from groups above MEV.
    // dp_glute_squat_credit_v1 — squats and hinges count half toward the glute minimum.
    const gluteFocus = resolveEmphasizedGroups(useOnboardingStore.getState().data.focusPreset).has('fese');
    const planFloors = (plan as { __dayFloors?: Record<string, number> }).__dayFloors;
    const gluteFloor = { fese: planFloors?.fese ?? ISRAETEL_BASELINES.glutes!.MEV };
    const creditedFloor = gluteFocus ? gluteFloor : withGluteCredit(gluteFloor, energyScaled);
    const timeTrimmed = isEnabled('dp_lone_day_mev_time_v1') && !hasUserTimeCap && !noTimeLimit
      ? mevSafeTrim(
        energyScaled,
        fatigueTrimmed,
        (xs) => computeEstimatedDurationMin(xs, warmup?.durationMin ?? 0) ?? 0,
        (e, i) => trimSetFloor(e, i, false),
        trimCapMin,
        personaTimeCapMin(personaId),
        pace,
        (plan as { __loneDayGroups?: string[] }).__loneDayGroups,
        creditedFloor === gluteFloor ? planFloors : { ...planFloors, ...creditedFloor },
      )
      : fatigueTrimmed;
    // dp_pace_trim_v1 (founder 2026-11-16: "sa nu facem antrenament de 2 ore") — the trim
    // above measures the standard estimate, ~1.5× fast for him (a "55 min" Friday ran ~83).
    // When the day is still over the cap in HIS minutes, exercises of groups with NO weekly
    // minimum (MEV 0: abs, forearms) go first, last one first. A full pace-scaled trim cut
    // his Friday legs to 2 calf sets — groups with a minimum are never touched here.
    const paceTrimmed = isEnabled('dp_pace_trim_v1') && !noTimeLimit
      ? dropNoMinimumOverCap(timeTrimmed, warmup?.durationMin ?? 0, pace, timeCapMin, absHeld ?? undefined)
      : timeTrimmed;
    // dp_weekly_mev_floor_v1 — the sets each group needs today, inside his minutes. A low
    // readiness day keeps its cut (0 = the REST verdict, which cuts nothing).
    const { __mevNeeds: mevNeeds, __mevAdded: mevAdded, __sessionSetCap: sessionSetCap } =
      plan as { __mevNeeds?: Record<string, number>; __mevAdded?: string[]; __sessionSetCap?: number | null };
    let trimmedExercises = paceTrimmed;
    // dp_picked_time_rotates_v1 — the day is longer than the minutes he picked: fewer lifts, in turn.
    const inHisMinutes = (xs: ReadonlyArray<TrimmableExercise>): number =>
      (computeEstimatedDurationMin(xs, warmup?.durationMin ?? 0) ?? 0) * Math.max(1, pace);
    const shortDay = hasUserTimeCap && isEnabled('dp_picked_time_rotates_v1') && inHisMinutes(energyScaled) > timeCapMin;
    let leftForNext: string[] = [];
    const weekMinimums = (): Record<string, number> => {
      const { goal, age, experience } = useOnboardingStore.getState().data;
      return weeklyMinimums({ maintenanceDose: goal === 'mentenanta' && (Number(age) >= 60 || experience === 'incepator') });
    };
    const loggedRows = (): Array<{ ex: string; ts: number }> => sharedLog() as Array<{ ex: string; ts: number }>;
    // Not on what is left of a day: the needs are the whole day's, the morning's sets included.
    const mayTopUp = mevNeeds !== undefined && !finishing && !(readinessVolMult > 0 && readinessVolMult < 1);
    const mainSlotIds = new Set(mapped.filter((_, i) => (planExercises[i] as { mainSlot?: boolean }).mainSlot).map((e) => e.id));
    const builtSets = new Map(mapped.map((e, i) => [e.id, { built: planExercises[i]!.sets, got: e.sets }]));
    // dp_lift_access_v1 — a Nordic takes no set over its own dose.
    const atItsDose = (e: TrimmableExercise): boolean => {
      const name = e.engineName ?? e.name;
      return isNordic(name) && e.sets >= (doseOf(name, zeroKgRows(name), now.getTime())?.sets ?? 0);
    };
    const topUpFocus = resolveEmphasizedGroups(useOnboardingStore.getState().data.focusPreset);
    const topUpLimits = {
      duration: inHisMinutes,
      maxSets: sessionSetCap ?? null,
      setFloor: (e: TrimmableExercise, i: number): number => trimSetFloor(e, i, false),
      // A lift on its comeback ramp (DP took a set off, or returnSets did) keeps the lower count.
      isLocked: (e: TrimmableExercise): boolean => {
        const s = builtSets.get(e.id);
        return returningIds.has(e.id) || (s !== undefined && s.got < s.built) || atItsDose(e);
      },
      asMain: (e: TrimmableExercise): boolean => mainSlotIds.has(e.id),
      keepGroups: topUpFocus,
      focusGives: (plan as { __focusGives?: boolean }).__focusGives === true,
      // With a focus on two or three days a lift that leaves has no other day to come back on.
      ...(backLoad && (topUpFocus.size === 0 || ((plan as { __activeWeek?: boolean[] }).__activeWeek?.filter(Boolean).length ?? 0) >= 4)
        ? { mayLeave: (e: TrimmableExercise): boolean => !returningIds.has(e.id) && !absHeld?.([e], 0) } : {}),
    };
    // dp_kept_days_minimum_v1 - four kept days over 60 may take longer than the persona's cap for the minimums.
    const usualCapMin = Math.max(Math.min(personaTimeCapMin(personaId), MEV_TOPUP_MAX_MIN), (plan as { __dayMaxMin?: number }).__dayMaxMin ?? 0);
    // The whole day with its sets topped up: his minutes cut this one, no lift gets more sets than here.
    const wholeDay = (): TrimmableExercise[] => (mevNeeds && mayTopUp ? mevTopUp(energyScaled, energyScaled, {
      ...topUpLimits, capMin: usualCapMin, needs: gluteFocus ? mevNeeds : withGluteCredit(mevNeeds, energyScaled),
    }) : []);
    // dp_focus_keeps_minimum_v1 - with a focus the cut follows what each group needs today.
    const { __focusGives: focusGives, __mevCutNeeds: cutNeeds } = plan as { __focusGives?: boolean; __mevCutNeeds?: Record<string, number> };
    const inTurn = (): string[] => {
      const rows = loggedRows();
      const groups = [...new Set(energyScaled.map((e) =>
        (getExerciseMetadata(e.engineName ?? e.name) as { muscle_target_primary?: string } | null)?.muscle_target_primary ?? ''))];
      return groupsByTurn(groups, {
        without: daysWithout(rows, now.getTime(), groups), isFocus: (g) => topUpLimits.keepGroups.has(g),
        minimums: weekMinimums(), done: setsDone(rows, now, 'monday'),
      });
    };
    const byNeeds = (cut: ReadonlyArray<TrimmableExercise>, whole: ReadonlyArray<TrimmableExercise>, needs: Record<string, number>): TrimmableExercise[] => {
      // On an arms focus an arm leads, not the shoulders.
      const { focusPreset } = useOnboardingStore.getState().data;
      const focus = resolveEmphasizedGroups(focusPreset, effectiveFocusPreset(focusPreset, isEnabled('dp_arms_signature_v1')));
      return cutToNeeds(whole, cut, {
        ...topUpLimits, capMin: timeCapMin, needs: gluteFocus ? needs : withGluteCredit(needs, cut), lead: inTurn().find((g) => focus.has(g)),
      });
    };
    const byCut = focusGives && cutNeeds && mayTopUp ? cutNeeds : null;
    // What waits in every cut (0) is not promised for next time.
    const leftOver = (minimums: Record<string, number>, rows: Array<{ ex: string; ts: number }>): string[] =>
      leftForNextTime(energyScaled, trimmedExercises, minimums, setsDone(rows, now, 'today')).filter((g) => byCut?.[g] !== 0);
    if (shortDay) {
      const minimums = weekMinimums();
      const rows = loggedRows();
      // Never more sets on a lift than on the whole day: there some went to a group short of its week.
      const whole = new Map(wholeDay().map((e) => [e.id, e.sets]));
      const most = energyScaled.map((e) => ({ ...e, sets: Math.min(e.sets, whole.get(e.id) ?? e.sets) }));
      // In the order he will train in: of two chest presses the incline one stays.
      trimmedExercises = fitPickedTime(inclineLeads ? inclineFirst(most, (e) => e.engineName ?? e.name) : most, {
        turn: inTurn(),
        duration: inHisMinutes,
        capMin: timeCapMin,
      });
      if (byCut) trimmedExercises = byNeeds(trimmedExercises, wholeDay(), byCut);
      leftForNext = leftOver(minimums, rows);
    }
    const keptDay = plan as { __dayMaxMin?: number; __coreDue?: boolean };
    if (keptDay.__dayMaxMin !== undefined && !hasUserTimeCap) {
      trimmedExercises = holdToMinutes(paceTrimmed, {
        needs: !mevNeeds || gluteFocus ? mevNeeds ?? {} : withGluteCredit(mevNeeds, paceTrimmed),
        duration: inHisMinutes,
        capMin: KEPT_DAY_MAX_MIN,
        mayGo: (e) => !keptDay.__coreDue && hasNoWeeklyMinimum(e),
      });
    }
    if (!shortDay && mevNeeds && mayTopUp) {
      const ownMin = inHisMinutes;
      const capMin = hasUserTimeCap ? timeCapMin : usualCapMin;
      // An exercise the floor added on top goes first when the day does not fit.
      const isAdded = (e: TrimmableExercise): boolean => mevAdded?.includes(e.engineName ?? e.name) ?? false;
      const fitted = !noTimeLimit && ownMin(trimmedExercises) > capMin ? trimmedExercises.filter((e) => !isAdded(e)) : trimmedExercises;
      const whole = hasUserTimeCap && focusGives ? wholeDay() : [];
      trimmedExercises = ownMin(whole) > capMin ? byNeeds(fitted, whole, cutNeeds ?? mevNeeds) : mevTopUp(energyScaled, fitted, {
        ...topUpLimits, capMin, needs: gluteFocus ? mevNeeds : withGluteCredit(mevNeeds, fitted),
      });
      // dp_lower_focus_upper_75_v1 - the upper days of a 5-day lower focus stay within 75 minutes.
      const days = (plan as { __activeWeek?: boolean[] }).__activeWeek?.filter(Boolean).length;
      if (isEnabled('dp_lower_focus_upper_75_v1') && !hasUserTimeCap && days === 5
        && guardFocusPreset === 'lower' && guardDayType === 'UPPER') {
        trimmedExercises = shaveToMinutes(trimmedExercises, { needs: mevNeeds, duration: ownMin, capMin: MEV_TOPUP_MAX_MIN });
      }
    }
    // dp_session_back_load_v1 - without equipment, the push-up sets nobody needs today go to the back.
    if (backLoad && noStation && !shortDay && mayTopUp && guardDayType === 'UPPER' && experienceEn !== 'beginner') {
      trimmedExercises = await withLifts(trimmedExercises, pullForPush(trimmedExercises.map((e) => ({ name: e.engineName ?? e.name, sets: e.sets })),
        { needs: mevNeeds, focus: topUpLimits.keepGroups, allowed: safePick.allowed }));
    }
    // ══ PERSONA-AWARE MRV CEILING (dp_mrv_ceiling_v1, 2026-06-15) ══════════════════════
    // No muscle's TRUE DELIVERED weekly hard-set total may exceed its persona MRV. The
    // budget is already MRV-clamped, but an OVER-TRAINED group DELIVERS ~1.3-1.8× its
    // budget (the split-asymmetry leak), so a high-frequency focus still lands above the
    // persona-feasible MRV (eval p4/p5/p12_shoulders_5d deliver 28 vs the persona shoulder
    // ceiling ~20-24, p3_lower_7d hams 28 vs 20). Here at the COMPOSE seam — AFTER the
    // readiness/energy scale + the time-budget trim — `trimmedExercises` is the FINAL plan
    // the judge counts, so this is the only altitude that reads the TRUE delivered total
    // (an engine-only ceiling reads the PRE-trim sets and over-counts → false-trims a
    // config the time-cap already shrank under MRV). We re-compose every active day of THIS
    // week through the SAME seam (composePlannedWorkoutToday, _mrvRecompute=true so it does
    // NOT recurse), sum the FINAL delivered by primary muscle, and DOWN-SCALE today's
    // exercises ONLY for muscles whose true weekly delivered exceeds the persona ceiling.
    // PARETO BY CONSTRUCTION: a config where every muscle is already <= ceiling resolves to
    // null → trimmedExercises is returned unchanged (byte-identical). _mrvRecompute pass →
    // skipped (returns the pre-ceiling delivered). Flag OFF → skipped → byte-identical.
    let exercises = trimmedExercises;
    let weekSets: Record<string, Record<number, number>> | null = null;
    if (isEnabled('dp_mrv_ceiling_v1') && options._mrvRecompute !== true) {
      const planActiveWeek = (plan as { __activeWeek?: boolean[] }).__activeWeek;
      const planDayIdx = (plan as { __dayIdx?: number }).__dayIdx;
      if (Array.isArray(planActiveWeek) && typeof planDayIdx === 'number') {
        const ceilings = personaMrvCeilings({
          experience: useOnboardingStore.getState().data.experience,
          sex: coldStartProfile.sex,
        });
        // CALENDAR-day stepping (not fixed 86400000ms): mapDateToIndex reads LOCAL
        // getDay(), so across a DST transition a fixed-ms Monday + sibling offsets
        // disagree with the local-day index and mis-attribute a day's volume. Build
        // Monday + each sibling via setDate (the same idiom as getWeekStartIso).
        const monday = new Date(now);
        monday.setDate(monday.getDate() - planDayIdx);
        monday.setHours(0, 0, 0, 0);
        // The TODAY-ONLY 'Alta grupa' override (options.differentMuscle) must NOT leak
        // into the sibling recompose: spreading it into every sibling day builds a
        // PHANTOM week where all 7 days are the overridden cluster, so the weekly-
        // delivered baseline (which decides today's MRV ceiling) is computed off a
        // fictional week. Strip it — the siblings revert to their REAL persisted
        // schedule. Today's own day (dIdx===planDayIdx) still reuses trimmedExercises
        // above, so today keeps the swap; only the sibling BASELINE is the schedule's.
        const {
          differentMuscle: _omitToday,
          differentMuscleCluster: _omitTodayPick,
          _run: _omitRun,
          ...restOpts
        } = options;
        // dp_time_per_day_v1 — a day without a limit is the workout it is with nothing set at all.
        const usualMin = hasUsualMinutes();
        const baseOpts = usualMin && !hasUserTimeCap ? { ...restOpts, _noUsualMinutes: true } : restOpts;
        const planned: Record<number, ReadonlyArray<{ name: string; engineName?: string; sets: number }>> = {};
        const composeDay = async (dIdx: number) => {
          // A sibling day == today → reuse the already-built final plan (no recompose).
          if (dIdx === planDayIdx) return { exercises: trimmedExercises };
          // Superseded: no more siblings for a plan nobody will get.
          if (run && run.superseded) throw new ComposeSuperseded();
          const d = new Date(monday);
          d.setDate(monday.getDate() + dIdx);
          // Siblings are the same for every caller this week (today's card, each
          // day preview, the workout screen): share them through the plan cache,
          // which recomposes on any stored change, a new day or after 15 min.
          const sibKey = `mrvsib|${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|${JSON.stringify(baseOpts)}`;
          const sib = await cachedPlan(sibKey, (sibRun) =>
            composePlannedWorkoutToday(d, {
              ...baseOpts,
              _mrvRecompute: true,
              _run: sibRun,
            }),
          );
          if (sib) planned[dIdx] = sib.exercises;
          return sib ? { exercises: sib.exercises } : null;
        };
        const weekDelivered = await recomputeWeeklyDelivered({
          activeWeek: planActiveWeek,
          composeDay,
        });
        await composeYield(run);
        // dp_time_per_day_v1 — inside today's minutes, sets for the groups the other days are too short for.
        if (usualMin && hasUserTimeCap && mayTopUp) {
          const minimums = weekMinimums();
          const rows = loggedRows();
          const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
          const needs = needsBesideWeek({
            minimums, planned, today: planDayIdx,
            logged: setsByWeekday(rows, tomorrow, planDayIdx + 1, (n) =>
              (getExerciseMetadata(canonicalLoggedName(n)) as { muscle_target_primary?: string } | null)?.muscle_target_primary,
            gluteFocus ? undefined : gluteShare),
          });
          trimmedExercises = mevTopUp(energyScaled, trimmedExercises, {
            ...topUpLimits, capMin: timeCapMin, needs: gluteFocus ? needs : withGluteCredit(needs, trimmedExercises),
          });
          if (shortDay) leftForNext = leftOver(minimums, rows);
          exercises = trimmedExercises;
        }
        // A day of this week he already trained counts as he trained it, a rest day too; one with nothing
        // logged stays as planned (weekDayNeeds' rule). weekSets below keeps what the week meant to give.
        const trained = setsByWeekday(loggedRows(), now, planDayIdx, canonicalLoggedName);
        const done = Object.keys(trained).map(Number);
        const asTrained = done.length === 0 ? weekDelivered : await recomputeWeeklyDelivered({
          activeWeek: planActiveWeek.map((on, d) => on || trained[d] !== undefined),
          composeDay: async (d) => ({
            exercises: trained[d] ? Object.entries(trained[d]).map(([name, sets]) => ({ name, sets }))
              : d === planDayIdx ? trimmedExercises : [...(planned[d] ?? [])],
          }),
        });
        const dayTargets = resolveMrvCeilingDirective({ weekDelivered: asTrained, ceilings, done });
        if (dayTargets) exercises = applyMrvCeilingScale(trimmedExercises, dayTargets, planDayIdx);
        weekSets = plannedSetsByDay(weekDelivered, dayTargets);
      }
    }
    // dp_session_back_load_v1 - on the finished list: a lift that did not fit his minutes asks for no swap.
    if (backLoad) {
      const rowsTurn = [...regular.keys()].some(isUnsupportedRow) && daysThisWeek(rowsNow, now, isHeavyHinge) > 0 && daysThisWeek(rowsNow, now, isUnsupportedRow) === 0;
      const day = twoOnTheBack(exercises.map((e) => ({ name: e.engineName ?? e.name, sets: e.sets })), safePick, rowsTurn);
      exercises = await withLifts(exercises, keepFirst ? benchOffTheBar(day, safePick) : day);
    }
    // dp_core_closes_day_v1 - on the finished list, so the seat and trim steps above (which read
    // positions) keep the same lifts and sets: order only.
    if (inclineLeads) exercises = inclineFirst(exercises, (e) => e.engineName ?? e.name);
    exercises = [...inSafeOrder(exercises, (e) => e.engineName ?? e.name)];
    if (!finishing && isEnabled('dp_core_closes_day_v1')) exercises = coreLast(exercises, (e) => e.engineName ?? e.name);
    // The lifts left out to fit his minutes tire nothing: the loads follow the ones that stay.
    if (shortDay && options._mrvRecompute !== true) {
      const order = inTrainedOrder(exercises, (e) => e.engineName ?? e.name);
      const follow: TrimmableExercise[] = [];
      for (const e of exercises) {
        const before = order.slice(0, order.indexOf(e)).map((x) => ({ name: x.engineName ?? x.name, sets: x.sets }));
        const at = mapped.findIndex((m) => m.id === e.id);
        // One that was swapped after the cut has no place in the plan.
        const own = at < 0 ? { ...await priced(follow.length, before, { name: e.engineName ?? e.name, sets: e.sets }), id: e.id } : await priced(at, before);
        follow.push({ ...own, sets: e.sets, restSec: e.restSec });
      }
      exercises = follow;
    }
    // WARM-UP RAMP (dp_warmup_ramp_v1, default OFF). The session-level warm-up LINE
    // above ("Incalzire ~X min") is what a clipboard says; a real coach also ramps
    // the day's OPENING compound with ascending primer sets (50/70/90% of the working
    // load). Compute the ramp from the FINAL first exercise (the lead lift survives
    // the tail-first trim, idx 0 keeps its 3-set floor) — ONLY when it is a tier-1,
    // reps-metric, NON-bodyweight lift (a bodyweight/time/carry opener has no working
    // kg to ramp toward). warmupRampFor itself returns [] below its load thresholds.
    // Attached ADDITIVELY to the warmup object (the only consumer is WorkoutPreview;
    // the PlannedExercise rows are untouched, so substitution/volume/duration are
    // byte-identical). Flag OFF / no qualifying opener / empty ramp → field omitted →
    // byte-identical output.
    const lead = exercises[0];
    const leadTier =
      lead != null
        ? (getExerciseMetadata(lead.engineName ?? lead.name) as { tier?: number } | null)?.tier
        : undefined;
    const warmupSets =
      isEnabled('dp_warmup_ramp_v1') &&
      lead != null &&
      leadTier === 1 &&
      !lead.isBodyweight && !isAssisted(lead.engineName ?? lead.name) &&
      getMetricType(lead.engineName ?? lead.name) === 'reps'
        ? readScoped(() => warmupRampFor(Number(lead.targetKg), { exerciseName: lead.engineName ?? lead.name }))
        : [];
    // dp_first_back_set_v1 — on the sets he really gets today; the ramp already is a lighter start.
    exercises = readScoped(() => exercises.map((e, i) => (e.firstBack
      ? openLighter(e, (kg) => getPrevWeightGym(kg, e.engineName ?? e.name), i === 0 && warmupSets.length > 0)
      : e)));
    // Audit HIGH "0 kg" — tonajul planificat REAL din exercitiile prescrise
    // (sets × targetReps × targetKg), NU hardcode-ul 0 din engine
    // (scheduleAdapter.js volumeKg:0 → WorkoutPreview arata "0 kg" via `0 ?? fb`).
    // Sumam aici (React-side) unde targetKg/targetReps deja reale per exercitiu
    // (DP / cold-start). null cand nu avem exercitii → fallback WorkoutPreview.
    const volumeKg = computePlannedVolumeKg(exercises, coldStartProfile.bodyweightKg);
    // Durata estimata REAL din volumul de seturi + odihna (vs hardcode 50 engine):
    // per set ~ timp sub tensiune/tranzitie + restSec. null cand fara exercitii.
    const baseDuration = computeEstimatedDurationMin(exercises, warmup?.durationMin ?? 0);
    // dp_pace_duration_v1 — shown in the user's own pace (pace computed above the trim).
    const shownPace = isEnabled('dp_pace_duration_v1') ? pace : 1;
    const estimatedDuration = baseDuration !== null && shownPace !== 1 ? Math.round(baseDuration * shownPace) : baseDuration;
    // A2.1 — consolidated HONEST decision trace, behind dp_decision_trace_v1 (default
    // ON). Pure derivation over values THIS compose already computed — phase (the
    // active CUT/BULK direction), readiness (the energy-check score), the engine's
    // coachAdaptations log (recovery cuts + emphasis shifts), the active-deload flag,
    // the focus preset, the resolved time cap, the per-exercise DP recReason status
    // tally, and the final plan shape. Each factor is emitted ONLY when its real
    // signal fired (an unfired factor is OMITTED, never fabricated). INERT
    // observability — no UI consumer yet (A2.2) — and invisible to the prescription
    // hash, so it NEVER changes exercises/sets/loads. Flag OFF → field omitted →
    // byte-identical output. resolveActivePhase() is read only when the flag is ON.
    const traceOn = isEnabled('dp_decision_trace_v1');
    const planCoachAdaptations = Array.isArray(
      (plan as { coachAdaptations?: CoachAdaptation[] }).coachAdaptations,
    )
      ? (plan as { coachAdaptations?: CoachAdaptation[] }).coachAdaptations!
      : [];
    const decisionTrace = traceOn
      ? buildDecisionTrace({
          readinessScore,
          phase: resolveActivePhase(),
          energyMagnitude,
          coachAdaptations: planCoachAdaptations,
          deloadActive: hasActiveDeload,
          timeCapMin,
          focusPreset: useOnboardingStore.getState().data.focusPreset ?? null,
          exercises,
          sessionType: typeof plan.sessionType === 'string' ? plan.sessionType : null,
          estimatedDuration: estimatedDuration ?? plan.estimatedDurationMin ?? 50,
        })
      : null;
    // DISPLAY rest — apply the heavy-compound rest TIMER as the VERY LAST transform,
    // AFTER the trim + duration estimate + volume have run on legacy (planning) rest.
    // This keeps every composition decision (set counts, invariants, fp) byte-identical
    // while the user sees a real ~2.5min rest on squats/deadlifts. plan.restTimeRange is
    // the same range the planner used per exercise. Flag OFF → displayRestSec ===
    // resolveRestSec → outExercises is reference-identical → byte-identical output.
    const displayRestRange = (plan.restTimeRange as readonly [number, number] | null) ?? null;
    const outExercises = exercises.map((e) => {
      const r = displayRestSec(e.engineName ?? e.name, displayRestRange);
      return r === e.restSec ? e : { ...e, restSec: r };
    });
    // dp_lift_proposal_v1 — the one accessory swap worth asking about (WorkoutPreview shows it).
    const liftProposal = isEnabled('dp_lift_proposal_v1') && isEnabled('dp_known_lifts_v1') && isEnabled('dp_lift_scores_v1') && !hasActiveDeload
      ? proposalFor(outExercises.map((e) => e.engineName ?? e.name), userState, now.getTime(), refusedNow, equipmentOk)
      : null;
    // dp_pain_safer_lift_v1 — muscles with no lift left that does not hurt: said for the pain, not for the minutes.
    const painLeftOut = ((plan as { painLeftOut?: string[] }).painLeftOut ?? [])
      .filter((g) => !outExercises.some((e) => getExerciseMetadata(e.engineName ?? e.name)?.muscle_target_primary === g));
    leftForNext = leftForNext.filter((g) => !painLeftOut.includes(g));
    return {
      ...(liftProposal ? { liftProposal } : {}),
      ...(leftForNext.length > 0 ? { leftForNext, pickedMin: timeCapMin } : {}),
      ...(painLeftOut.length > 0 ? { painLeftOut } : {}),
      ...((plan as { emptiedByExclusions?: boolean }).emptiedByExclusions ? { emptiedByExclusions: true } : {}),
      workoutTitle: plan.workoutTitle ?? ENGINE_WORKOUT_TITLE_FALLBACK,
      // Thread the engine's day-of-week session type so the render boundaries
      // can show a real per-day title (PUSH/PULL/...) instead of a hardcoded
      // "Push" fallback. Spread-conditional (exactOptionalPropertyTypes) — omit
      // cand engine nu emite sessionType.
      ...(typeof plan.sessionType === 'string' ? { sessionType: plan.sessionType } : {}),
      exerciseCount: exercises.length,
      // Real-or-fallback: cand computul da null (fara exercitii), cade pe valoarea
      // engine (?? 50 / ?? 0 in WorkoutPreview). NU mai forteaza 0/50 hardcodat.
      estimatedDuration: estimatedDuration ?? plan.estimatedDurationMin ?? 50,
      intensityMod: hasActiveDeload ? 'minus' : 'normal',
      // The active deload's own prescribed intensity decrement (percent points).
      // Consumed by the Workout screen's resolveIntensityFactors so the 'minus'
      // scale applies the ENGINE's magnitude (e.g. −12.5%) instead of the flat
      // legacy ×0.8. null when no active deload → factors keep their legacy path.
      deloadPctDecrement: hasActiveDeload ? (mod?.intensity_pct_decrement ?? null) : null,
      // Which deload (founder 2026-11-14: announce it at the start of the week so he
      // does not force the weights): the planned 4th week of the block, or a reactive
      // one from accumulated fatigue. Omitted when no active deload.
      ...(hasActiveDeload
        ? { deloadKind: plan.deloadState === 'SCHEDULED_LINEAR' || plan.deloadState === 'RESOLVING' ? 'scheduled' as const : 'reactive' as const }
        : {}),
      exercises: outExercises,
      volumeKg: volumeKg ?? plan.volumeKg ?? 0,
      // Warm-up blueprint. The session-level {line, durationMin} unchanged; the
      // per-set ramp is folded in ADDITIVELY only when it fired (flag ON + a
      // qualifying tier-1 opener above the load threshold). Empty ramp → warmup is
      // the untouched original object (byte-identical). A null warmup with a ramp
      // (no engine line but a qualifying opener) still surfaces the ramp.
      warmup:
        warmupSets.length > 0 ? { ...(warmup ?? { line: '', durationMin: 0 }), warmupSets } : warmup,
      // F2 #3 — session-level tempo/form cue (uniform; display only). Null → the
      // render boundary omits the cue row (graceful, byte-identical to pre-feature).
      tempoCue,
      // F2 #4 — Energy Adjustment reconcile input (direction + magnitude). Null →
      // Workout.tsx keeps the legacy flat ±% constant (byte-identical).
      energyAdjustment,
      // Coach Voice — pass the engine's structured adaptations log through to the
      // CoachTodayCard composer (coachInsight). Tokens only; never copy. Defaults
      // to [] when a (pre-this-feature) plan shape omits it.
      coachAdaptations: Array.isArray((plan as { coachAdaptations?: CoachAdaptation[] }).coachAdaptations)
        ? (plan as { coachAdaptations?: CoachAdaptation[] }).coachAdaptations!
        : [],
      // Intra-week deficit recovery — pass the engine's make-up map through to the
      // CoachTodayCard supportive note. Data only; the card composes the copy.
      // Defaults to empty maps when a (pre-this-feature) plan shape omits it.
      weekMakeup: (plan as { weekMakeup?: { added: Record<string, number>; behind: Record<string, number> } }).weekMakeup
        ?? { added: {}, behind: {} },
      // The week's sets per muscle and day, already summed for the ceiling above (Progres).
      ...(weekSets ? { weekSets } : {}),
      // A2.1 — additive honest decision trace (spread-conditional: omitted entirely
      // when the flag is OFF, exactOptionalPropertyTypes-safe). Never read by any
      // current consumer (A2.2 owns the UX surface) → does not change the plan.
      ...(decisionTrace !== null ? { decisionTrace } : {}),
    };
  } catch (e) {
    if (e instanceof ComposeSuperseded) throw e;
    logger.warn('[scheduleAdapterAggregate] composePlannedWorkoutToday failed:', e);
    return null;
  }
}
