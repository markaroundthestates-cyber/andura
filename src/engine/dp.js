// ══ DP ENGINE — Double Progression ══════════════════════════
// MORATORIUM: no new logic here — extract to dp/<submodule>; size-guarded by
// src/engine/__tests__/dp.size-guard.test.js (ratchet ceiling blocks growth).
import { DB } from '../db.js';
import { COMPOUND_EX, EX_SETS, EX_REPS as _EX_REPS } from '../constants.js';
import { roundToEquipmentWeight, getPrevWeight, getNextWeight, getPrevWeightGym, getNextWeightGym, getEquipmentType } from '../config/weights.js';
import { SIMILAR_EXERCISES, getSimilarityMultiplier, getTransferSources, firstLoadMargin } from './exerciseMapping.js';
import { getExerciseMetadata } from './exerciseLibrary.js';
import { loggedRowMatcher, canonicalLoggedName, matchedLogs, loggedExerciseNames, allLoggedRows, readOnlyLogs, lastSessionTops, repsRising, plateauExtraSets, offerPlateauSet } from './dp/logIdentity.js';
import { applyRelativePreFatigue, fatiguedReps } from './dp/preFatigue.js'; import { adjustPress } from './dp/pressAfterPress.js';
import { reconcileFloorUp, reconcileLadderStep, noteKgStale, noteRepsStale } from './dp/ladderReconcile.js';
import { subfloorDemoW } from './dp/demoFloorSubfloor.js'; import { floorAfterHard } from './dp/hardFloor.js';
import { now as clockNow } from './clock.js';
import { suggestStartWeight } from './coldStartGuidelines.js';
import { isEnabled } from '../util/featureFlags.js';
import { updatePosterior, savePosterior, loadPosterior, trendDirection } from './dp/strengthKalman.js';
import { phaseAwareRepRange, failedUnder, sorePressReps } from './dp/repRange.js';
import { resolveMaxKg, resolveStep, clampCalibratedToDemonstrated } from './dp/loadModel.js';
import {
  loadPreference as loadNof1Preference,
  nof1SetBias,
  loadExperiment as loadNof1Experiment,
  saveExperiment as saveNof1Experiment,
  savePreference as saveNof1Preference,
  isEligibleForExperiment as isNof1Eligible,
  advanceExperiment as advanceNof1Experiment,
  NOF1_ARMS,
} from './dp/nof1.js';
import { ceilingE1RM, gainDecay, deficitClimbFactor, tendonLoadRateCap, classifyPattern, transferCompatibleLifts, samePatternTrainedSince } from './dp/ceiling.js';
import { populationPriorE1RM, lightLiftTransfer } from './dp/populationPrior.js'; import { ownStart } from './dp/ownScale.js'; import { curlShare, curlRound } from './dp/curlTransfer.js'; import { firstLoadByRisk } from './dp/failRisk.js'; import { machineTransferShare } from './dp/machineStart.js'; import { firstSetTarget } from './dp/firstSet.js';
import { sanityCheckSet, logOutlier, ownLoadsForGuard } from './dp/anomalyGuard.js';
import { quarantineSet, isQuarantined } from './dp/logQuarantine.js';
import { isEgoJump, egoCappedKg } from './dp/egoCap.js';
import { manualOverrideTarget, overrideReadsLoad } from './dp/inSessionOverride.js';
import { lookbackBaseE1RM, recentSessionRows, loneLastAnchor, sessionTopSet } from './dp/baseLookback.js';
import { failedSetTarget, holdFailedPin, holdWorkedLoad } from './dp/failedLoad.js'; import { holdAfterZero, zeroTries } from './dp/zeroTry.js';
import { followRecentReps, yieldedCap, lastSessionTop, cutFloorW } from './dp/followRecent.js';
import { classifyAndIntervene } from './dp/plateauIntervention.js';
import { temperamentBias, temperamentBiasFromLogs, saveTemperaments, GLOBAL_KEY as TEMPERAMENT_GLOBAL_KEY } from './dp/temperament.js';
import { behaviorRirOffset, oneCorrection } from './dp/behaviorDistill.js';
import { shouldProbe, probeSet, probeFits } from './dp/activeProbing.js'; import { leastReps, loadFollowsReps } from './dp/strengthBand.js';
import { chooseCandidate } from './dp/mpc.js';
import { deriveLoadTransition } from './dp/loadTransition.js'; import { isAssisted, assistedRec, assistedNextSet } from './dp/assistedLift.js'; import { plateDueRow, firstPlateRec, onRealPlates } from './dp/addedPlate.js';
import { isPinnedPainful } from './dp/painMemory.js';
import { withoutDeload } from './dp/deloadRows.js'; import { onlyProtect } from './dp/shortRest.js'; import { withoutFinishers } from './dp/finishers.js';
import { easyHit, easyHitRun, easyRunGrowth, limitClimb, liftedBefore } from './dp/easyRun.js';
import { stagnationWeeks } from './dp/stagnationMemo.js';
import { findReturnGap } from './dp/returnGap.js'; import { liftBackShare, liftBackKg, oldLoadAgain, movementKept, firstBack, capFirstBack, underShare, shownKg } from './dp/liftBack.js'; import { repsPastTop } from './dp/stackTop.js'; import { strengthClimb } from './dp/strengthClimb.js'; import { sharesScale, isCompound } from './dp/movementLoad.js';
import { inCutPhase, explicitCut } from './dp/phaseCut.js';
import { getMetricType } from './metricType.js';
import { engineBodyweightKg } from './bodyweight.js';
import { t } from '../i18n/index.js';

export const DP = {
  // Rep ranges per exercise — keyed on the CANONICAL engineNames the session
  // builder actually emits for ACTIVE CORE_AUTO exercises (exercises.json status
  // CORE_AUTO). The founder's tuning (12-15 lateral/rear-delt/face-pull, 10-12
  // curls/triceps, 10-15 legs) is re-pointed onto the real emitted names — the
  // earlier legacy keys (Lateral Raises / Pushdown / Calf Raises / …) were DEAD
  // (status=undefined → never offered active), so the intent never reached the
  // engine. See _ENGINE_AUDIT F-1.
  REP_RANGES: {
    'DB Shoulder Press':[6,10],'Incline DB Press':[6,10],'Flat DB Press':[8,12],
    'Lat Pulldown':[8,12],'Cable Row':[8,12],'Chest-Supported Row':[10,12],
    'Romanian Deadlift':[8,12],'Leg Press':[8,12],
    // Umeri izolatie — lateral / rear delt (founder spec 2026-06-10: [12,20])
    'DB Lateral Raise':[12,20],'Cable Lateral Raise':[12,20],'Egyptian Lateral Raise':[12,20],
    'Machine Lateral Raise':[12,20],'Leaning Lateral Raise':[12,20],
    'DB Rear Delt Fly':[12,20],'Cable Rear Delt Fly':[12,20],'Reverse Pec Deck':[12,20],
    'Face Pull':[12,15],
    // Biceps izolatie (founder spec 2026-06-10 [10,15])
    'Incline DB Curl':[10,15],'Bayesian Curl':[10,15],'Cable Curl':[10,15],
    'EZ-bar Preacher Curl':[10,15],
    // Triceps izolatie (founder spec 2026-06-10 [10,15])
    'Cable Overhead Triceps Extension Rope':[10,15],
    'Cable Single-Arm Overhead Triceps Extension':[10,15],
    'DB Overhead Triceps Extension Two-Hand':[10,15],
    'Cable Triceps Pushdown Straight Bar':[10,15],'Cable Triceps Pushdown Rope':[10,15],
    'Cable Triceps Pushdown V-bar':[10,15],'Cable Triceps Pushdown Single-Arm':[10,15],
    'Triceps Press Machine':[10,15],
    // Piept izolatie
    'Pec Deck / Cable Fly':[12,15],
    // Picioare izo/gambe (founder 2026-06-10: [15,20] inapoi — #20 semantic = doar compounde grele)
    'Leg Curl':[15,20],'Leg Extension':[15,20],
    'Standing Calf Raise Machine':[12,20],'Seated Calf Raise Machine':[12,20],
    'Smith Standing Calf Raise':[12,20],'Leg Press Calf Raise':[12,20],
    'Standing DB Calf Raise':[12,20],'Single-Leg Calf Raise Bodyweight':[12,20]
  },

  // Weight steps per equipment type
  // Helcometre (weight stack cu placi de 4kg): Lat Pulldown, Cable Row, Face Pulls, etc.
  // Cabluri izolatie (stack mai fin, 2.5kg): Lateral Raises cable, Bayesian, Cable Curl, Pushdown, Overhead, Pec Deck
  // Gantere (DB): 2kg step (set de gantere standard: 10-12-14-16-18-20...)
  // Legs (Leg Press, Leg Curl, Leg Extension): 5kg step
  WEIGHT_STEPS: {
    // Helcometre — stack din 4 in 4 kg
    'Lat Pulldown': 4, 'Cable Row': 4, 'Chest-Supported Row': 4,
    'Face Pulls': 2.5,
    // Cabluri izolatie — stack mai fin
    'Lateral Raises (cable)': 2.5, 'Rear Delt Cable': 2.5,
    'Bayesian Curl': 2, 'Cable Curl': 2.5,
    'Overhead Triceps': 2.5, 'Pushdown': 2.5,
    'Pec Deck / Cable Fly': 2.5, 'Cable Fly': 2.5,
    // Gantere — seturi standard din 2 in 2
    'Lateral Raises': 2,
    'Rear Delt Fly': 2,
    'Incline DB Curl': 2, 'Hammer Curl': 2,
    'Preacher Curl': 2,
    'DB Shoulder Press': 2, 'Incline DB Press': 2, 'Flat DB Press': 2,
    // Picioare — placi mari
    'Leg Press': 5, 'Leg Curl': 5, 'Leg Extension': 5, 'Romanian Deadlift': 2.5,
    'Calf Raises': 5,
  },

  // Rotunjeste greutatea la cea mai apropiata valoare din lista reala a echipamentului
  // Gym-log arc 2026-06-11: ladder-aware when dp_equipment_ladder_v1 is ON — the
  // per-user learned/template ladder snaps to the rungs that physically EXIST on
  // the user's machine (Daniel's Lat Pulldown "60" → 59 on his 10lb stack), with
  // the generic table as the guaranteed fallback. OFF → byte-identical.
  /**
   * @param {number} kg
   * @param {string} ex
   */
  roundToStep(kg, ex) {
    return roundToEquipmentWeight(kg, ex, { ladderAware: isEnabled('dp_equipment_ladder_v1') });
  },

  // Microload increments (o treapta pe echipamentul respectiv)
  MICRO: {
    compound: 2.5, isolation: 1.0, legs: 2.5
  },

  // Max sensible weights per exercise — calibrat pe nivelul real al utilizatorului.
  // Keyed on the CORE_AUTO engineNames the builder emits (legacy keys like
  // 'Lateral Raises'/'Pushdown'/'Calf Raises' were DEAD — never offered active —
  // so their caps never applied). Daniel refs: Lat Pulldown 64, Cable Row 72,
  // Incline DB 30, lateral raise ~10, Bayesian 18.
  // Heavy generic COMPOUNDS get explicit defensive caps too (audit F-1): without
  // a MAX_KG they were bounded only by accident of the equipment-list ceiling, so
  // an absurd load could be prescribed if equipment data changed. Caps sit well
  // above any realistic strong-lifter load — they clip ONLY absurd values.
  MAX_KG: {
    // Izolatie umeri — cap real ~16-18kg/gantera pentru lateral raises
    'DB Lateral Raise': 18,
    'Cable Lateral Raise': 25, 'Egyptian Lateral Raise': 25, // cablu = greutate mai mare posibil
    'Machine Lateral Raise': 30, 'Leaning Lateral Raise': 18,
    'DB Rear Delt Fly': 16, 'Cable Rear Delt Fly': 25, 'Reverse Pec Deck': 45,
    'Face Pull': 55, // cablu, poate creste mai mult
    // Izolatie biceps
    'Incline DB Curl': 18, // per gantera
    'Bayesian Curl': 25,
    'Cable Curl': 35,
    'EZ-bar Preacher Curl': 50,
    // Triceps
    'Cable Overhead Triceps Extension Rope': 55,
    'Cable Single-Arm Overhead Triceps Extension': 35,
    'DB Overhead Triceps Extension Two-Hand': 45,
    'Cable Triceps Pushdown Straight Bar': 70, 'Cable Triceps Pushdown Rope': 70,
    'Cable Triceps Pushdown V-bar': 70, 'Cable Triceps Pushdown Single-Arm': 40,
    'Triceps Press Machine': 120,
    // Piept izolatie
    'Pec Deck / Cable Fly': 60,
    // Picioare / gambe — Leg Press are mult loc
    'Leg Press': 400, 'Leg Curl': 160, 'Leg Extension': 160,
    'Standing Calf Raise Machine': 250, 'Seated Calf Raise Machine': 200,
    'Smith Standing Calf Raise': 250, 'Leg Press Calf Raise': 400,
    'Standing DB Calf Raise': 50,
    // ── Heavy generic COMPOUNDS — explicit defensive caps (audit F-1) ──────────
    // Barbell presses / rows / squats / deadlifts: ceilings above world-class
    // training loads; protect against absurd prescription if equipment changes.
    'Flat Barbell Bench': 220, 'Incline Barbell Bench': 200,
    'Close-Grip Bench Press': 180, 'Smith Close-Grip Bench': 180,
    'Smith Machine Bench': 220, 'Smith Incline Bench': 200,
    'Barbell Row': 200, 'Pendlay Row': 200, 'Landmine T-Bar Row': 200,
    'Hammer Strength Row': 250, 'T-Bar Row Machine': 250,
    'Barbell Back Squat (High Bar)': 320, 'Front Squat': 250,
    'Hack Squat Machine': 400, 'Pendulum Squat': 400, 'Belt Squat': 400,
    'Smith Machine Squat': 320,
    'Trap Bar Deadlift': 360, 'Hip Thrust': 360,
    'Plate-Loaded Hip Thrust Machine': 360, 'Smith Hip Thrust': 360,
    'OHP': 150, 'Smith OHP': 150, 'Landmine Shoulder Press': 120,
    // Bodyweight compounds — cap is on ADDED external load (vest/belt).
    'Weighted Pull-up': 80, 'Pull-up': 80, 'Chin-up': 80, 'Dip': 100,
  },

  // How many kg before we stop adding weight and switch to reps/volume
  WEIGHT_CAP_STRATEGY: {
    // isolation: after cap → add reps first, then volume, NOT weight.
    // Keyed on real emitted CORE_AUTO names (legacy keys were dead — audit F-1).
    'DB Lateral Raise': 'reps', 'Cable Lateral Raise': 'reps', 'Egyptian Lateral Raise': 'reps',
    'Machine Lateral Raise': 'reps', 'Leaning Lateral Raise': 'reps',
    'DB Rear Delt Fly': 'reps', 'Cable Rear Delt Fly': 'reps',
    'Reverse Pec Deck': 'reps', 'Face Pull': 'reps',
    'Incline DB Curl': 'reps', 'Bayesian Curl': 'reps',
    'Cable Curl': 'reps', 'EZ-bar Preacher Curl': 'reps',
    'Cable Overhead Triceps Extension Rope': 'reps',
    'Cable Single-Arm Overhead Triceps Extension': 'reps',
    'DB Overhead Triceps Extension Two-Hand': 'reps',
    'Cable Triceps Pushdown Straight Bar': 'reps', 'Cable Triceps Pushdown Rope': 'reps',
    'Cable Triceps Pushdown V-bar': 'reps', 'Cable Triceps Pushdown Single-Arm': 'reps',
  },

  // In CUT: isolation exercises with rMax in 11-15 range cap at 10 reps.
  // Covers 10-12 and 12-15 ranges (Lateral Raises, Rear Delt Fly, etc.).
  // High-rep leg exercises (15-20) are intentionally excluded.
  /**
   * @param {string} ex
   * @param {boolean} isInCut
   */
  getPhaseAwareRepRange(ex, isInCut) {
    // Both arms (dp_rep_class_v1 metadata-derived + legacy curated/CUT-cap) live
    // in dp/repRange.js per the moratorium — this stays a thin shim.
    const curated = sorePressReps(ex, clockNow()) ?? /** @type {Record<string, number[]>} */ (this.REP_RANGES)[ex];
    return phaseAwareRepRange({ curated, meta: getExerciseMetadata(ex), isInCut,
      flagOn: isEnabled('dp_rep_class_v1'), isLegacyCompound: COMPOUND_EX.includes(ex) });
  },

  /** @param {string} ex */
  getIncrement(ex) {
    // 1 treapta pe echipament. Curated wins; dp_load_model_v1 deriva gap-urile.
    const steps = /** @type {Record<string, number>} */ (this.WEIGHT_STEPS);
    return resolveStep({ curated: steps[ex], meta: getExerciseMetadata(ex), flagOn: isEnabled('dp_load_model_v1') });
  },

  // ── INTRA-SESSION SYNERGIST PRE-FATIGUE discount ────────────────────────────
  // The gap (founder, an experienced lifter): a small muscle worked LATER in the
  // session as an isolation is already PRE-FATIGUED if an earlier compound used it
  // as a SYNERGIST (rows/pulldowns hammer the biceps; presses hammer the triceps;
  // rows hammer the rear delts). The engine prescribes the isolation as if the
  // muscle were fresh → the starting estimate is too high. This model applies a
  // MODEST, conservative haircut to the isolation's load when its target muscle
  // accumulated genuine synergist volume earlier THIS session.
  //
  // DISTINCT from the two existing fatigue mechanisms (no double-count):
  //   - _recordSessionBias: a per-BUCKET (compound|iso × large|small × force) load-
  //     DEVIATION EMA. A back compound and a biceps curl fall in different buckets
  //     and NEVER cross-contaminate, so it cannot see synergist pre-fatigue at all.
  //     It reacts to how far the user's logged kg drifted from the rec; this reacts
  //     to the PLAN's prior synergist set-volume. Orthogonal axes.
  //   - muscleRecovery / muscleMap: ACROSS sessions (hours-based recovery). This is
  //     WITHIN the current session, from exercises done minutes ago.
  //
  // The synergist signal is the library's `muscle_target_secondary` (e.g. Cable Row
  // lists "biceps"). We only discount SMALL muscles that commonly act as synergists
  // to big compounds and get over-prescribed when isolated — biceps / triceps /
  // shoulders (rear+side delts) / forearms / calves. We never discount the big
  // compounds themselves (the gap is small-muscle isolations starting too high).

  // Big-11 RO muscle_target_primary values we treat as small/synergist isolations
  // eligible for the discount. Large prime movers (piept/spate/picioare*/fese) and
  // core are excluded — they are not the over-prescribed-after-a-compound case.
  /** @type {ReadonlySet<string>} */
  SYNERGIST_SMALL_MUSCLES: new Set(['biceps', 'triceps', 'umeri', 'antebrate', 'gambe']),

  // Per accumulated synergist-set, how much load to shave (fraction). A high-force
  // compound contributes more per set than a low-force one (force factor below).
  // Tuned conservative: a typical back day (Cable Row 3 sets + Lat Pulldown 4 sets,
  // both high-force) accumulates ~7 weighted sets → ~7% haircut on the biceps curl.
  SYNERGIST_DISCOUNT_PER_SET: 0.012,

  // Hard cap on the total haircut — never crater the weight. A realistic single
  // equipment step or two, not a collapse: 12% off is the most pre-fatigue ever
  // removes, no matter how much synergist volume piled up earlier.
  SYNERGIST_DISCOUNT_CAP: 0.12,

  // Force-demand weighting: a high-force compound (heavy row/press) loads its
  // synergists far harder per set than a low-force movement. Multiplies the set
  // count that feeds the discount.
  /** @type {Readonly<Record<string, number>>} */
  SYNERGIST_FORCE_FACTOR: { high: 1, medium: 0.6, low: 0.3 },

  // Accumulate per-muscle synergist set-volume from the exercises done EARLIER in
  // the same session. `priorExercises` is the ordered list of exercises BEFORE the
  // one being prescribed: each { name, sets }. For every prior exercise we read its
  // muscle_target_secondary (the synergist muscles it fatigued) and add its set
  // count × the force factor to each of those muscles. Primary muscles are NOT
  // accumulated here — the DP history already carries direct-work fatigue; the gap
  // is specifically the SECONDARY/synergist case. Pure; reads only the library.
  /**
   * @param {ReadonlyArray<{name?:string, sets?:number}>} priorExercises
   * @returns {Record<string, number>} muscle (Big-11 RO) → weighted synergist sets
   */
  accumulateSynergistLoad(priorExercises) {
    /** @type {Record<string, number>} */
    const load = {};
    if (!Array.isArray(priorExercises)) return load;
    for (const pe of priorExercises) {
      if (!pe || typeof pe.name !== 'string') continue;
      const meta = getExerciseMetadata(pe.name);
      const sec = (meta && Array.isArray(meta.muscle_target_secondary))
        ? meta.muscle_target_secondary : [];
      if (!sec.length) continue;
      const sets = Number(pe.sets);
      if (!Number.isFinite(sets) || sets <= 0) continue;
      const forceFactors = /** @type {Record<string, number>} */ (this.SYNERGIST_FORCE_FACTOR);
      const force = (meta && meta.force_demand) || 'medium';
      const factor = forceFactors[force] ?? 0.6;
      const weighted = sets * factor;
      for (const m of sec) {
        if (typeof m !== 'string') continue;
        load[m] = (load[m] || 0) + weighted;
      }
    }
    return load;
  },

  // The fraction to shave off a SMALL-muscle isolation's load given the synergist
  // volume its target muscle accumulated earlier this session. 0 when: the exercise
  // is a compound, its primary muscle is not a small/synergist muscle, or there was
  // no prior synergist load on that muscle (e.g. the isolation came FIRST). Capped.
  /**
   * @param {string} ex exercise being prescribed (English canonical name)
   * @param {Record<string, number>} synergistLoad output of accumulateSynergistLoad
   * @returns {number} discount fraction in [0, SYNERGIST_DISCOUNT_CAP]
   */
  synergistDiscountFraction(ex, synergistLoad) {
    if (!synergistLoad || typeof synergistLoad !== 'object') return 0;
    // Big compounds are not the over-prescribed case — never discount them.
    if (COMPOUND_EX.includes(ex)) return 0;
    const meta = getExerciseMetadata(ex);
    const primary = (meta && meta.muscle_target_primary) || 'unknown';
    const small = /** @type {Set<string>} */ (this.SYNERGIST_SMALL_MUSCLES);
    if (!small.has(primary)) return 0;
    const accumulated = Number(synergistLoad[primary]) || 0;
    if (accumulated <= 0) return 0;
    const raw = accumulated * this.SYNERGIST_DISCOUNT_PER_SET;
    return Math.min(this.SYNERGIST_DISCOUNT_CAP, raw);
  },

  // ── Per-session BUCKETED bias (Bug 4) ───────────────────────────────────────
  // Daniel: at set 1 we only estimate; once one exercise is logged we already
  // have actual kg + reps + rating, so the STARTING recommendation of the NEXT
  // exercise this session should be calibrated. But what we learn on a
  // compound/large-muscle lift must NOT leak onto a biceps curl — so the bias is
  // keyed by a coarse bucket: (compound|isolation) x (large|small) x force_demand.
  // The bias is a small multiplier (kg) bounded to a conservative band; it lives
  // only for the current session (DB key cleared by the app at session start —
  // we never persist a stale bias across sessions here).

  // Large = piept/spate/picioare/umeri (+ fese); small = biceps/triceps/abdomen
  // (+ antebrate/gambe). Compound vs isolation = COMPOUND_EX membership.
  /** @param {string} ex @returns {string} bucket key */
  _exerciseBucket(ex) {
    const kind = COMPOUND_EX.includes(ex) ? 'compound' : 'isolation';
    const meta = getExerciseMetadata(ex);
    const m = (meta && meta.muscle_target_primary) || 'unknown';
    const LARGE = ['piept', 'spate', 'picioare', 'umeri', 'fese'];
    // muscle_target_primary uses prefixes like 'picioare-quads' → match by prefix.
    const isLarge = LARGE.some((g) => m === g || m.indexOf(g) === 0);
    const size = isLarge ? 'large' : 'small';
    const force = (meta && meta.force_demand) || 'medium';
    return `${kind}:${size}:${force}`;
  },

  // Per-session bias is meant to live ONLY for the current session. The app
  // owns session lifecycle, so rather than depend on an external "session start"
  // clear, the bias self-expires by wall clock: a stored bias older than
  // SESSION_BIAS_TTL_MS (4h — comfortably longer than any single session, short
  // enough that the NEXT day's session starts clean) is treated as absent. This
  // keeps the whole feature self-contained in the engine with no stale carry-over.
  SESSION_BIAS_TTL_MS: 4 * 3600 * 1000,

  /** @param {number} [nowMs] @returns {Record<string, {kgFactor:number, n:number}>} */
  _getSessionBias(nowMs) {
    const raw = /** @type {any} */ (DB.get('session-bias'));
    if (!raw || typeof raw !== 'object') return {};
    const ms = nowMs == null ? clockNow() : nowMs;
    // Fail closed: a missing/non-finite ts (legacy or partial write) is treated
    // as expired, NOT live-forever (audit MD-02 — the TTL is the safety net for
    // exactly the case where the app's session-start clear failed).
    if (!Number.isFinite(raw.ts) || (ms - raw.ts) > this.SESSION_BIAS_TTL_MS) return {};
    const { ts: _ts, ...buckets } = raw;
    return buckets;
  },

  // Apply the current bucket's learned kg multiplier to a STARTING estimate.
  // Conservative: clamped to [0.8, 1.25] so a single odd set never produces a
  // wild start; returns the input unchanged when no bias is known for the bucket.
  /** @param {string} ex @param {number} kg @param {number} [nowMs] */
  _applySessionBias(ex, kg, nowMs) {
    if (!kg || !Number.isFinite(kg)) return kg;
    const bias = this._getSessionBias(nowMs);
    const entry = bias[this._exerciseBucket(ex)];
    if (!entry || !Number.isFinite(entry.kgFactor)) return kg;
    const f = Math.max(0.8, Math.min(1.25, entry.kgFactor));
    return kg * f;
  },

  // Learn from one logged set: how far the user's ACTUAL load deviated from what
  // we recommended (loggedKg / recKg) blends into the bucket's running factor.
  // Small step (EMA-style, weight 0.4) so the bias converges fast in the first
  // session without oscillating. Only records when we have both a recommendation
  // and a real logged load. The rating nudges the factor a touch (greu → ease the
  // bucket down, usor → up) so subsequent exercises start kinder/bolder honestly.
  /**
   * @param {string} ex
   * @param {{recKg?:number, loggedKg?:number, lastRPE?:number, nowMs?:number}} obs
   */
  _recordSessionBias(ex, obs) {
    const recKg = Number(obs.recKg);
    const loggedKg = Number(obs.loggedKg);
    if (!Number.isFinite(recKg) || recKg <= 0) return;
    if (!Number.isFinite(loggedKg) || loggedKg <= 0) return;
    // Per-observation deviation, clamped so an extreme single set can't dominate.
    let dev = loggedKg / recKg;
    dev = Math.max(0.7, Math.min(1.4, dev));
    // Rating nudge: a hard set shades the bucket down ~5%, an easy set shades it
    // up ~5% — small, honest, on top of the load deviation. Thresholds match the
    // real coarse rating→RPE scale (greu=8.5 / usor=6.5), so >= 8.5 / <= 6.5.
    const rpe = Number(obs.lastRPE);
    if (Number.isFinite(rpe)) {
      if (rpe >= 8.5) dev *= 0.95;
      else if (rpe <= 6.5) dev *= 1.05;
    }
    const nowMs = Number.isFinite(Number(obs.nowMs)) ? Number(obs.nowMs) : clockNow();
    const bias = this._getSessionBias(nowMs);
    const key = this._exerciseBucket(ex);
    const prev = bias[key];
    const prevFactor = (prev && Number.isFinite(prev.kgFactor)) ? prev.kgFactor : 1;
    const n = (prev && Number.isFinite(prev.n)) ? prev.n : 0;
    // EMA toward the new observation (alpha 0.4) → fast but smooth convergence.
    const next = prevFactor + 0.4 * (dev - prevFactor);
    bias[key] = { kgFactor: Math.max(0.8, Math.min(1.25, next)), n: n + 1 };
    DB.set('session-bias', { ...bias, ts: nowMs });
  },

  // ── PERSISTENT PER-EXERCISE machine-calibration factor ──────────────────────
  // The gap (founder): a cable/machine's EFFECTIVE resistance depends on its
  // pulley ratio, which varies by gym — "32 kg on the stack" feels different on
  // every machine. We must NOT ask the user "how many pulleys?". Instead the
  // engine LEARNS, from logged performance on THIS user's real machine, a stable
  // per-exercise correction factor that absorbs whatever the mechanical reality
  // is, converging after a few sessions, no questions asked.
  //
  // DISTINCT from the per-BUCKET session-bias above (no overlap of purpose):
  //   - session-bias: FAST (alpha 0.4), per-BUCKET, VOLATILE (4h TTL). Its job is
  //     to calibrate the STARTING estimate of the NEXT exercise in the SAME
  //     session by transferring across exercises that share a coarse bucket. It
  //     deliberately self-expires so it never carries a stale within-session
  //     guess into the next day.
  //   - calibration factor (this): SLOW (alpha 0.3), PER-EXERCISE (engineName),
  //     PERSISTENT (synced per-UID, survives reload). Its job is to capture the
  //     STABLE per-machine/strength offset of one specific exercise across
  //     sessions. Different scope, different lifetime, different key — they read
  //     the same (recKg, loggedKg) observation but never collide.
  //
  // NO DOUBLE-COUNT with the transient fatigue models. We learn from the ratio
  // loggedKg / recKg where recKg is the ALREADY-ADJUSTED recommendation — it has
  // the synergist pre-fatigue discount, readiness gate, across-session recovery
  // AND this factor itself already folded in. So if a set was discounted 7% for
  // synergist pre-fatigue and the user lifts exactly the discounted rec, the
  // ratio is ~1.0 → the factor does not move → the transient discount is NEVER
  // baked into the persistent factor. The slow alpha washes residual noise.
  // The self-consistent fixed point is recKg == loggedKg (factor stops moving
  // when the recommendation already matches the user's real working load).

  CAL_ALPHA: 0.3,            // slow EMA → only the stable offset survives noise
  CAL_MIN: 0.6,             // clamp band: one weird session can't break it
  CAL_MAX: 1.5,
  CAL_DEV_MIN: 0.6,         // per-observation deviation clamp (outlier guard)
  CAL_DEV_MAX: 1.5,

  /** @returns {Record<string, {kgFactor:number, n:number}>} */
  _getCalFactors() {
    const raw = /** @type {any} */ (DB.get('dp-cal-factors'));
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  },

  // The learned multiplier for one exercise. No data → 1.0 (identity), so a brand
  // new user and the golden master are byte-unchanged. Clamped to the sane band.
  /** @param {string} ex @returns {number} */
  _calFactor(ex) {
    const f = this._getCalFactors()[ex];
    if (!f || !Number.isFinite(f.kgFactor)) return 1;
    return Math.max(this.CAL_MIN, Math.min(this.CAL_MAX, f.kgFactor));
  },

  // Apply the learned per-exercise factor to a recommended load. Identity when no
  // data (factor 1.0). Bodyweight / 0-load left untouched (the load axis is reps).
  /** @param {string} ex @param {number} kg @returns {number} */
  _applyCalibration(ex, kg) {
    if (!kg || !Number.isFinite(kg) || kg <= 0) return kg;
    return kg * this._calFactor(ex);
  },

  // Update the persistent per-exercise factor from one logged set. recKg is the
  // ALREADY-ADJUSTED recommendation (factor + synergist discount + recovery +
  // readiness all folded in) → learning the residual deviation cannot double-
  // count any transient. Slow EMA (CAL_ALPHA) so a single outlier barely moves
  // it; deviation and result both clamped. No-op without a valid (recKg, loggedKg).
  /**
   * @param {string} ex
   * @param {{recKg?:number, loggedKg?:number}} obs
   */
  _recordCalibration(ex, obs) {
    if (typeof ex !== 'string' || !ex) return;
    const recKg = Number(obs.recKg);
    const loggedKg = Number(obs.loggedKg);
    if (!Number.isFinite(recKg) || recKg <= 0) return;
    if (!Number.isFinite(loggedKg) || loggedKg <= 0) return;
    let dev = loggedKg / recKg;
    dev = Math.max(this.CAL_DEV_MIN, Math.min(this.CAL_DEV_MAX, dev));
    const factors = this._getCalFactors();
    const prev = factors[ex];
    const prevFactor = (prev && Number.isFinite(prev.kgFactor)) ? prev.kgFactor : 1;
    const n = (prev && Number.isFinite(prev.n)) ? prev.n : 0;
    const next = prevFactor + this.CAL_ALPHA * (dev - prevFactor);
    factors[ex] = {
      kgFactor: Math.max(this.CAL_MIN, Math.min(this.CAL_MAX, next)),
      n: n + 1,
    };
    DB.set('dp-cal-factors', factors);
  },

  /** Last N logs for exercise, newest first (dp_read_memo_v1: memoized in dp/logIdentity).
   * @param {string} ex
   * @param {number} [n] @param {boolean} [all]
   */
  getLogs(ex, n=10, all=false) { // all: deload sets too (dp/deloadRows.js)
    const pick = (/** @type {any[]} */ r) => (all ? r.slice(0, n) : withoutDeload(r, n));
    const memo = isEnabled('dp_read_memo_v1') ? matchedLogs(ex) : null; if (memo) return !memo.length && n === 1 ? plateDueRow(this, ex) : pick(memo).map((l) => ({ ...l })); // dp_added_plate_v1
    /** @type {Array<{ex?: string, w?: number, reps?: number | string, rpe?: number, ts?: number}>} */
    const logs = /** @type {any} */ (DB.get('logs')) || [];
    // ID-migration Phase 2: match rows by canonical identity (dp/logIdentity.js).
    const matches = loggedRowMatcher(ex);
    // Order-independent: sort by timestamp DESC (newest first) so logs[0] is
    // genuinely the latest and slice(0,3) is the latest 3 regardless of how the
    // DB stored them (writers prepend newest-first, but the firebase remote
    // union + legacy IDB-handover merges don't guarantee it). Entries missing
    // `ts` (legacy logs) fall back to 0 → sort to the end; stable sort keeps
    // their relative insertion order. Sort a copy — never mutate the DB array.
    return pick(logs
      .filter((l) => matches(l) && Number.isFinite(l.w) && l.w > 0) // F-4: reject negative/NaN weights
      .sort((a, b) => (b.ts || 0) - (a.ts || 0)));
  },

  // ── DEEP ADAPTATION: demonstrated working capacity (Daniel decision #6) ──────
  // The hardened sim (_SIM_REVALIDATE v2) proved the core defect: a user who
  // FOLLOWS the coach never converges (trusts_coach 0.6%, timid −0.701 collapse),
  // because the engine seeds an under-low cold-start and only climbs one small
  // rep-ladder step per session — ~30 sessions to reach the real working weight.
  // Only users who OVERRIDE the load UP converge (ego_lifter 11%), because the
  // next prescription anchors on the last LOGGED load (getState.lastW).
  //
  // The fix reads the user's OWN demonstrated capacity straight from the logs:
  // the HEAVIEST load they have actually COMPLETED at target reps (reps >= rMin)
  // without a distress (failed) set. That single number drives both halves of the
  // adaptation fix:
  //   (a) PR-FLOOR — the rec never drops below it (stops the timid down-ratchet:
  //       rating everything "greu" can no longer spiral the rec below proven kg).
  //   (b) FIND-YOUR-WEIGHT catch-up — when the current rec sits well below it (an
  //       under-seeded cold start, or the user keeps logging more), climb in BIG
  //       steps toward it instead of one rep at a time (~2-3 sessions, not ~30).
  // Both are CATCHING UP to established capacity, so they run in ALL phases. Only
  // pushing ABOVE the demonstrated load toward a NEW max is phase-gated (part c).
  //
  // Pure: reads only the exercise's own `logs`. A distress set (rpe>=8.5 AND reps
  // below rMin = a failed/overload set) is EXCLUDED — we floor on what they truly
  // OWN, never on a grind they could not complete. Returns 0 when no qualifying
  // log exists (cold start) → the floor/catch-up are inert and the path is
  // byte-unchanged for a brand-new user.
  // dp_recent_capacity_floor_v1: "demonstrated" = the last 3 sessions (dp/baseLookback.recentSessionRows).
  /** @param {string} ex */
  _demoLogs(ex) { const l = withoutDeload(readOnlyLogs(ex, 60) ?? this.getLogs(ex, 60, true), 12); return isEnabled('dp_recent_capacity_floor_v1') ? recentSessionRows(l) : l; },
  _climbNote(/** @type {string} */ ex, /** @type {number} */ kg) { return liftedBefore(this.getLogs(ex, 60, true), kg) ? `Revenim la ${kg} kg, greutate pe care ai mai ridicat-o.` : `Te descurci usor → urcam la ${kg} kg, catre nivelul tau real.`; },

  /**
   * @param {string} ex
   * @param {number} rMin minimum reps of the active (phase-aware) range
   * @returns {number} heaviest completed-at-target-reps load, or 0
   */
  _demonstratedWorkingW(ex, rMin) {
    const logs = this._demoLogs(ex); // newest-first
    let best = 0;
    const floorReps = rMin ?? 8;
    for (const l of logs) {
      const w = Number(l.w);
      if (!Number.isFinite(w) || w <= 0) continue;
      const reps = typeof l.reps === 'string' ? parseInt(l.reps, 10) : Number(l.reps);
      if (!Number.isFinite(reps) || reps < floorReps) continue; // must hit target reps
      const rpe = Number(l.rpe) || 7;
      // Exclude a genuine failed/overload set (hard AND short of the minimum) — but
      // a set that HIT the reps counts even if rated greu (greu-at-target = capacity).
      if (rpe >= 8.5 && reps < floorReps) continue;
      if (w > best) best = w;
    }
    return best;
  },

  // ══ BUILD #1 — e1RM as the internal progression currency (F3 spec §1) ════════
  // RIR-corrected Epley estimated-1RM. The 3-bucket per-set rating maps to
  // reps-in-reserve (NOT to RPE-as-a-number): `usor` had clear headroom, `greu`
  // was at/near failure. e1RM = W·(1 + R_eff/30) with R_eff = reps + RIR, the
  // EFFECTIVE reps SATURATED at R_CAP (Epley is linear and over-estimates in the
  // high-rep zone Daniel trains — see F3 §1c caveat 1). This is the SUBSTRATE the
  // PR-floor / find-your-weight re-express in (a 60×12 no longer floors identically
  // to a 60×8). Computed on the fly from existing logs — NO new persistence (#1).
  // Bodyweight/band exercises have no clean external-load e1RM → null → the caller
  // falls through to today's raw-kg path (e1RM is opt-IN per exercise, never forced).
  //
  // ADDITIVE second map — the existing workoutStore RATING_TO_RPE (usor 6.5 /
  // potrivit 7.5 / greu 8.5) is UNTOUCHED; this is a separate RIR map for e1RM only.
  // Values 3/1/0 are a conservative DESIGN PROPOSAL (F3 §10) pending a sim sweep +
  // Daniel sanity check before the flag flips ON.
  RATING_TO_RIR: { usor: 3, potrivit: 1, greu: 0 },
  E1RM_R_CAP: 12, // saturate EFFECTIVE reps in Epley (Daniel high-rep, F3 §1c)

  // Map a logged set's stored rpe (the 3-bucket reverse-map, or a legacy raw rpe)
  // back to reps-in-reserve. The 3 buckets are 6.5/7.5/8.5; a legacy/absent rpe
  // defaults to the neutral potrivit-equivalent (RIR 1), matching the existing
  // neutral-7 convention (getState lastRPE = lastLog.rpe || 7).
  //
  // #3/F TEMPERAMENT: with dp_temperament_v1 ON, a per-user learned RIR bias
  // (temperamentBias, sandbagger>0 / grinder<0) is ADDED to the base RIR so a
  // chronic-greu sandbagger's greu is no longer treated as RIR 0 (the engine
  // resumes climbing) and a grinder's usor is discounted (no over-climb). Clamped
  // to ≥0 (reserve is never negative) and only applied when `ex` is supplied + the
  // flag is on → flag-OFF (or no ex) is byte-identical to the legacy 3/1/0 map.
  /** @param {number} [rpe] @param {string} [ex] @returns {number} */
  _rirFromRpe(rpe, ex) {
    const r = Number(rpe);
    let base;
    if (!Number.isFinite(r)) base = this.RATING_TO_RIR.potrivit;
    else if (r <= 6.5) base = this.RATING_TO_RIR.usor;   // usor — clear headroom
    else if (r >= 8.5) base = this.RATING_TO_RIR.greu;   // greu — at/near failure
    else base = this.RATING_TO_RIR.potrivit;             // potrivit — working target
    // #3/F temperament (dp_temperament_v1) + #59 D107 behavior distillation
    // (dp_behavior_distill_v1) both ADD a learned per-user RIR correction on top of
    // the base 3/1/0 map; they compose (each gated by its OWN flag) and clamp ≥0.
    // The temperament bias is per-EXERCISE (needs `ex`); the behavior offset is a
    // GLOBAL per-user rating-semantic offset distilled from the D107 log (applies
    // even without `ex`). Both flags OFF → `base` unchanged → byte-identical.
    let corr = 0;
    if (ex && isEnabled('dp_temperament_v1')) corr += temperamentBias(ex);
    if (isEnabled('dp_behavior_distill_v1')) corr = oneCorrection(corr, behaviorRirOffset());
    if (corr !== 0) return Math.max(0, base + corr);
    return base;
  },

  // Whether an exercise has a clean external-load e1RM. Bodyweight/band resistance
  // is indeterminate (W is 0 or "added load only") → excluded from e1RM, the
  // caller uses the raw-kg path. Detection via getExerciseMetadata (F3 §1c.2).
  /** @param {string} ex @returns {boolean} */
  _e1rmEligible(ex) {
    const eq = getExerciseMetadata(ex)?.equipment_type;
    return eq !== 'bodyweight' && eq !== 'band' && !isAssisted(ex); // help is not strength (dp/assistedLift.js)
  },

  // ══ BUILD #3 — realistic ceiling source helpers (F3 spec §3) ════════════════
  // Current bodyweight (kg) for ceiling normalization (engine/bodyweight.js); 0 when unknown.
  /** @returns {number} */
  _currentBodyweightKg() {
    return engineBodyweightKg();
  },

  // Training age = distinct calendar-day sessions logged for this exercise (a proxy for the
  // ceiling's attainable fraction). Rows are SETS: 12 rows were ~4 days (dp_training_age_all_v1).
  /** @param {string} ex @returns {number} */
  _trainingAge(ex) {
    const n = isEnabled('dp_training_age_all_v1') ? Infinity : 12; const logs = withoutFinishers(readOnlyLogs(ex, n) ?? this.getLogs(ex, n, true));
    const days = new Set();
    for (const l of logs) {
      const ts = Number(l.ts);
      if (Number.isFinite(ts) && ts > 0) days.add(Math.floor(ts / 86400000));
    }
    return days.size;
  },

  // #2/C — consecutive stagnant weeks for one exercise, from the SOLE detector
  // (stagnationDetector.detectStagnation, the same one the narration banner uses).
  // Reads the full `logs` key (detectStagnation filters by ex + groups by ISO week
  // internally). Pure read; 0 when there is no usable cross-week history.
  /** @param {string} ex @returns {number} */
  _stagnationWeeks(ex) {
    return stagnationWeeks(ex); // dp/stagnationMemo — memoized per stored log (dp_read_memo_v1)
  },

  // #2/C — escalation occurrence for a PROBLEM plateau, derived from how LONG the
  // stall has run (NO new persistence — the F4 spec keeps #2/C persistence-free):
  // weeks 2-3 → 1 (rep_shift), 4-5 → 2 (deload), 6+ → 3 (variation). A longer
  // unbroken problem stall escalates the intervention monotonically.
  /** @param {string} ex @returns {number} */
  _plateauOccurrence(ex) {
    const w = this._stagnationWeeks(ex);
    if (w >= 6) return 3;
    if (w >= 4) return 2;
    return 1;
  },

  // The realistic derived ceiling expressed as a working-kg cap at the rep target
  // (back-solved from the e1RM ceiling, like demoW). Sex is unavailable in the
  // engine's per-set path (it lives in the React onboarding store, passed only via
  // ctx to the cold-start) → default 'm' (the more permissive factor — a higher
  // ceiling, never an under-cap). Returns 0 when bodyweight is unusable.
  /** @param {string} ex @param {number} repTarget @returns {number} */
  _ceilingKg(ex, repTarget) {
    if (!this._e1rmEligible(ex)) return 0;
    const bw = this._currentBodyweightKg();
    if (bw <= 0) return 0;
    const ceilE1RM = ceilingE1RM(ex, bw, this._sex, this._trainingAge(ex));
    if (!(ceilE1RM > 0)) return 0;
    return this._kgFromE1RM(ceilE1RM, repTarget ?? 8);
  },

  // #79 — cap a back-solved WORKING LOAD (kg, at the rep target) so it can NEVER
  // imply a 1RM at-or-above what is physically achievable for the prescribed reps
  // (Daniel: "daca face 10x200 nu poate sa ii recomande peste 1rm… sa nu ne trezim
  // cu 5xrm"). Epley is LINEAR and over-estimates the 1RM in the high-rep zone
  // (200×10 → e1RM 280, but the real 1RM is not 280); the saturated R_CAP (12)
  // damps but does not BOUND that inflation, so the e1RM back-solved across rep
  // schemes can prescribe a working load heavier than achievable for the target
  // reps. The cap is the realistic-1RM ceiling expressed AT the rep target
  // (_ceilingKg, from ceiling.js — age/sex/bodyweight-normalized, now ON): a set
  // of N reps is then always physically achievable for N reps.
  //
  // CRATER-SAFE FLOOR (Daniel hard rule: never demote a PROVEN load): the ceiling is
  // an ESTIMATE and at a low training age can sit BELOW what the user has GENUINELY
  // lifted, so the cap is floored at the heaviest RAW load actually completed at the
  // target reps (_demonstratedWorkingW) — you cannot be capped below a load you have
  // already lifted for those reps. The cap removes ONLY the cross-rep Epley
  // over-extrapolation above the larger of {realistic ceiling, raw demonstrated}.
  // Only ever LOWERS the working kg (Math.min); a sub-cap load is unchanged. Inert
  // when dp_ceiling_v1 OFF or the ceiling is unavailable (no bodyweight) →
  // byte-identical. PURE.
  /** @param {string} ex @param {number} workingKg @param {number} repTarget @returns {number} */
  _ceilingCappedWorkingKg(ex, workingKg, repTarget) {
    const w = Number(workingKg);
    if (!isEnabled('dp_ceiling_v1') || !(w > 0)) return w;
    if (!this._e1rmEligible(ex)) return w;
    const ceilKg = this._ceilingKg(ex, repTarget);
    if (!(ceilKg > 0)) return w;
    // The cap can never sit below a genuinely-demonstrated RAW load at these reps.
    const rawFloor = this._demonstratedWorkingW(ex, repTarget);
    const cap = Math.max(ceilKg, rawFloor);
    return Math.min(w, cap);
  },

  // The effective per-exercise weight cap. With dp_ceiling_v1 ON the derived
  // realistic ceiling REPLACES the flat MAX_KG — but only ever as the MAX of the
  // two, so a mapped lift's cap is never LOWERED below its hand-tuned MAX_KG (the
  // §8.4 no-regression gate) and an UNMAPPED lift (MAX_KG null → old 80kg-default
  // fragility, F-1) gets a finite derived ceiling instead. OFF → the flat MAX_KG
  // (byte-identical legacy).
  /** @param {string} ex @param {number} repTarget @returns {number|null} */
  _effectiveMaxKg(ex, repTarget) {
    const flat0 = resolveMaxKg({ curated: /** @type {Record<string, number>} */ (this.MAX_KG)[ex], meta: getExerciseMetadata(ex), flagOn: isEnabled('dp_load_model_v1') });
    // dp_cap_yields_to_repeated_v1: a stale cap yields to a load repeated in >= 2 sessions (dp/followRecent.js).
    const flat = flat0 > 0 && isEnabled('dp_cap_yields_to_repeated_v1') ? yieldedCap(flat0, readOnlyLogs(ex, 24) ?? this.getLogs(ex, 24)) : flat0;
    if (!isEnabled('dp_ceiling_v1')) return flat;
    const ceil = this.roundToStep(this._ceilingKg(ex, repTarget), ex);
    if (!(ceil > 0)) return flat; // ceiling unavailable → keep the flat cap
    return flat ? Math.max(flat, ceil) : ceil;
  },

  // RIR-corrected, saturated Epley e1RM for one logged set. Returns null when the
  // inputs are unusable (no/zero load) — null = "no e1RM", fall through to raw kg.
  // Optional `ex` enables the #3/F per-user temperament RIR bias (flag-gated inside
  // _rirFromRpe); omitting it keeps the legacy 3/1/0 mapping (byte-identical).
  /** @param {number} w @param {number} reps @param {number} [rpe] @param {string} [ex] @returns {number|null} */
  e1RMForSet(w, reps, rpe, ex) {
    const W = Number(w);
    const R = typeof reps === 'string' ? parseInt(reps, 10) : Number(reps);
    if (!Number.isFinite(W) || W <= 0 || isAssisted(ex)) return null;
    if (!Number.isFinite(R) || R <= 0) return null;
    const rEff = Math.min(this.E1RM_R_CAP, R + this._rirFromRpe(rpe, ex));
    return W * (1 + rEff / 30);
  },

  // Back-solve a target working load (kg) from an e1RM at a given rep target. The
  // inverse of e1RMForSet at RIR 1 (the `potrivit` working target, F3 §1d): the kg
  // that, taken to `repTarget` reps with ~1 RIR, realizes `e1rm`. Within a fixed
  // rep band this returns the SAME kg the raw path floored at (golden-safe).
  /** @param {number} e1rm @param {number} repTarget @returns {number} */
  _kgFromE1RM(e1rm, repTarget) {
    const rEff = Math.min(this.E1RM_R_CAP, (Number(repTarget) || 8) + this.RATING_TO_RIR.potrivit);
    return e1rm / (1 + rEff / 30);
  },

  // e1RM analogue of _demonstratedWorkingW: the HIGHEST e1RM the user has owned at
  // ≥rMin reps (same failed-AND-short exclusion as the raw path), back-solved to kg
  // at the CURRENT rep target. So high-rep work is no longer discarded vs a lower-
  // rep heavier set. Returns 0 when no qualifying log (cold start → inert, raw path
  // unchanged). Bodyweight/band → 0 (the caller's raw _demonstratedWorkingW runs).
  /** raw=skip the realistic ceiling + bridge sub-target reps (calibration guard: the user's own logs bound it, not a population ceiling). @param {string} ex @param {number} rMin @param {boolean} [raw] @returns {number} */
  _demonstratedWorkingW_e1rm(ex, rMin, raw) {
    if (!this._e1rmEligible(ex)) return 0;
    const logs = this._demoLogs(ex);
    const floorReps = rMin ?? 8;
    let bestE1RM = 0;
    for (const l of logs) {
      const w = Number(l.w);
      if (!Number.isFinite(w) || w <= 0) continue;
      const reps = typeof l.reps === 'string' ? parseInt(l.reps, 10) : Number(l.reps);
      if (!Number.isFinite(reps) || (!raw && reps < floorReps)) continue; // raw bridges via e1RM
      const rpe = Number(l.rpe) || 7;
      if (rpe >= 8.5 && reps < floorReps) continue; // failed/overload set excluded
      const e = this.e1RMForSet(w, reps, rpe, ex); // ex → #3/F temperament bias (flag-gated)
      if (e != null && e > bestE1RM) bestE1RM = e;
    }
    if (bestE1RM <= 0) return 0;
    // #79 — a high-rep set's Epley e1RM can over-estimate the real 1RM; cap the
    // back-solved working load at the realistic ceiling (floored at the raw
    // demonstrated load) so it never implies a 1RM ≥ what is achievable at the
    // prescribed reps (no "5×1RM"). Inert when dp_ceiling_v1 OFF / no bodyweight.
    return raw ? this._kgFromE1RM(bestE1RM, floorReps)
      : this._ceilingCappedWorkingKg(ex, this._kgFromE1RM(bestE1RM, floorReps), floorReps);
  },

  // ══ BUILD #3/F — temperament learn-and-persist (F4 spec §F) ══════════════════
  // The single authoritative per-session learn site for the temperament RIR bias
  // (mirrors F3 #5 recovery / F4 #10 ladder: learn once on session-finish, never on
  // every render read). Builds per-set observations (rating + structural true-RIR
  // inputs) for each e1RM-eligible exercise just logged, folds them — globally and
  // per-exercise — into the EMA bias, and persists (quota-guarded). The structural
  // demoKg is the demonstrated working load (the same PR-floor the engine already
  // computes); repTarget is the phase rep-range floor. PURE-ish: reads logs + writes
  // the synced dp-temperament cache. Inert unless dp_temperament_v1 is ON (caller-
  // gated) — and even on, the bias only enters e1RM via _rirFromRpe.
  /** @param {boolean} [isInCut] @returns {void} */
  learnTemperament(isInCut = false) {
    const logs = /** @type {Array<{ex?:string, w?:number, reps?:number|string, rpe?:number, ts?:number}>} */ (withoutFinishers(DB.get('logs') || []));
    if (!Array.isArray(logs) || logs.length === 0) return;
    // Group eligible sets per exercise (oldest-first per exercise for a stable fold).
    const byEx = /** @type {Record<string, Array<any>>} */ ({});
    for (const l of logs) {
      // ID-migration Phase 2b: group on CANONICAL identity so a rename does not
      // split one lift's temperament history into two entries (dp/logIdentity.js).
      const ex = typeof l.ex === 'string' && l.ex ? canonicalLoggedName(l.ex) : null;
      if (!ex) continue;
      if (!this._e1rmEligible(ex)) continue;
      if (!(Number(l.w) > 0)) continue;
      (byEx[ex] ??= []).push(l);
    }
    const globalObs = [];
    const learned = /** @type {Array<[string, {bias:number, n:number}]>} */ ([]); // one write after the loop (saveTemperaments)
    for (const ex of Object.keys(byEx)) {
      const [rMin = 8, repMax] = this.getPhaseAwareRepRange(ex, isInCut);
      const demoKg = this._demonstratedWorkingW_e1rm(ex, rMin) || this._demonstratedWorkingW(ex, rMin);
      const sets = byEx[ex]
        .slice()
        .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0)) // oldest-first
        .map((l) => ({ w: Number(l.w), reps: l.reps, rpe: Number(l.rpe) || 7, repTarget: rMin, repMax, rk: l.rk, demoKg, ts: Number(l.ts) || 0 }));
      const perEx = temperamentBiasFromLogs(sets);
      if (perEx) learned.push([ex, perEx]);
      for (const s of sets) globalObs.push(s);
    }
    const g = temperamentBiasFromLogs(isEnabled('dp_rating_evidence_v1') ? globalObs.sort((a, b) => a.ts - b.ts) : globalObs); // the last sets weigh most: by date, not lift by lift (R5-147)
    if (g) learned.push([TEMPERAMENT_GLOBAL_KEY, g]);
    if (learned.length) saveTemperaments(learned); // quota-guarded; never throws
  },

  // ══ BUILD #2 — Kalman strength posterior demoW (F3 spec §2) ══════════════════
  // Build the per-set e1RM observation stream from this exercise's logs (oldest-
  // first), fold it through the REUSED 1-D Kalman (strengthKalman) into a posterior
  // {mu,sigma}, persist it (quota-guarded), and back-solve `mu` to a working kg at
  // the rep target. `mu` is the SMOOTHED demonstrated e1RM — bounded by the high
  // measurement noise so a single coarse-rating set barely moves it (damps the
  // saw-tooth the raw max-of-logs can introduce). Returns 0 when no usable
  // observation (cold start / e1RM-ineligible) → caller falls to the raw path.
  /** @param {string} ex @param {number} rMin @param {boolean} [persist] @returns {number} */
  _kalmanDemoW(ex, rMin, persist = false, windowLogs = null) {
    if (!this._e1rmEligible(ex)) return 0;
    // dp_recent_capacity_floor_v1: the shorter window may only LOWER the posterior floor, never raise it.
    if (windowLogs === null && isEnabled('dp_recent_capacity_floor_v1')) {
      const all = this.getLogs(ex, 12); const recent = recentSessionRows(all);
      const full = this._kalmanDemoW(ex, rMin, persist, all);
      return recent === all ? full : Math.min(full, this._kalmanDemoW(ex, rMin, false, recent));
    }
    const logs = windowLogs ?? this.getLogs(ex, 12); // newest-first
    const floorReps = rMin ?? 8;
    // PURE recompute over the available log window (oldest-first), seeded fresh each
    // time → deterministic and side-effect-free for the READ path. `recommend()`
    // reads demoW several times per render, so persisting on every read would
    // double-count the same sets (a NO-DOUBLE-COUNT trap). Persistence is opt-in
    // (`persist`) and reserved for a single authoritative per-session write site.
    // #65 log-outlier exclusion (dp_log_outlier_v1, default OFF → outlierOn false →
    // never skips → byte-identical). A set that is an upper-tail over-log vs the
    // user's OWN mature persisted posterior — OR was already quarantined by ts — is
    // SKIPPED from the fold so a single mis-log never moves mu (the same `continue`
    // shape the loop uses for invalid sets). The test reads the PERSISTED prior
    // posterior (loadPosterior) as the band, deterministic + recomputable, so no
    // stored-state corruption and no circular dependence on this fold's own output.
    // The set stays in `logs` verbatim — only its LEARNING contribution is dropped.
    const outlierOn = isEnabled('dp_log_outlier_v1');
    const priorPost = outlierOn ? loadPosterior(ex) : null;
    const obs = [];
    for (let i = logs.length - 1; i >= 0; i--) { // oldest-first
      const l = logs[i];
      const w = Number(l.w);
      if (!Number.isFinite(w) || w <= 0) continue;
      const reps = typeof l.reps === 'string' ? parseInt(l.reps, 10) : Number(l.reps);
      if (!Number.isFinite(reps)) continue;
      const rpe = Number(l.rpe) || 7;
      const e = this.e1RMForSet(w, reps, rpe, ex); // ex → #3/F temperament bias (flag-gated)
      if (e == null) continue;
      if (outlierOn &&
          (isQuarantined(ex, Number(l.ts)) || logOutlier(e, priorPost).isOutlier)) {
        continue; // excluded over-log — never folded into mu
      }
      // A failed-AND-short greu set is a noisy observation → down-weighted (high R).
      const failedShort = rpe >= 8.5 && reps < floorReps;
      obs.push({ e1rm: e, ts: Number(l.ts) || 0, failedShort });
    }
    const post = updatePosterior(null, obs);
    if (!post || !Number.isFinite(post.mu) || post.mu <= 0) return 0;
    if (persist) savePosterior(ex, post); // quota-guarded; never throws
    // Smoothing must NEVER drop the demonstrated FLOOR below proven raw capacity
    // (that down-drift is what feeds the find-your-weight saw-tooth). Take the MAX
    // of the Kalman-smoothed estimate and the raw heaviest-at-target load: the
    // posterior can RAISE the floor (cross-rep-scheme normalization) but a lagging
    // estimate can never LOWER it below what the user has owned.
    // #79 — cap the smoothed-mu working load at the realistic 1RM ceiling (a high-
    // rep-fed posterior mu can back-solve to a load above the achievable 1RM),
    // floored at the raw demonstrated load (anti-crater). Inert when dp_ceiling_v1
    // OFF → byte-identical. rawKg below is already capped.
    const kalmanKg = this._ceilingCappedWorkingKg(ex, this._kgFromE1RM(post.mu, floorReps), floorReps);
    const rawKg = this._demonstratedWorkingW_e1rm(ex, floorReps);
    return Math.max(kalmanKg, rawKg);
  },

  // #1/H — the posterior UNCERTAINTY (sigma) for one exercise, recomputed from the
  // same e1RM observation stream _kalmanDemoW folds (deterministic, no DB write).
  // The active-probing policy reads this: a WIDE sigma (new lift / long layoff) is
  // the trigger for a single calibration set. Returns null when e1RM-ineligible or
  // no usable observation (cold-start path → no probe).
  /** @param {string} ex @returns {number|null} */
  _posteriorSigma(ex) {
    if (!this._e1rmEligible(ex)) return null;
    const logs = this.getLogs(ex, 12); // newest-first
    const obs = [];
    for (let i = logs.length - 1; i >= 0; i--) { // oldest-first
      const l = logs[i];
      const w = Number(l.w);
      if (!Number.isFinite(w) || w <= 0) continue;
      const reps = typeof l.reps === 'string' ? parseInt(l.reps, 10) : Number(l.reps);
      if (!Number.isFinite(reps)) continue;
      const rpe = Number(l.rpe) || 7;
      const e = this.e1RMForSet(w, reps, rpe, ex);
      if (e == null) continue;
      const failedShort = rpe >= 8.5;
      obs.push({ e1rm: e, ts: Number(l.ts) || 0, failedShort });
    }
    const post = updatePosterior(null, obs);
    return post && Number.isFinite(post.sigma) ? post.sigma : null;
  },

  // F5-W0 — the posterior UNCERTAINTY (sigma) PLUS the count of usable e1RM
  // observations (n) that folded into it, recomputed from the SAME stream as
  // _posteriorSigma (deterministic, no DB write, driver-flag-independent). sigma
  // is null for an e1RM-ineligible / cold-start exercise; n is then 0. The coach-
  // confidence tier (#63) needs both (a 1-2 set fluke must not claim "dialed in"),
  // so n is surfaced here rather than re-derived from a coarse getLogs count —
  // n counts the observations the posterior ACTUALLY used.
  /** @param {string} ex @returns {{sigma:number|null, n:number}} */
  _posteriorConfidence(ex) {
    if (!this._e1rmEligible(ex)) return { sigma: null, n: 0 };
    const logs = this.getLogs(ex, 12); // newest-first
    const obs = [];
    for (let i = logs.length - 1; i >= 0; i--) { // oldest-first
      const l = logs[i];
      const w = Number(l.w);
      if (!Number.isFinite(w) || w <= 0) continue;
      const reps = typeof l.reps === 'string' ? parseInt(l.reps, 10) : Number(l.reps);
      if (!Number.isFinite(reps)) continue;
      const rpe = Number(l.rpe) || 7;
      const e = this.e1RMForSet(w, reps, rpe, ex);
      if (e == null) continue;
      const failedShort = rpe >= 8.5;
      obs.push({ e1rm: e, ts: Number(l.ts) || 0, failedShort });
    }
    const post = updatePosterior(null, obs);
    const sigma = post && Number.isFinite(post.sigma) ? post.sigma : null;
    return { sigma, n: obs.length };
  },

  // ══ BUILD F6c #31 — noise-aware trend direction for one exercise (spec §1) ═══
  // Folds the recent per-set e1RM observations (SAME stream _posteriorSigma builds)
  // through trendDirection: returns 'UP'|'FLAT'|'DOWN' only when the net mu move
  // clears the posterior's own noise band — so a single bad day stays FLAT. Reads
  // the existing logs only; recomputed (no DB write). Returns FLAT/unconfident when
  // e1RM-ineligible or < 2 usable observations (cold start → the legacy raw path is
  // used). Consumed by getState's isStagnant ONLY behind dp_trend_signal_v1.
  /** @param {string} ex @returns {{dir:'UP'|'FLAT'|'DOWN', slope:number, confident:boolean}} */
  _trendDir(ex) {
    const FLAT = { dir: /** @type {'FLAT'} */ ('FLAT'), slope: 0, confident: false };
    if (!this._e1rmEligible(ex)) return FLAT;
    const logs = this.getLogs(ex, 12); // newest-first
    const obs = [];
    for (let i = logs.length - 1; i >= 0; i--) { // oldest-first
      const l = logs[i];
      const w = Number(l.w);
      if (!Number.isFinite(w) || w <= 0) continue;
      const reps = typeof l.reps === 'string' ? parseInt(l.reps, 10) : Number(l.reps);
      if (!Number.isFinite(reps)) continue;
      const rpe = Number(l.rpe) || 7;
      const e = this.e1RMForSet(w, reps, rpe, ex);
      if (e == null) continue;
      const failedShort = rpe >= 8.5;
      obs.push({ e1rm: e, ts: Number(l.ts) || 0, failedShort });
    }
    return trendDirection(null, obs);
  },

  // ══ BUILD F6c #34 — N-of-1 LIVE arm-scheduler (F6c spec §5d) ════════════════
  // The DEFERRED live half: advancing the in-flight experiment by ONE on each real
  // session completion + sourcing the per-arm slope from the live loop. Called once
  // per session (the persist/finish seam, workoutStore.logic.persistSessionLogs)
  // ONLY when dp_nof1_v1 is ON; OFF → never invoked → no experiment is ever
  // scheduled, the preference is never written → byte-identical (the OFF-equivalent).
  //
  // The pure decision logic is REUSED verbatim (isEligibleForExperiment / the guards,
  // advanceExperiment, decideWinner inside it); this method is the THIN, reviewable
  // boundary that owns ONLY the DB reads (the in-flight state, the per-arm #31 slope
  // via _trendDir, the posterior sigma via _posteriorConfidence) + the persistence.
  //
  // GUARDRAILS (the safety envelope — all enforced through isEligibleForExperiment +
  // the design): never in a CUT (phaseToken), never a beginner (isBeginner), never
  // >1 lift at once (a single in-flight state + experimentRunning guard), always
  // reversible (an inconclusive decision keeps the NULL preference = today's
  // behavior). The bias is SET-COUNT only (±1, clamped downstream) so an arm can
  // never produce an unsafe load — the ego/anomaly caps still own the kg.
  //
  // @param {ReadonlyArray<string>} loggedExNames EN-canonical lifts logged THIS session
  // @param {{ phaseToken?:string|null, isBeginner?:boolean }} [ctx]
  // @returns {{action:'advance'|'switch'|'decide'|'start'|'none', exercise?:string, arm?:string|null}}
  stepNof1Experiment(loggedExNames, ctx) {
    const names = Array.isArray(loggedExNames)
      ? loggedExNames.filter((n) => typeof n === 'string' && n)
      : [];
    if (names.length === 0) return { action: 'none' };
    const phaseToken = (ctx && ctx.phaseToken) || null;
    const isBeginner = !!(ctx && ctx.isBeginner);

    const running = loadNof1Experiment();
    // ── An experiment is already in flight (one lift at a time) ──────────────
    if (running) {
      // Only advance when THIS session actually trained the experiment's lift —
      // a session that skipped it adds no arm observation (keeps the block clean).
      if (!names.includes(running.exercise)) return { action: 'none' };
      const slope = this._trendDir(running.exercise).slope;
      const sigma = this._posteriorConfidence(running.exercise).sigma;
      const { next, decided } = advanceNof1Experiment(running, slope, sigma || 0);
      if (decided) {
        // Both arms measured → keep the winner (or the NULL = reversible default).
        saveNof1Preference(running.exercise, decided);
        const cleared = saveNof1Experiment(null); // free the single slot (one at a time)
        // Clear FAILED (quota edge — {ok:false}, no throw): the experiment is still in
        // flight, so 'decide' would re-decide + re-narrate every session. Preference is
        // already persisted → report 'none' and let the clear retry next session.
        if (cleared && cleared.ok === false) return { action: 'none' };
        return { action: 'decide', exercise: running.exercise, arm: decided.arm };
      }
      saveNof1Experiment(next);
      const action = next && next.arm !== running.arm ? 'switch' : 'advance';
      return { action, exercise: running.exercise, arm: next ? next.arm : null };
    }

    // ── No experiment running → start one on the FIRST eligible logged lift ───
    for (const ex of names) {
      const eligible = isNof1Eligible({
        engineName: ex,
        trainingAge: this._trainingAge(ex),
        confidentTrend: this._trendDir(ex).confident,
        isBeginner,
        energyPhase: phaseToken,
        experimentRunning: false,        // verified null above
        hasPreference: loadNof1Preference(ex) != null,
      });
      if (!eligible) continue;
      saveNof1Experiment({ exercise: ex, arm: NOF1_ARMS[0], sessionsInArm: 0, slopeArmA: null });
      return { action: 'start', exercise: ex, arm: NOF1_ARMS[0] };
    }
    return { action: 'none' };
  },

  // The PR-floor / find-your-weight demonstrated load. Resolution order (each flag
  // defaults OFF → byte-identical legacy):
  //   dp_strength_kalman_v1 ON → the Kalman-smoothed posterior mu (back-solved kg)
  //   dp_e1rm_v1 ON            → the e1RM-back-solved heaviest-at-target load (#1)
  //   else                     → the raw heaviest-at-target kg (legacy)
  // Kalman depends on #1's e1RM observation; if it produces nothing it degrades to
  // the #1 e1RM path, then to the raw path — never a regression. Flags resolve
  // per-user; in no-uid contexts (sim) they resolve to default OFF.
  /** @param {string} ex @param {number} rMin @returns {number} */
  _demoWorkingW(ex, rMin) {
    if (isEnabled('dp_strength_kalman_v1')) {
      const k = this._kalmanDemoW(ex, rMin);
      if (k > 0) return k;
    }
    if (isEnabled('dp_e1rm_v1')) {
      const e = this._demonstratedWorkingW_e1rm(ex, rMin);
      if (e > 0) return e;
      // e1RM produced nothing (cold start / ineligible) → raw path, never a regression.
    }
    // #43 base lookback (gym-log arc 2026-06-11): the demonstrated base was
    // last-session-shaped — one weak day reset it (Daniel's real Lat Pulldown 45).
    // Max-of-medians over the last 3 distinct sessions, clamped to +5% above the
    // LATEST (a layoff still lowers the base WITH the user). dp/baseLookback.js.
    if (isEnabled('dp_base_lookback_v1') && this._e1rmEligible(ex)) {
      const e1rm = lookbackBaseE1RM(this.getLogs(ex, 12), (w, reps, rpe) => this.e1RMForSet(w, reps, rpe, ex));
      if (e1rm > 0) {
        const kg = this._kgFromE1RM(e1rm, rMin ?? 8);
        if (kg > 0) return kg;
      }
    }
    return this._demonstratedWorkingW(ex, rMin);
  },

  // ══ BUILD #4 — cross-exercise transfer cold-start (F3 spec §4) ═══════════════
  // When a NEW exercise has no logs, seed its working load from a RELATED exercise
  // the user HAS trained, in e1RM space (so a related lift at 12×15 can seed a new
  // lift at 8×10 — e1RM normalizes the rep scheme; raw-kg transfer could not). The
  // related-exercise graph comes from getTransferSources (equipment_alternatives →
  // legacy SIMILAR_EXERCISES → muscle match over the user's own logged lifts).
  // First related lift with a usable e1RM wins, scaled by the legacy similarity
  // ratio. LOW risk — only the FIRST session of a new exercise (no history to
  // regress), bounded by equipment snap + ceiling. Flag dp_transfer_coldstart_v1
  // (default OFF). e1RM-ineligible target (bodyweight/band) → null (raw path).

  // The names the user has actually logged (the candidate pool for the
  // muscle-match last resort in getTransferSources). Reads the `logs` key once.
  /** @returns {string[]} */
  _loggedExerciseNames() {
    const memo = isEnabled('dp_read_memo_v1') ? loggedExerciseNames() : null; if (memo) return memo;
    const logs = /** @type {Array<{ex?: string, w?: number}>} */ (DB.get('logs')) || [];
    const names = new Set(); // ID-migration Phase 2: aliases collapse to canonical (dp/logIdentity.js).
    for (const l of logs) { if (l && l.ex && l.w) names.add(canonicalLoggedName(l.ex)); }
    return [...names];
  },

  // The user's best DEMONSTRATED e1RM for one exercise (kg-scale e1RM, NOT a
  // working kg). Prefers the Kalman posterior mu (dp_strength_kalman_v1 ON +
  // persisted) else the heaviest qualifying per-set e1RM from the logs. Returns 0
  // when the user has no usable e1RM for it. Pure read.
  /** @param {string} ex @param {number} rMin @returns {number} */
  _bestE1RM(ex, rMin) {
    if (!this._e1rmEligible(ex)) return 0;
    if (isEnabled('dp_strength_kalman_v1')) {
      const post = loadPosterior(ex);
      if (post && Number.isFinite(post.mu) && post.mu > 0) return post.mu;
    }
    const logs = this.getLogs(ex, 12);
    const floorReps = rMin ?? 8;
    let best = 0;
    for (const l of logs) {
      const w = Number(l.w);
      if (!Number.isFinite(w) || w <= 0) continue;
      const reps = typeof l.reps === 'string' ? parseInt(l.reps, 10) : Number(l.reps);
      if (!Number.isFinite(reps) || reps < floorReps) continue;
      const rpe = Number(l.rpe) || 7;
      if (rpe >= 8.5 && reps < floorReps) continue;
      const e = this.e1RMForSet(w, reps, rpe, ex); // ex → #3/F temperament bias (flag-gated)
      if (e != null && e > best) best = e;
    }
    return best;
  },

  // Seed a NEW exercise's working kg from a related lift's e1RM. Returns null when
  // no related lift has a usable e1RM (caller falls to today's suggestStartWeight).
  // @param {string} ex new exercise engineName
  // @param {number} repTarget rep target to back-solve the seed at
  // @returns {{kg:number, source:string, ratio:number}|null}
  coldStartTransfer(ex, repTarget, sex = /** @type {any} */ (this)._sex) {
    if (!this._e1rmEligible(ex)) return null;
    const rt = repTarget ?? 10;
    const sources = getTransferSources(ex, getExerciseMetadata, this._loggedExerciseNames());
    // Movement-family guard (gym-log 2026-06-12 — transferCompatibleLifts in dp/ceiling.js):
    // skip a same-muscle wrong-MOVEMENT source (rear-delt fly → Smith OHP, cable fly →
    // chest press) so its meaningless cross-movement e1RM cannot seed the load.
    for (const src of sources) {
      if (!transferCompatibleLifts(ex, src) || !sharesScale(ex, src)) continue;
      const srcE1RM = this._bestE1RM(src, rt);
      if (srcE1RM <= 0) continue;
      // #11 equipment_type accessor (unit-aware cross-equipment) + #12 classifyPattern
      // accessor (within-family MECHANICAL skew: leg press ≫ squat → 0.45, not the
      // machine_barbell 1.00 that seeded Back Squat 220 off a 230 leg press, founder P0).
      const ratio = getSimilarityMultiplier(ex, src,
        (n) => getExerciseMetadata(n)?.equipment_type, (n) => classifyPattern(n))
        * lightLiftTransfer(ex, src) * curlShare(ex, src) * machineTransferShare(ex, src, sex) * firstLoadMargin(ex, src, (n) => getExerciseMetadata(n)?.equipment_type, classifyPattern);
      const raw = this._kgFromE1RM(srcE1RM * ratio, rt); // before any pin (dp/barReady.js)
      const kg = firstLoadByRisk(ex, raw, curlRound(ex, src, (w) => this.roundToStep(w, ex), (w) => getPrevWeightGym(w, ex)), (w) => getPrevWeightGym(w, ex));
      if (kg > 0) return { kg, source: src, ratio, raw };
    }
    return null;
  },

  // ══ BUILD F6c #33 — population-prior cold-start seed (F6c spec §2) ═══════════
  // Fires when there is NO related lift to transfer from (coldStartTransfer → null):
  // seed the new lift's working kg from the user's OWN demographic profile (sex /
  // bodyweight / experience) via the SHIPPED static POPULATION_E1RM_PRIOR table,
  // back-solved to kg with _kgFromE1RM (the SAME inverse the rest of the engine
  // uses — dimension-correct, no duplicated math). The table carries a WIDE sigma
  // (the prior washes out on the first real set). Returns null when bodyweight is
  // unusable OR the lift is e1RM-ineligible (bodyweight/band) → the caller falls to
  // today's suggestStartWeight (byte-identical). PRIVACY: on-device static lookup,
  // NO data collection (the table is a bundle constant). Gated at the caller behind
  // dp_population_prior_v1 (default OFF).
  // @param {string} ex new exercise engineName
  // @param {number} repTarget rep target to back-solve the seed at
  // @param {{ bodyweightKg?:number|null, sex?:string|null, experience?:string|null, age?:number|null }} profile
  //   age = chronological onboarding age → #80 cold-start age damper (older→lighter).
  // @returns {{kg:number, pattern:string, sigma:number}|null}
  coldStartPopulationSeed(ex, repTarget, profile) {
    if (!this._e1rmEligible(ex)) return null;
    const prior = populationPriorE1RM(ex, profile || {});
    if (!prior || !(prior.e1rm > 0)) return null;
    const rt = repTarget ?? 10;
    const raw = this._kgFromE1RM(ownStart(this, ex, prior.e1rm, profile?.sex, clockNow()), rt); const kg = firstLoadByRisk(ex, raw, (w) => this.roundToStep(w, ex), (w) => getPrevWeightGym(w, ex)); // his other lifts (dp/ownScale.js)
    if (!(kg > 0)) return null;
    return { kg, raw, pattern: prior.pattern, sigma: prior.sigma };
  },

  // ══ BUILD #6 — intensity corridor as an e1RM band (F3 spec §6) ═══════════════
  // The periodization %1RM corridor {floor,ceiling} finally BOUNDS the prescribed
  // kg, now that e1RM (#1) + Kalman mu (#2) exist. The intensity the user trains at
  // = (prescribedKg · (1 + repTarget_eff/30)) / mu = the implied %1RM; the corridor
  // bounds it: too light → raise to floor, too heavy → lower to ceiling. This is
  // the genuine path-A (periodization constraint) + path-B (kg prescription) unify
  // F2 deferred (it designed a relative-width hack precisely BECAUSE there was no
  // e1RM). Dimension-correct (no fake e1RM), goal-aware (forta band high, sanatate
  // low). Applied as the LAST load step, after all gates. Kill-switch null/OFF →
  // no-op. Depends on #1 + #2 (needs mu for the implied-%1RM denominator).
  //
  // PR-floor reconciliation (F3 §6c): the corridor FLOOR and the PR-floor both
  // raise a too-light load → the PR-floor already ran upstream (recommend), so the
  // corridor floor only ever raises FURTHER (most protective). The corridor ceiling
  // is the deliberate goal cap (a lighter-goal user is meant to train lighter) and
  // wins over a high demonstrated e1RM — a Daniel-flagged design choice (F3 §10).
  //
  // @param {number} kg the gated prescribed load
  // @param {string} ex @param {number} repTarget
  // @param {{floor:number, ceiling:number}} corridor %1RM band
  // @returns {number} corridor-bounded kg (snapped), or the input kg when inert
  _applyIntensityCorridor(kg, ex, repTarget, corridor) {
    // Either gate opens the corridor: the standalone #6 flag, OR W-Goal's coherent
    // strength flag (which flips reps-low + heavier-load together for the forta path).
    if (!isEnabled('dp_intensity_corridor_v1') && !isEnabled('dp_strength_goal_v1')) return kg; // kill-switch
    if (!corridor || typeof corridor !== 'object') return kg;
    const floor = Number(corridor.floor);
    const ceiling = Number(corridor.ceiling);
    if (!(Number.isFinite(floor) && Number.isFinite(ceiling) && floor > 0 && ceiling >= floor)) return kg;
    if (!Number.isFinite(kg) || kg <= 0) return kg;
    if (!this._e1rmEligible(ex)) return kg;                         // no clean %1RM
    const rt = repTarget ?? 8;
    const mu = this._bestE1RM(ex, Number(corridor.fromReps) || rt); // Kalman mu / best e1RM (fromReps: dp_session_back_load_v1)
    if (!(mu > 0)) return kg;                                       // no estimate → inert
    const rEff = Math.min(this.E1RM_R_CAP, rt + this.RATING_TO_RIR.potrivit);
    const impliedPct = (kg * (1 + rEff / 30)) / mu;
    // The kg that realizes a target %1RM at this rep scheme.
    const kgForPct = (pct) => (pct * mu) / (1 + rEff / 30);
    if (impliedPct < floor)   return this.roundToStep(kgForPct(floor), ex);
    if (impliedPct > ceiling) return this.roundToStep(kgForPct(ceiling), ex);
    return kg;                                                      // inside the band → byte-identical
  },

  // ── RETURN-AFTER-GAP DELOAD + RAMP (detraining, Daniel decision #3) ──────────
  // Real failure observed in the founder's data: 3 months off legs → the engine
  // (reading only the pre-gap lastW) let him chase a 230 PR + full v-taper volume
  // on the very first session back → "barely walk", DOMS / injury risk. After a
  // training GAP for an exercise, the COMEBACK must be DELOADED then RAMPED, fully
  // automatic from the logs — no user input.
  //
  // FULLY LOG-DRIVEN (no extra DB writes — the recommend path stays side-effect
  // free for this feature): the gap and the ramp position are both READ from the
  // exercise's own timestamped log history.
  //   - GAP = the span between the two most-recent DISTINCT-DAY logs that exceeds
  //     RETURN_GAP_MIN. The "pre-gap working load" is the load logged just BEFORE
  //     that gap; the comeback sessions are the logs AFTER it.
  //   - Comeback session index = how many logs landed AFTER the gap boundary
  //     (0 = none yet → the very first session back; 1,2,3 = ramping up).
  // The deload multiplier starts deep (scaled by gap length) and RAMPS by
  // RETURN_RAMP_STEP per comeback session back toward 1.0 over ~3-4 sessions.
  //
  // Composes cleanly with the rest of the pipeline (getSmartRecommendation applies
  // it as the LAST load multiplier, after readiness / rating / synergist gates and
  // before the final equipment snap) and STACKS sensibly — it only ever LOWERS the
  // load and caps PR, so it cannot push past the other safety gates. The set-trim
  // (−1 set on the comeback) is surfaced as `setsAdjust` for the schedule layer to
  // apply against its own recovery-aware set floor (never below 1).
  //
  // FUTURE PR-FLOOR (decision #6, not built here): an active return-deload window
  // DELIBERATELY prescribes below the demonstrated max on the comeback. A future
  // upward-climb / PR-floor MUST EXEMPT an exercise whose rec carries
  // `returnDeload` (status 'RETURN DELOAD') — do not floor the comeback up to PR.

  // A gap shorter than this is NORMAL (a missed day, a rest week) and must NOT
  // trigger a deload — false positives ruin trust. ~3 weeks.
  RETURN_GAP_MIN_WEEKS: 3,
  // Deload DEPTH scales with gap length, clamped to a sane monotonic band:
  //   ~3 weeks  → mild  (~70% of pre-gap working load)
  //   ~3 months → deep  (~60%)
  // Linear in gap weeks between the two anchors, clamped at both ends.
  RETURN_DELOAD_MILD: 0.70,   // start fraction at the 3-week trigger
  RETURN_DELOAD_DEEP: 0.60,   // floor fraction at / beyond ~3 months (13 weeks)
  RETURN_DELOAD_DEEP_WEEKS: 13,
  // Per comeback session, ramp the multiplier back toward full by this much.
  // ~0.13 → ~3-4 sessions from 0.60/0.70 back to 1.0.
  RETURN_RAMP_STEP: 0.13,
  // Sets trimmed on the comeback (and while ramping) — the schedule layer clamps
  // against its own MIN floor so a session never drops below 1 working set.
  RETURN_SET_TRIM: 1,

  // ms in a week — gap arithmetic.
  _WEEK_MS: 7 * 24 * 3600 * 1000,

  // Compute the return-after-gap deload plan for an exercise from its OWN log
  // history. Pure (reads logs only). Returns null when there is no qualifying gap
  // (cold start, a single log, or every gap < RETURN_GAP_MIN_WEEKS) → the normal
  // pipeline is byte-unchanged. When a gap qualifies, returns the load multiplier
  // for THIS comeback session, the pre-gap working load, the comeback index, the
  // gap length, and whether the ramp is complete.
  /**
   * @param {string} ex
   * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
   * @param {{ kg?: number, cutOnly?: boolean, to?: number }} [held] receives the pre-gap load on a first session back another lift excused; cutOnly = only a look-alike was trained: the cut may lower, never raise
   * @returns {{ multiplier:number, preGapW:number, gapWeeks:number, session:number, done:boolean, cut?:number } | null} cut = the ordinary part, when only the lift was away (dp/liftBack.js)
   */
  _returnDeload(ex, nowMs, held = {}) {
    const ms = nowMs == null ? clockNow() : nowMs;
    // dp_return_deload_sessions_v1 (Codex audit 12-15, weight #3/#9) — see dp/returnGap.js.
    const perSession = isEnabled('dp_return_deload_sessions_v1');
    const chain = perSession && isEnabled('dp_return_anchor_chain_v1'); // dp/returnGap.js
    const rows = chain ? 120 : perSession ? 40 : 12;
    const logs = readOnlyLogs(ex, rows) ?? this.getLogs(ex, rows, true); // newest-first, ts DESC
    // Need at least one historical log to anchor the pre-gap working load. The
    // commonest comeback (one logged session, then a long break) is handled by the
    // gap-from-now path below with a single log.
    if (logs.length < 1) return null;

    const gapMinMs = this.RETURN_GAP_MIN_WEEKS * this._WEEK_MS;
    // Depth scales with the gap between the mild and deep anchors (longer → deeper),
    // then ramps back toward full by RETURN_RAMP_STEP per comeback session.
    const multAt = (/** @type {number} */ gMs, /** @type {number} */ n) => {
      const span = Math.max(1, this.RETURN_DELOAD_DEEP_WEEKS - this.RETURN_GAP_MIN_WEEKS);
      const frac = Math.min(1, Math.max(0, (gMs / this._WEEK_MS - this.RETURN_GAP_MIN_WEEKS) / span));
      return Math.min(1, this.RETURN_DELOAD_MILD - frac * (this.RETURN_DELOAD_MILD - this.RETURN_DELOAD_DEEP) + n * this.RETURN_RAMP_STEP);
    };
    const found = findReturnGap(logs, ms, gapMinMs, perSession, chain ? (g, n) => multAt(g, n) < 1 : null, failedUnder((/** @type {Record<string, number[]>} */ (this.REP_RANGES)[ex] || [8])[0], this.getPhaseAwareRepRange(ex, false), this.getPhaseAwareRepRange(ex, true)));
    if (!found) return null;
    const { gapMs, preGapW, session } = found; held.to = found.to;
    if (!Number.isFinite(preGapW) || preGapW <= 0) return null;
    const rowsOf = (/** @type {string} */ n, k = 400) => readOnlyLogs(n, k) ?? this.getLogs(n, k, true), strict = isEnabled('dp_return_sibling_loaded_v1');
    if (isEnabled('dp_return_deload_sibling_v1') && (strict && isCompound(ex) ? movementKept(ex, found, logs, gapMinMs, this._loggedExerciseNames(), rowsOf) : samePatternTrainedSince(ex, ms - gapMinMs, this._loggedExerciseNames(), (n) => rowsOf(n, 1)))) { if (strict && firstBack(found, ms)) held.kg = preGapW; return null; } held.cutOnly = strict && samePatternTrainedSince(ex, ms - gapMinMs, this._loggedExerciseNames(), (n) => rowsOf(n, 1));
    const gapWeeks = gapMs / this._WEEK_MS, lift = liftBackShare(ex, found, logs, { now: ms, breakMs: gapMinMs, step: this.RETURN_RAMP_STEP, cutAt: multAt, names: () => this._loggedExerciseNames(), rowsOf }), multiplier = lift ?? multAt(gapMs, session);
    // Window complete once the multiplier has climbed back to (≈) full.
    if (multiplier >= 1 && multiplier !== lift || multiplier > 1) return null;
    return { multiplier, preGapW, gapWeeks, session, done: false, ...(lift === null ? {} : { cut: multAt(gapMs, session) }) };
  },

  // Get progression state for exercise
  /** @param {string} ex */
  getState(ex) {
    const logs = this.getLogs(ex, 6);
    if (!logs.length) return {
      stage: 'INIT', level: 0, logs: [],
      lastW: 0, lastReps: 8, lastRPE: 7,
      isStagnant: false, atTopReps: false,
      range: [8, 12], rMin: 8, rMax: 12,
      currentSets: 3, extraSets: 0,
    };

    const ranges = /** @type {Record<string, number[]>} */ (this.REP_RANGES);
    const range = ranges[ex] || [8,12];
    const [rMin, rMax] = range; const failMin = failedUnder(rMin ?? 8, this.getPhaseAwareRepRange(ex, false), this.getPhaseAwareRepRange(ex, true)); // dp_fail_asked_range_v1
    const lastLog = (isEnabled('dp_session_top_anchor_v1') && sessionTopSet(this.getLogs(ex, 12), failMin)) || (isEnabled('dp_lone_last_anchor_v1') ? loneLastAnchor(this.getLogs(ex, 12), logs) : logs[0]); // Codex 12-15 weight #4; replay1221 top set
    if (!lastLog) return {
      stage: 'INIT', level: 0, logs: [],
      lastW: 0, lastReps: 8, lastRPE: 7,
      isStagnant: false, atTopReps: false,
      range: [8, 12], rMin: 8, rMax: 12,
      currentSets: 3, extraSets: 0,
    };
    const lastW = lastLog.w ?? 0;
    const lastReps = typeof lastLog.reps === 'string' ? parseInt(lastLog.reps) : (lastLog.reps ?? (rMin ?? 8));
    const lastRPE = lastLog.rpe || 7;

    // Check stagnation (same weight last 3+ sessions; rows are SETS, see lastSessionTops)
    const last3W = isEnabled('dp_stagnant_by_session_v1') ? lastSessionTops(this.getLogs(ex, 24), 3) : logs.slice(0,3).map((l) => l.w);
    let isStagnant = last3W.length >= 3 && last3W.every(w => w === last3W[0]) && !(isEnabled('dp_rep_progress_v1') && repsRising(this.getLogs(ex, 24), 3));
    // F6c #31 — noise-aware refinement (flag dp_trend_signal_v1, default OFF →
    // byte-identical). The legacy raw-kg equality test cannot tell a real plateau
    // from a confidently CLIMBING lift whose last 3 logs happen to share a kg (e.g.
    // an e1RM rising via rep gains at a fixed load). When the posterior trend is
    // CONFIDENTLY UP, the lift is NOT stagnant — suppress the +SET/technique rescue
    // (it would over-react). FLAT/DOWN/unconfident → the legacy result is kept, so
    // the change only ever REMOVES a false-positive stagnation, never adds one.
    if (isStagnant && isEnabled('dp_trend_signal_v1')) {
      const trend = this._trendDir(ex);
      if (trend.confident && trend.dir === 'UP') isStagnant = false;
    }

    // Check if at top of rep range consistently
    const last3Reps = logs.slice(0,3).map((l) => typeof l.reps === 'string' ? (parseInt(l.reps) || (rMin ?? 8)) : (l.reps ?? (rMin ?? 8)));
    const atTopReps = last3Reps.every((r) => r >= (rMax ?? 12));

    // ── Cross-session EASE-BACK gate signals (Gigel sim 2026-06-06, Target 2) ──
    // The single-`greu` EASE-BACK at the recommend path saw-tooths a strong/
    // consistent user: working AT true capacity is rated greu, so every session
    // the engine demotes the load the user just demonstrated → 248 oscillation
    // flags, chronic undershoot, never-converge. EASE-BACK must require a SUSTAINED
    // hard signal (2+ consecutive greu) OR genuine distress (a hard set where reps
    // collapsed well below the minimum). A single greu AT target reps is normal
    // working intensity → HOLD / progress, never ease.
    // consecutiveGreu: count of most-recent logs (newest-first) rated greu (rpe>=8.5).
    let consecutiveGreu = 0;
    for (const l of logs) {
      if ((l.rpe || 7) >= 8.5) consecutiveGreu++;
      else break;
    }
    // lastRepsBelowTarget: the last set felt hard AND reps fell clearly short of the
    // bottom of the range (true overload / failed set) — eases immediately even on
    // one set. Threshold = below rMin (could not finish the minimum prescribed reps).
    const lastRepsBelowTarget = isEnabled('dp_session_top_anchor_v1') ? (logs[0].rpe || 7) >= 8.5 && parseInt(String(logs[0].reps), 10) < failMin : lastRPE >= 8.5 && lastReps < failMin; // ON: the set done last, not the anchor

    // consecutiveEasyHit: count of most-recent logs (newest-first) that were NOT
    // hard (rpe < 8.5) AND hit the rep target (reps >= rMin). A run of these is the
    // "the load is too light / they keep doing more" signal a COACH-FOLLOWER emits:
    // they log AT the under-seeded rec, never above it, so demoW can't exceed it —
    // but a sustained easy-at-target run proves the rec is below their real working
    // weight and the FIND-YOUR-WEIGHT catch-up (decision #6 part b) should climb in
    // big steps even without a heavier logged load. Resets on a hard / short set.
    const consecutiveEasyHit = easyHitRun(logs, rMin ?? 8); // dp/easyRun.js

    // How many sets at +1 volume
    const exSets = /** @type {Record<string, number>} */ (EX_SETS);
    const currentSets = exSets[ex] || 3;
    const plateauW = last3W[0] ?? lastW; const extraSets = plateauExtraSets(DB.get(`ex-extra-sets-${ex}`), plateauW, Number(this.getLogs(ex, 1)[0]?.ts) || 0);

    return {
      lastW, lastReps, lastRPE, isStagnant, atTopReps,
      consecutiveGreu, lastRepsBelowTarget, consecutiveEasyHit,
      range, rMin: rMin ?? 8, rMax: rMax ?? 12, failMin, currentSets, extraSets, plateauW,
      logs
    };
  },

  // MAIN RECOMMENDATION FUNCTION
  // `energyPhase` (F6c #37): the resolved nutrition phase token (resolveActivePhase
  // → CUT|BULK|MAINTENANCE|STRENGTH), threaded read-only from the React boundary
  // (dp.js never imports nutrition). Absent → no throttle. Behind
  // dp_deficit_throttle_v1 (default OFF) it does nothing → byte-identical.
  // `ageYears` (F6c #35): the CHRONOLOGICAL onboarding age, threaded read-only from
  // the React boundary. Behind dp_tendon_cap_v1 (default OFF) it does nothing →
  // byte-identical. Absent/invalid → neutral cap (no extra throttle).
  /** @param {string} ex @param {number} [nowMs] @param {string|null} [energyPhase] @param {number} [ageYears] */
  recommend(ex, nowMs, energyPhase, ageYears) {
    if (isAssisted(ex)) return /** @type {any} */ (assistedRec(this, ex, { nowMs, phase: energyPhase })); const result = this._recommendRaw(ex, nowMs, energyPhase, ageYears);
    if (result && result.kg) {
      // A cap-status raw return (CAP/CAP REPS/PEAK) set result.kg to the safety ceiling +
      // a "Revenim la {kg} kg" note → that raw kg is the cap the calibration must not exceed.
      const cappedAtKg = (result.status === 'CAP' || result.status === 'CAP REPS' || result.status === 'PEAK') ? result.kg : 0;

      // Calibration factor (identity at no data → golden-safe), bounded to the user's OWN
      // demonstrated capacity — lifts a sub-proof base UP to proven load, never compounds
      // past it (Daniel bug 2026-06-10: 96×10/e1RM128 → 110×15). Raw e1RM + raw-W fallback (@821).
      const rt = result.repsTarget ?? 12;
      // dp_cut_restraint_energy_v1: on a deliberate cut, calibration lifts no higher than his last session's top load.
      const cutProvenOnly = isEnabled('dp_cut_restraint_energy_v1') && (explicitCut(DB.get('phase-override'), energyPhase) || (isEnabled('dp_deficit_throttle_v1') && energyPhase === 'CUT'));
      const demoCap = cutProvenOnly ? lastSessionTop(this.getLogs(ex, 12), this.getState(ex).failMin) : this._demonstratedWorkingW_e1rm(ex, rt, true) || this._demonstratedWorkingW(ex, rt);
      const calibrated = clampCalibratedToDemonstrated(this._applyCalibration(ex, result.kg), result.kg, demoCap);
      result.kg = this.roundToStep(calibrated, ex);

      // SAFETY-CAP re-enforce (dp_cap_after_calib_v1, see featureFlags): the safety cap must
      // beat the learned calibration multiplier (the PR-floor below = DEMONSTRATED strength is
      // separately allowed above a defensive cap). AFTER calibration, BEFORE the PR-floor.
      if (isEnabled('dp_cap_after_calib_v1') && Number.isFinite(result.kg)) {
        const safeCap = cappedAtKg > 0 ? cappedAtKg : this._effectiveMaxKg(ex, rt);
        if (safeCap > 0 && result.kg > safeCap) {
          // cap-status → the exact note kg; other rows → effective cap snapped DOWN (never up).
          const snapped = cappedAtKg > 0 ? cappedAtKg : this.roundToStep(safeCap, ex);
          result.kg = snapped <= safeCap ? snapped : getPrevWeight(snapped, ex);
        }
      }

      // ── PR-FLOOR (Daniel decision #6, part a) — FIRM ─────────────────────────
      // The rec must NEVER drop below the user's demonstrated working capacity (the
      // heaviest load they completed at target reps). This stops the timid down-
      // ratchet proven in the hardened sim (timid −0.701 collapse): rating every set
      // "greu" can no longer spiral the rec below a load the user has actually owned —
      // EASE-BACK / SCALE-BACK / maintain can lighten WITHIN that floor but never
      // below it. A FLOOR, not a target (we never push UP to it here — catch-up
      // (part b) does the upward climb; this only blocks the down-ratchet).
      // EXEMPTION: an active return-deload window is ALLOWED below the floor by
      // design — the comeback intentionally starts light (decision #3, 344e92a6).
      if (this._returnDeload(ex, nowMs) == null) {
        const phaseOverride = /** @type {string | null} */ (DB.get('phase-override')) || 'AUTO';
        const rng = this.getPhaseAwareRepRange(ex, this._isInCut(phaseOverride, nowMs, energyPhase));
        const floorW = cutProvenOnly ? cutFloorW(this, ex, rng[0] ?? 8) : isEnabled('dp_demo_floor_subfloor_v1') ? Math.max(this._demoWorkingW(ex, rng[0] ?? 8), subfloorDemoW(this._demoLogs(ex), rng[0] ?? 8, (w, r, p) => this.e1RMForSet(w, r, p, ex), (e, rt) => this._kgFromE1RM(e, rt))) : this._demoWorkingW(ex, rng[0] ?? 8);
        if (floorW > 0 && Number.isFinite(result.kg) && result.kg > 0 && result.kg < floorW) {
          // CLUSTER 2 (cycle-10, dp/ladderReconcile.js): roundToStep(floorW) is NEAREST,
          // so on a COARSE barbell PLATE grid it snaps the proven load DOWN below the floor
          // it protects (squat 105 → 100, Barbell Row 115 → 110). When gated, reconcileFloorUp
          // bumps to the nearest real rung >= the RAW demonstrated load — but ONLY for a
          // barbell PLATE-loaded lift (barbell_heavy / barbell_plates), where ANY plate combo
          // is achievable so the off-grid proven load is genuine and the GRID craters it. A
          // fixed-rack DUMBBELL (17.5/20) or a pin STACK has discrete rungs that ARE the
          // physical reality, so an off-rung log (18 kg DB) is a mis-log → snap DOWN, no bump.
          // OFF → the legacy nearest snap (byte-identical). The retag block below builds the
          // note from the resolved kg.
          const snappedFloor = this.roundToStep(floorW, ex);
          const equipType = getEquipmentType(ex);
          result.kg = floorAfterHard(this, ex, isEnabled('dp_ladder_snap_reconcile_v1')
            ? reconcileFloorUp({
              snappedFloor,
              rawDemoW: this._demonstratedWorkingW(ex, rng[0] ?? 8),
              plateLoaded: equipType === 'barbell_heavy' || equipType === 'barbell_plates',
              ex, roundToStep: (k, e) => this.roundToStep(k, e), getNextWeight,
            })
            : snappedFloor, result, rng, { next: getNextWeight, prev: getPrevWeight, upLabel: '🟢 Crestem greutatea' }); // dp_hard_no_raise_v1
          // Re-tag a down-ratchet status as a floor HOLD so the note matches the kg
          // (EASE BACK / SCALE BACK can no longer claim to lighten below proven kg).
          if (result.status === 'EASE BACK' || result.status === 'SCALE BACK') {
            result.status = 'ON TARGET';
            result.statusColor = 'var(--green)';
            result.statusLabel = '🟢 La nivelul tau';
            result.progressionNote = `Ramanem la ${result.kg} kg · nivelul pe care l-ai demonstrat deja.`;
          } else if (result.status === 'CATCH UP') {
            // The floor lifted the catch-up step to the demonstrated load: the note names the final kg.
            result.progressionNote = this._climbNote(ex, result.kg);
          } else if (
            isEnabled('dp_cap_after_calib_v1')
            && cappedAtKg > 0
            && result.kg > cappedAtKg
          ) {
            // CAP/CAP REPS/PEAK rec whose "Revenim la {cap}" note the PR-floor just
            // CONTRADICTED by lifting kg to a GENUINELY-DEMONSTRATED load above the cap
            // (the real Y Raise 25-vs-18 / Cable Curl 54-vs-35 cases — _demoWorkingW
            // already excludes failed/short ego sets, so only a load the user truly
            // owned at target reps reaches here). Demonstrated strength IS allowed above
            // a defensive cap (design), but the stale cap note/status now LIES. Re-tag to
            // an honest "proven load" so the note matches the prescribed kg. OFF →
            // byte-identical (pinned OFF in fp + calibration-sim); the safety cap on a
            // non-demonstrated ego-load (floorW<=cap → no lift) is untouched.
            result.status = 'ON TARGET';
            result.statusColor = 'var(--green)';
            result.statusLabel = '🟢 La nivelul tau';
            result.progressionNote = `${result.kg} kg · nivelul pe care l-ai demonstrat deja, peste plafonul implicit.`;
          }
        }
      }

      // ── CLUSTER 1 (cycle-10, dp/ladderReconcile.js) ───────────────────────────
      // _recommendRaw picks the next/prev rung on the GENERIC ladder + bakes the note
      // from it; recommend() then snaps result.kg onto the REAL stack. When the ladders
      // disagree, a down-step can re-snap UP onto the load the user just did (Cable Row
      // 42→generic 40→real 42, note still "coboram la 40") and an up-step can re-snap
      // back DOWN onto lastW. reconcileLadderStep lands on a real rung that actually
      // MOVED + regenerates the note so weight + words agree. Runs AFTER the PR-floor +
      // gated on a genuine lastW (no return-deload). OFF → byte-identical. The floor it
      // honors is the RAW demonstrated load (a load truly owned), NOT the e1RM estimate.
      if (isEnabled('dp_ladder_snap_reconcile_v1') && result && result.kg > 0
          && this._returnDeload(ex, nowMs) == null) {
        const lastW = this.getState(ex).lastW || 0;
        if (lastW > 0) {
          const phO = /** @type {string} */ (DB.get('phase-override')) || 'AUTO';
          const rMinFloor = (this.getPhaseAwareRepRange(ex, this._isInCut(phO, nowMs, energyPhase))[0]) ?? 8;
          const dec = reconcileLadderStep({
            status: result.status, kg: result.kg, repsTarget: result.repsTarget,
            progressionStage: result.progressionStage,
            lastW, ex, rMinFloor,
            rawFloor: this._demonstratedWorkingW(ex, rMinFloor),
            effectiveMaxKg: this._effectiveMaxKg(ex, result.repsTarget ?? 12),
            roundToStep: (k, e) => this.roundToStep(k, e), getPrevWeight, getNextWeight,
          });
          if (dec) {
            // Submodule decided kg/reps + a semantic noteKind; dp.js (unscanned by the
            // i18n leak harness, like every sibling note) composes the RO progressionNote
            // so weight + words never diverge.
            result.kg = dec.kg;
            result.repsTarget = dec.repsTarget;
            if (dec.noteKind === 'ease-down') {
              result.progressionNote = `A fost greu · coboram la ${result.kg} kg ca sa stapanesti miscarea.`;
            } else if (dec.noteKind === 'ease-hold-trim') {
              result.progressionNote = `A fost greu · ramanem la ${result.kg} kg dar tintim ${result.repsTarget} reps.`;
            } else if (dec.noteKind === 'climb-catchup') {
              result.progressionNote = this._climbNote(ex, result.kg);
            } else if (dec.noteKind === 'climb-up') {
              result.progressionNote = `Ai progresat → urcam la ${result.kg} kg.`;
            }
          }
        }
      }
    }
    return result;
  },

  // CUT decision — shared injectable-clock helper. `nowMs` DEFAULTS to the real
  // clock (Date.now), so production is byte-identical to the prior inline
  // `new Date() < TARGET_DATE`. Tests pass nowMs to pin the AUTO/target-date branch.
  /**
   * @param {string} phaseOverride 'CUT' | 'BULK' | 'AUTO' | ...
   * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
   * @returns {boolean}
   */
  _isInCut(phaseOverride, nowMs, energyPhase) {
    return inCutPhase(phaseOverride, nowMs == null ? clockNow() : nowMs, energyPhase);
  },

  /**
   * @param {string} ex
   * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
   */
  _recommendRaw(ex, nowMs, energyPhase, ageYears) {
    const state = this.getState(ex);
    const phaseOverride = /** @type {string | null} */ (DB.get('phase-override')) || 'AUTO';
    // F6c #37 — deficit-aware throttle on the NEW-max climb. The resolved energy
    // phase (passed read-only from the React boundary) gates a climb-rate damp +
    // a CUT plateau-reframe, behind dp_deficit_throttle_v1 (default OFF). When OFF
    // or no phase → factor 1.0 + reframe inert → byte-identical. Absent phase →
    // treated as MAINTENANCE (no throttle).
    const deficitThrottleOn = isEnabled('dp_deficit_throttle_v1') && typeof energyPhase === 'string';
    const climbFactor = deficitThrottleOn ? deficitClimbFactor(energyPhase) : 1;
    // F6c #35 — age-scaled tendon load-rate cap on the NEW-max climb step. The
    // CHRONOLOGICAL onboarding age (passed read-only from the React boundary) caps
    // the per-session load-increase fraction, behind dp_tendon_cap_v1 (default OFF).
    // When OFF or no age → cap 1.0 (no throttle) → byte-identical. Composed MIN-style
    // with gainDecay + the deficit factor at the climb site; never below the PR-floor.
    const tendonCapOn = isEnabled('dp_tendon_cap_v1');
    const tendonCap = tendonCapOn ? tendonLoadRateCap(ageYears) : 1;
    const isInCut = this._isInCut(phaseOverride, nowMs, energyPhase);
    const range = this.getPhaseAwareRepRange(ex, isInCut);
    const rMin = range[0] ?? 8;
    const rMax = range[1] ?? 12;
    // CAP: the flat hand-tuned MAX_KG, OR (dp_ceiling_v1 ON) the MAX of it and the
    // derived realistic ceiling (back-solved at the rep target). Never below the old
    // MAX_KG; gives unmapped lifts a finite ceiling instead of the 80kg default (F-1).
    const maxKg = this._effectiveMaxKg(ex, rMin);
    // (dead WEIGHT_CAP_STRATEGY read removed — the at-cap brake keys on maxKg only)

    // No history → start conservative
    if (!state.logs.length) {
      // FIX B (gym-log arc 2026-06-11): this INIT used a FLAT 20/10 — divorced
      // from every calibrated seed (Daniel's real Face Pull rec'd 9 in-workout
      // while the curated prior says ~14 and his real load is 27+). Use the
      // intelligence dp already owns: transfer from a related LOGGED lift first
      // (unit-aware), then the curated per-movement start table; the flat
      // default only as last resort. Clamped by the effective cap so an INIT
      // can never open above the plafond. Profile-scaled seeding (bodyweight/
      // sex) stays on the getSmartRecommendation path — no profile plumbing here.
      let baseDefault = COMPOUND_EX.includes(ex) ? 20 : 10;
      if (isEnabled('dp_transfer_coldstart_v1')) {
        const t = this.coldStartTransfer(ex, rMin + 1);
        if (t && t.kg > 0) baseDefault = t.kg;
      }
      if (baseDefault === (COMPOUND_EX.includes(ex) ? 20 : 10)) {
        const curated = suggestStartWeight(ex, 'beginner');
        if (Number.isFinite(curated) && curated > 0) baseDefault = curated;
      }
      if (maxKg && baseDefault > maxKg) baseDefault = maxKg;
      // Apply the learned per-session bucket bias to the STARTING estimate, then
      // snap to a real equipment value (the bare 20/10 floor is not on every
      // stack — e.g. pec_deck starts at 18). recommend()'s final gate snaps too,
      // but snapping here keeps progressionNote text and the returned kg aligned.
      const defaultKg = roundToEquipmentWeight(this._applySessionBias(ex, baseDefault, nowMs), ex);
      return {
        kg: defaultKg, repsTarget: rMin, rir: 3,
        status: 'INIT', statusColor: 'var(--text2)',
        statusLabel: '🟡 Pornim conservator',
        progressionNote: 'Greutate de pornire. O recalibram dupa primul set.',
        progressionStage: 0
      };
    }

    const { lastW, lastReps, lastRPE, isStagnant, atTopReps, extraSets, plateauW,
      consecutiveGreu, lastRepsBelowTarget, consecutiveEasyHit } = state;

    // C16-METRIC-KG-SPIRAL: a time/carry metric set logs reps:0 (completed hold, not a
    // failed short set) — gates the reps-only SCALE BACK below so the load never spirals.
    const isRepsMetric = getMetricType(ex) === 'reps';

    // ── #75 LOAD-TRANSITION WINDOW (dp_load_transition_v1, default OFF) ──────────
    // After a forced load change ≥10%, raw reps are misread: an UP-jump rep DROP is
    // e1RM continuity (NOT regression → suppress the ease-back); a DOWN move rep
    // SPIKE is the stimulus changing (NOT headroom → cap the upward rebound). The
    // descriptor is computed ONCE here and consumed at the ease-back + catch-up
    // sites below. Reason signals available inside dp.js: deload (_returnDeload) +
    // failed-reps/form (state.lastRepsBelowTarget). Pain (#64), equipment-swap +
    // manual user input are NOT plumbed into dp.js's recommend path today → they
    // DEFAULT conservative (spec §1 default) — a real product wiring of those
    // channels into opts is the BOUNDARY (never fabricated). OFF → never invoked →
    // byte-identical (the inert descriptor below keeps every site unchanged).
    const ltOn = isEnabled('dp_load_transition_v1');
    // #64 closes #75's deferred `pain` boundary: when dp_pain_memory_v1 is ON and
    // THIS exercise carries a durable pain pin (dp-pain-memory), the load-decrease
    // reason is `pain` → the OPEN-ENDED window (loadTransition stays active until the
    // pain memory clears). Flag OFF → false → byte-identical (#75's prior default).
    const painPinned = isEnabled('dp_pain_memory_v1') && isPinnedPainful(ex);
    /** @type {ReturnType<typeof deriveLoadTransition>} */
    const loadTransition = ltOn
      ? deriveLoadTransition({
          logs: state.logs, ...(isEnabled('dp_transition_sessions_v1') ? { sessionRows: this.getLogs(ex, 24), rMin: state.rMin } : {}),
          e1RMForSet: (w, reps, rpe) => this.e1RMForSet(w, reps, rpe, ex),
          reasonSignals: {
            // pain (#64, real, available behind dp_pain_memory_v1): a durable pain
            // pin on this exercise → reason=pain (highest priority, open-ended).
            painFlag: painPinned,
            // deload state (real, available): a return-deload window is active.
            deloadActive: this._returnDeload(ex, nowMs) != null,
            // failed-reps / too-hard (real, available): the last hard set's reps
            // collapsed below the floor.
            failedReps: !!lastRepsBelowTarget,
            // equipment / manual: NOT available in dp.js today → omitted →
            // deriveDecreaseReason defaults conservative (unknown) when nothing
            // higher-priority fires. BOUNDARY: wire opts.equipmentSwap/manualReason
            // from the React boundary to activate those branches.
          },
          // #64 the open-ended pain window stays active while the pin is held; it
          // clears only when the user clears the pin (painPinned → false).
          painStillFlagged: painPinned,
        })
      : { transition_active: false, direction: null, reason: null, load_change_pct: 0,
          suppress_regression: false, cap_rebound: false, window: 0, exposuresInWindow: 0, asked: false };

    // ── SCALE BACK: ≤50% of minimum reps → drop one step on equipment list (reps-only)
    if (isRepsMetric && lastReps < Math.ceil(rMin * 0.5)) {
      const prevKg = getPrevWeight(lastW, ex);
      return {
        kg: prevKg, repsTarget: rMin, rir: 3,
        status: 'SCALE BACK', statusColor: 'var(--accent2)',
        statusLabel: '🟡 Scadem un pas',
        progressionNote: `${lastW} kg → ${prevKg} kg · Nu am ajuns la intervalul de reps minim.`,
        progressionStage: 1
      };
    }

    // ── CAP CHECK: at or above max sensible weight for this exercise
    if (maxKg && lastW >= maxKg) {
      // OVER the cap (gym-log arc 2026-06-11, Daniel's real Y Raise: logged 25
      // manually vs cap 18): the brake used to HOLD lastW, ENTRENCHING the
      // ego-load forever — once past the plafond it never pulled back. Clamp to
      // the cap with an honest note instead.
      if (lastW > maxKg) {
        return {
          kg: maxKg, repsTarget: rMax, rir: 2,
          status: 'CAP',
          statusColor: 'var(--accent)',
          statusLabel: '🟡 Peste plafon',
          progressionNote: `${lastW} kg e peste plafonul sigur (${maxKg} kg) pe acest exercitiu. Revenim la ${maxKg} kg.`,
          progressionStage: 1
        };
      }
      // Weight is the progression lever — but we are capped, so fill reps to the
      // TOP of the hypertrophy range and stop there. Never escalate a (often
      // heavy/compound) lift to 20+ reps: once at rMax at the cap we maintain and
      // focus on execution, we do NOT keep stacking reps (the old rMax+4 ceiling
      // prescribed e.g. a capped Leg Press at 16-24 reps).
      const targetReps = Math.min(rMax, lastReps + 1); // stay within the range
      if (lastReps >= rMax) {
        // At both weight cap AND the top of the rep range → maintain, focus on
        // technique/feel.
        return {
          kg: lastW, repsTarget: rMax, rir: 2,
          status: 'PEAK',
          statusColor: 'var(--purple)',
          statusLabel: '🟢 La varf',
          progressionNote: `${lastW} kg este plafonul pe acest exercitiu. Focus pe o executie impecabila.`,
          progressionStage: 1
        };
      }
      return {
        kg: lastW, repsTarget: targetReps, rir: 2,
        status: 'CAP REPS',
        statusColor: 'var(--accent)',
        statusLabel: '🟢 Crestem reps',
        progressionNote: `Suntem la plafonul de greutate (${maxKg} kg). Astazi urcam la ${targetReps} reps.`,
        progressionStage: 1
      };
    }

    // ── FIND-YOUR-WEIGHT fast climb (Daniel decision #6, part b) — ALL phases ───
    // The defect (hardened sim): a coach-follower seeds an under-low cold start and
    // climbs only ONE rep-ladder step per session → ~30 sessions to reach their real
    // working weight. When the current load sits well BELOW the user's demonstrated
    // working capacity (heaviest load completed at target reps) AND the last set was
    // NOT hard (usor/potrivit) while HITTING the reps, jump in BIG steps toward the
    // demonstrated load — this is CATCHING UP to what they already own, not chasing
    // a new max, so it runs in every phase (a cut user still trains at their real
    // weight, not 40 kg). Composes with the ease-back gate: it only fires on a non-
    // hard, reps-hit set, so a hard-but-hit set HOLDS and a distress set EASES (both
    // handled below) — the climb never fights the ease-back. Skipped during an
    // active return-deload window (the comeback intentionally starts light).
    const demoW = this._demoWorkingW(ex, rMin);
    const lastNotHard = lastRPE < 8.5;
    const hitRepsNow = lastReps >= rMin || (!isInCut && easyHit(lastReps, lastRPE, rMin)); // a cut never climbs on reserve
    const rdActive = this._returnDeload(ex, nowMs) != null;
    // TWO catch-up triggers:
    //   • belowDemo — the rec sits below a HEAVIER load the user already logged at
    //     target reps (e.g. an override-up user, or a re-seeded cold start). Climb
    //     toward that demonstrated load (never past it).
    //   • easyRun — a coach-FOLLOWER who logs AT the under-seeded rec never produces
    //     a higher demoW, so a sustained easy-at-target run (consecutiveEasyHit>=2)
    //     is the "too light" signal. Climb a big step even with no heavier log; the
    //     EASE-BACK / hard set still gates it (lastNotHard + hitRepsNow required).
    const belowDemo = demoW > 0 && lastW < demoW * 0.97;
    // easyRun fires only on USOR (lastRPE<=6.5), not potrivit: at the user's true
    // working weight the rating is potrivit, which must STOP the climb — climbing on
    // potrivit would overshoot true capacity. usor = genuine headroom, climb.
    // Runs in (almost) all phases — part b is catch-up to the user's REAL working
    // weight, not a new max: an usor rating proves the load is below true capacity,
    // and the climb self-stops the moment the rating becomes potrivit (true working
    // weight). EXPLICIT CUT restraint (part c): in a deliberate deficit we do NOT
    // chase a new max above what the user has already demonstrated (demoW), so the
    // pure easy-run climb is suppressed there once at/above demoW — the EASY-branch
    // MAINTAIN then holds. (AUTO's date-based cut is NOT a deliberate deficit and
    // still climbs to find the real weight; belowDemo always runs, all phases.)
    // CUT new-max restraint references the PROVEN raw load (not the e1RM-estimated
    // demoW): with dp_e1rm_v1 ON, demoW can sit above the proven load, so comparing
    // lastW to demoW would MISS the restraint and let a deficit user chase a new max
    // the estimate implies. Once at/above the PROVEN demonstrated load in an explicit
    // cut, do not chase a new PR (under-fuelled). OFF, proven == demoW → byte-safe.
    const provenCutW = this._demonstratedWorkingW(ex, rMin);
    // dp_cut_restraint_energy_v1: the resolved energy phase counts as a deliberate deficit too.
    const explicitCutAtCap = (explicitCut(phaseOverride, energyPhase) || (isEnabled('dp_cut_restraint_energy_v1') && deficitThrottleOn && energyPhase === 'CUT'))
      && ((demoW > 0 && lastW >= demoW) || (provenCutW > 0 && lastW >= provenCutW));
    const easyRun = consecutiveEasyHit >= 2 && lastRPE <= 6.5 && !explicitCutAtCap;
    // A belowDemo that is only an e1RM ESTIMATE above the proven load (no heavier RAW
    // log) is a NEW-max find-your-weight push — suppress it in an explicit cut at/above
    // the proven load (no chasing PRs under-fuelled); a REAL catch-up to a heavier
    // logged load (provenCutW > lastW) still runs. OFF, proven == demoW so belowDemo
    // cannot fire at/above proven → byte-identical.
    const belowDemoActive = belowDemo && !(explicitCutAtCap && !(provenCutW > lastW));
    if (!rdActive && lastNotHard && hitRepsNow && (belowDemoActive || easyRun)) {
      // Big jump toward the user's real working weight. When a heavier demoW exists
      // we jump STRAIGHT to it (capped there — never overshoot a proven load). On the
      // pure easy-run signal (no heavier log) the step is +20%, growing with the run
      // length (a long sustained-usor run = very under-seeded → climb faster) so a
      // follower reaches their working weight in ~2-3 sessions, not ~30. Snap to a
      // real equipment step; guarantee at least one step of progress on a coarse
      // stack. Bounded by the exercise MAX_KG below.
      let stepFrac = 0.20 + 0.10 * easyRunGrowth(this.getLogs(ex, 24), rMin, consecutiveEasyHit);
      // A climb is a NEW-MAX push (not a catch-up to an already-OWNED load) unless a
      // genuinely heavier RAW load was logged. With dp_e1rm_v1 ON, belowDemo can fire
      // from an e1RM ESTIMATE a notch above an usor working load (no heavier log) —
      // that is still a new-max find-your-weight push and MUST ride the diminishing-
      // returns / deficit / tendon dampers below, or the follower's big step overshoots
      // its true capacity and saw-tooths. provenCatchUp gates the no-throttle exemption
      // to ONLY a real heavier logged load. OFF, provenW == demoW so this is byte-safe.
      const provenW = provenCutW;
      const provenCatchUp = belowDemo && provenW > lastW;
      // DIMINISHING RETURNS (dp_ceiling_v1 ON): a NEW-max push is chasing capacity, so
      // its step decays toward 0 as the current e1RM approaches the realistic ceiling
      // — the climb cannot blow past genetic reality and slows long before it. A real
      // catch-up to an already-OWNED load is NOT throttled. OFF → stepFrac unchanged.
      if (!provenCatchUp && isEnabled('dp_ceiling_v1')) {
        const curE1RM = this.e1RMForSet(lastW, lastReps, lastRPE, ex); // ex → #3/F bias (flag-gated)
        const bw = this._currentBodyweightKg();
        const ceilE1RM = bw > 0 ? ceilingE1RM(ex, bw, this._sex, this._trainingAge(ex)) : 0;
        if (curE1RM != null && ceilE1RM > 0) {
          stepFrac *= gainDecay(curE1RM, ceilE1RM);
        }
      }
      // F6c #37 — deficit throttle: a PURE easy-run push chases a NEW max, so in a
      // CUT we DAMP its step (composed MIN-style with gainDecay above). The belowDemo
      // catch-up to an already-OWNED load is NEVER throttled (capacity must not be
      // crater-blocked). climbFactor is 1.0 when the flag is OFF / phase != CUT →
      // stepFrac unchanged (byte-identical).
      if (!provenCatchUp && climbFactor < 1) {
        stepFrac *= climbFactor;
      }
      // F6c #35 — tendon load-rate cap: an older lifter's connective tissue adapts
      // slower than muscle, so CAP the per-session load-increase fraction (compose
      // MIN-style: the smaller of the muscular step and the tendon-safe step). Only
      // the NEW-max push (!belowDemo) is capped — the belowDemo catch-up to an
      // already-OWNED load is never throttled (capacity must not be crater-blocked).
      // tendonCap is 1.0 when the flag is OFF / age absent → stepFrac unchanged
      // (byte-identical).
      if (!provenCatchUp && tendonCap < 1) {
        stepFrac = Math.min(stepFrac, tendonCap);
      }
      // #75 — DOWN-move rebound cap: right after a forced load DROP (≥10%), the rep
      // SPIKE is the stimulus changing, NOT new headroom. Do NOT auto-jump back up
      // in big steps — cap the upward correction to the MINIMUM increment (one
      // equipment step) until 2 clean exposures clear the window. loadTransition
      // .cap_rebound is only true inside a DOWN window (flag ON); OFF → false →
      // byte-identical. The PR-floor catch-up (belowDemo to an already-OWNED load)
      // is exempt — returning to a proven load is not chasing a new max.
      if (loadTransition.cap_rebound && !belowDemo) {
        const oneStep = getNextWeight(lastW, ex);
        const cappedKg = oneStep > lastW ? oneStep : lastW;
        if (cappedKg > lastW) {
          return {
            kg: cappedKg, repsTarget: rMin, rir: 3,
            status: 'CATCH UP',
            statusColor: 'var(--green)',
            statusLabel: '🟢 Urcam un pas',
            progressionNote: `Dupa o greutate mai mica, urcam controlat la ${cappedKg} kg.`,
            progressionStage: 1
          };
        }
        // No higher step available → hold (do not climb past the just-reduced load).
        return {
          kg: lastW, repsTarget: Math.min(rMax, Math.max(lastReps, rMin)), rir: 2,
          status: 'MAINTAIN',
          statusColor: 'var(--accent)',
          statusLabel: '🟡 Mentinem',
          progressionNote: `Ramanem la ${lastW} kg cat ne stabilizam dupa schimbarea de greutate.`,
          progressionStage: 0
        };
      }
      // Three climb shapes (most→least restrained):
      //   • provenCatchUp — a REAL heavier RAW logged load exists → jump to it (demoW),
      //     capped at the proven load (never overshoot what was actually lifted).
      //   • easyRun — a SUSTAINED-usor follower (no heavier log) → the find-your-weight
      //     BIG step toward true capacity (ceiling-damped above), so they treble up in
      //     2-3 sessions instead of stalling. This is the only NEW-max push.
      //   • belowDemo-only — dp_e1rm_v1 lifted demoW a notch above the working load
      //     from a single high-rep / easy set (no sustained run, no heavier log) → a
      //     MODEST catch-up to the e1RM estimate (demoW), NOT a big step. This keeps a
      //     normal top-reps history a one-step climb (the rich STAGNANT/TECHNIQUE/etc.
      //     branches below stay reachable) instead of collapsing into an over-jump.
      // OFF, demoW == proven == lastW so belowDemo is false → byte-identical.
      const bigStep = lastW * (1 + stepFrac);
      const ceiling = easyRun && !provenCatchUp ? bigStep : demoW;
      let climbKg = this.roundToStep(ceiling, ex);
      // Never overshoot the catch-up target (proven load for a real catch-up, else the
      // e1RM demoW estimate): roundToStep is nearest, so a target between two coarse
      // rungs can snap UP past it (e.g. demoW 60.3 on a 55/60/65 stack must not snap to
      // 65). Floor back to the rung at-or-below the target. The easyRun big step is
      // exempt (it is deliberately chasing the next rung up toward true capacity).
      if (!easyRun || provenCatchUp) {
        const capW = provenCatchUp ? provenW : demoW;
        if (capW > 0 && climbKg > capW) {
          const down = getPrevWeight(climbKg, ex);
          if (down < climbKg && down >= lastW) climbKg = down;
        }
      }
      if (climbKg <= lastW) climbKg = provenCatchUp ? Math.min(provenW, getNextWeight(lastW, ex)) : getNextWeight(lastW, ex);
      if (climbKg > lastW) {
        // Respect the exercise cap (never climb past a defensive MAX_KG).
        if (maxKg && climbKg > maxKg) climbKg = roundToEquipmentWeight(maxKg, ex);
        if (climbKg > lastW) {
          return {
            kg: climbKg, repsTarget: rMin, rir: 3,
            status: 'CATCH UP',
            statusColor: 'var(--green)',
            statusLabel: '🟢 Urcam la nivelul tau',
            progressionNote: this._climbNote(ex, climbKg),
            progressionStage: 2
          };
        }
      }
    }

    // ── RATING-DRIVEN PROGRESSION (Daniel bug 2026-06-04) ───────────────────────
    // The coach must VISIBLY respond to the last set's rating from session 1 — not
    // wait for 3 sessions at rMax before moving. The per-set rating (usor/potrivit/
    // greu) reaches us as lastRPE (greu≈10, potrivit≈7.5, usor≈6.5). One step max
    // per session — never a multi-step jump. EASY steps up decisively (rep target
    // +1, or weight +1 stack step + reset to rMin when already at the top); HARD
    // holds the weight and never increases; MEDIUM does modest standard filling.
    const atTop = lastReps >= rMax;

    // HARD (greu) → ease the cross-session load — but ONLY on a SUSTAINED hard
    // signal, never a single greu at target (Gigel sim 2026-06-06, Target 2).
    // Threshold calibrated to the REAL per-set rating→RPE scale (workoutStore
    // RATING_TO_RPE: usor=6.5 / potrivit=7.5 / greu=8.5). The coarse rating never
    // produces 9, so the gate is >= 8.5.
    //
    // EASE-BACK requires EITHER:
    //   (a) genuine distress — the last hard set's reps collapsed below rMin
    //       (a failed/overload set), OR
    //   (b) 2+ CONSECUTIVE greu sessions WHILE not hitting the rep target
    //       (a sustained too-heavy trend the user cannot work through).
    // A SINGLE greu at/near target reps is normal working intensity for a strong
    // or override-up user; and EVEN a sustained greu run is PRODUCTIVE overload as
    // long as the user keeps completing the prescribed reps (greu-at-capacity =
    // capacity signal, NOT overload — the override-up suppressor). Easing either
    // case demotes the load they just demonstrated and drives the saw-tooth. Both
    // fall through to standard double-progression (HOLD weight, MEDIUM path).
    const hitTargetReps = lastReps >= (rMin ?? 8);
    // C16-METRIC-EASEBACK-SPIRAL: a metric set logs reps:0, so reps:0 < rMin makes
    // BOTH lastRepsBelowTarget AND !hitTargetReps spuriously true → sustainedHard fires
    // on ANY single greu → EASE-BACK craters a held load one step/session (~42% over 5
    // holds). For a metric the reps-shortfall is a phantom; ease only on a SUSTAINED
    // signal (2+ consecutive greu). reps exercises unchanged (cycle-16 gated the SCALE-
    // BACK door; this is the second door).
    const sustainedHard = isRepsMetric
      ? lastRepsBelowTarget || (consecutiveGreu >= 2 && !hitTargetReps)
      : consecutiveGreu >= 2;
    // #75 — SUPPRESS the ease-back when an UP-jump's rep drop is e1RM continuity,
    // not regression (8kg×20 ≈ 10kg×12). loadTransition.suppress_regression is only
    // true inside an UP window WITH e1RM continuity (flag ON); OFF → always false →
    // byte-identical. A genuine over-heavy jump (e1RM dropped past tolerance) leaves
    // suppress_regression false, so the ease-back still fires.
    if (lastRPE >= 8.5 && sustainedHard && !loadTransition.suppress_regression) {
      const easedKg = getPrevWeight(lastW, ex);
      const targetReps = Math.max(rMin, Math.min(lastReps, rMax));
      if (easedKg < lastW) {
        // The rating said too heavy → the coach actually LIGHTENS the load. It used
        // to HOLD at lastW, which contradicted the "too heavy" label and ignored how
        // the set felt: the user lifts a weight, rates it hard, and is handed the
        // exact same weight again (Daniel/Gigel P0 2026-06-05 — "il doare in cur de
        // ce simt eu"). One equipment step down; paired with EASY stepping back up,
        // the coach auto-regulates around the user's true working weight instead of
        // re-prescribing a load they just struggled with.
        return {
          kg: easedKg, repsTarget: targetReps, rir: 2,
          status: 'EASE BACK',
          statusColor: 'var(--accent2)',
          statusLabel: '🟡 Usuram putin',
          progressionNote: `A fost greu · coboram la ${easedKg} kg ca sa stapanesti miscarea.`,
          progressionStage: 1
        };
      }
      // Already at the equipment floor → cannot lighten the load; trim the rep
      // target instead so the next session is still genuinely easier than this one.
      const trimmedReps = Math.max(rMin, lastReps - 1);
      return {
        kg: lastW, repsTarget: trimmedReps, rir: 2,
        status: 'EASE BACK',
        statusColor: 'var(--accent2)',
        statusLabel: '🟡 Usuram putin',
        progressionNote: `A fost greu · ramanem la ${lastW} kg dar tintim ${trimmedReps} reps.`,
        progressionStage: 1
      };
    }

    // ── PHASE-AWARE push ABOVE established capacity (decision #6, part c) ────────
    // Past the user's demonstrated working weight we are chasing a NEW max, not
    // catching up — so the phase governs how hard we push:
    //   • STRENGTH: aggressive — drive the WEIGHT up on an easy set even before the
    //     rep range is filled (chase strength). BULK/surplus keeps the standard
    //     rep-then-weight double progression (it already drives load up steadily; the
    //     weight-first-on-easy behavior is reserved for an explicit STRENGTH block).
    //   • CUT / deficit: RESTRAINED — once at/above the established working weight
    //     do NOT chase a new PR; hold and maintain (no aggressive new-max climbing
    //     while under-fuelled). Catch-up (part b) already ran above, so the user is
    //     at their real weight, not 40 kg — this only caps the climb PAST it.
    //   • MAINTENANCE / BULK / AUTO: normal double progression (untouched).
    const isStrengthPhase = phaseOverride === 'STRENGTH';
    // The CUT new-max restraint is "at/above the DEMONSTRATED load". Reference the
    // PROVEN raw working load (heaviest logged at target reps), not the e1RM-estimated
    // demoW which can sit above it — comparing to the estimate would let a deficit user
    // chase a new max. OFF, proven == demoW → byte-identical.
    const aboveEstablished = provenCutW > 0 ? lastW >= provenCutW : (demoW > 0 && lastW >= demoW);

    // EASY (usor / lastRPE <= 6.5) → DECISIVE forward step THIS session.
    if (lastRPE <= 6.5) {
      // CUT restraint: in an EXPLICIT deficit, at/above the established working
      // weight → do NOT chase a new max. Hold the load, maintain. Gated on explicit
      // 'CUT' (not AUTO's date-based cut) so the normal AUTO double-progression
      // (easy → +1 rep) is unchanged for the default user.
      if (phaseOverride === 'CUT' && aboveEstablished) {
        return {
          kg: lastW, repsTarget: Math.min(rMax, Math.max(lastReps, rMin)), rir: 2,
          status: 'MAINTAIN',
          statusColor: 'var(--accent)',
          statusLabel: '🟡 Mentinem in definire',
          progressionNote: `In definire mentinem ${lastW} kg la nivelul tau · nu fortam un PR nou acum.`,
          progressionStage: 0
        };
      }
      // C16-METRIC-CLIMB: a metric set logs reps:0, so atTop is NEVER true → the EASY
      // path below always hits the rep-bump (no-op for a metric) and the getNextWeight
      // weight-climb door is unreachable → an easy metric load is FROZEN. Climb the
      // WEIGHT one equipment step (cap-respected); a bodyweight metric (lastW=0) snaps
      // back and falls through to HOLD below.
      if (!isRepsMetric) {
        const metricKg = getNextWeight(lastW, ex);
        if (metricKg > lastW && !(maxKg && metricKg > maxKg)) {
          return {
            kg: metricKg, repsTarget: rMin, rir: 3,
            status: 'INCREASE',
            statusColor: 'var(--green)',
            statusLabel: '🟢 Crestem greutatea',
            progressionNote: `Usor data trecuta → urcam la ${metricKg} kg.`,
            progressionStage: 2
          };
        }
      }
      if (!atTop) {
        // STRENGTH phase: aggressive — drive the WEIGHT up on an easy set even
        // before the rep range is filled (chase strength), as long as a real step
        // exists. Other phases raise the rep target by +1 toward rMax (standard).
        if (isStrengthPhase) {
          const strKg = getNextWeight(lastW, ex);
          if (strKg > lastW && !(maxKg && strKg > maxKg)) {
            return {
              kg: strKg, repsTarget: rMin, rir: 3,
              status: 'INCREASE',
              statusColor: 'var(--green)',
              statusLabel: '🟢 Crestem greutatea',
              progressionNote: `Faza de forta · usor → urcam la ${strKg} kg.`,
              progressionStage: 2
            };
          }
        }
        // Below the top of the range → raise the rep TARGET by +1 (toward rMax).
        const targetReps = Math.min(rMax, lastReps + 1);
        return {
          kg: lastW, repsTarget: targetReps, rir: 2,
          status: 'INCREASE',
          statusColor: 'var(--green)',
          statusLabel: '🟢 Crestem reps',
          progressionNote: `Usor data trecuta → urcam la ${targetReps} reps.`,
          progressionStage: 1
        };
      }
      // Already at the top of the range → next equipment stack step + reset to rMin.
      const newKg = getNextWeight(lastW, ex);
      if (newKg > lastW) {
        return {
          kg: newKg, repsTarget: rMin, rir: 3,
          status: 'INCREASE',
          statusColor: 'var(--green)',
          statusLabel: '🟢 Crestem greutatea',
          progressionNote: `Ai atins varful de reps → urcam la ${newKg} kg, revenim la ${rMin} reps.`,
          progressionStage: 2
        };
      }
      // No higher stack step available (snaps back to same) → hold, focus quality.
      return {
        kg: lastW, repsTarget: rMax, rir: 2,
        status: 'ON TARGET',
        statusColor: 'var(--green)',
        statusLabel: '🟢 In tinta',
        progressionNote: `Esti la varful echipamentului · mentinem ${lastW} kg × ${rMax} reps.`,
        progressionStage: 0
      };
    }

    // MEDIUM (potrivit / ~7.5) → modest STANDARD double progression. Below the top
    // of the range, fill it with +1 rep. The WEIGHT increase still waits for the
    // range to be genuinely filled (atTopReps = consistently at rMax) — this is the
    // classic double-progression gate and it PRESERVES the stagnation/+set rescue
    // for a manageable-but-stuck lift. (EASY above already escapes this gate and
    // bumps weight the moment a single top-range set feels easy — that is the
    // decisive responsiveness the medium rating intentionally does not get.)
    if (!atTop) {
      const targetReps = Math.min(rMax, lastReps + 1);
      return {
        kg: lastW, repsTarget: targetReps, rir: 2,
        status: 'CONSOLIDATE',
        statusColor: 'var(--accent)',
        statusLabel: '🟡 Consolidam reps',
        progressionNote: `Ultima data: ${lastW} kg × ${lastReps} reps · tintim ${targetReps} astazi.`,
        progressionStage: 1
      };
    }
    if (atTopReps) {
      const newKg = getNextWeight(lastW, ex);
      if (newKg > lastW) {
        return {
          kg: newKg, repsTarget: rMin, rir: 3,
          status: 'INCREASE',
          statusColor: 'var(--green)',
          statusLabel: '🟢 Crestem greutatea',
          progressionNote: `${lastW} kg → ${newKg} kg · revenim la ${rMin} reps.`,
          progressionStage: 2
        };
      }
    }

    // F6c #37 — CUT plateau-reframe: in a deliberate deficit, merely HOLDING the
    // demonstrated weight is the SUCCESS path (retention), NOT a stagnation problem.
    // Suppress the +SET escalation (which adds fatigue the user can't recover from
    // under-fuelled) and reframe as MAINTAIN — mirroring the Stage-4 CUT branch
    // below + D109. Gated on dp_deficit_throttle_v1 + energyPhase==='CUT' (default
    // OFF → this block is skipped, the legacy +SET runs → byte-identical). No
    // ex-extra-sets write here (the hold is not a stagnation escalation).
    if (isStagnant && deficitThrottleOn && energyPhase === 'CUT') {
      return {
        kg: lastW, repsTarget: rMax, rir: 2,
        status: 'MAINTAIN',
        statusColor: 'var(--accent)',
        statusLabel: '🟡 Mentinem in definire',
        progressionNote: `In definire mentii ${lastW} kg la nivelul tau · pastrarea fortei e succesul acum.`,
        progressionStage: 0
      };
    }

    // Stage 3: STAGNATION — add 1 set (max once)
    if (isStagnant && typeof extraSets === 'number' && extraSets === 0) {
      offerPlateauSet(ex, plateauW);
      return {
        kg: lastW, repsTarget: rMax, rir: 2,
        status: 'STAGNANT +SET',
        statusColor: 'var(--accent2)',
        statusLabel: '🟡 Plus un set azi',
        progressionNote: `Greutate constanta 3 sesiuni · Astazi adaugam 1 set`,
        progressionStage: 3
      };
    }

    // Stage 4: TECHNIQUE — drop set (max 1/workout, already tracked)
    if (isStagnant && typeof extraSets === 'number' && extraSets >= 1) {
      // Drop set nu in CUT — in deficit mentii greutatea, straight sets cu executie perfecta
      const phaseOverride = /** @type {string | null} */ (DB.get('phase-override')) || 'AUTO';
      const isInCut = this._isInCut(phaseOverride, nowMs, energyPhase);
      if (isInCut) {
        return {
          kg: lastW, repsTarget: rMax, rir: 2,
          status: 'MAINTAIN',
          statusColor: 'var(--accent)',
          statusLabel: '🟡 Consolidare in definire',
          progressionNote: `Stagnare 3 sesiuni la ${lastW} kg · In definire prioritizam calitatea, nu greutatea`,
          progressionStage: 3
        };
      }
      return {
        kg: lastW, repsTarget: rMax, rir: 1,
        status: 'TECHNIQUE',
        statusColor: 'var(--purple)',
        statusLabel: '🟡 Drop set la final',
        progressionNote: `Stagnare lunga · Drop set pe ultimul: −30% greutate pentru a sparge platoul`,
        progressionStage: 4,
        technique: 'DROP SET'
      };
    }

    // Default: maintain
    return {
      kg: lastW, repsTarget: Math.min(rMax, lastReps + 1), rir: 2,
      status: 'ON TARGET',
      statusColor: 'var(--green)',
      statusLabel: '🟢 In tinta',
      progressionNote: `Ultima: ${lastW} kg × ${lastReps} reps`,
      progressionStage: 0
    };
  }, // end _recommendRaw

  // ── In-session RESPONSIVE autoregulation (per-set) ──────────────────────────
  // Daniel bug 2026-05-30: the old version only moved WEIGHT and only when the
  // last TWO RPEs were both ≥10 (or both ≤6.5 + reps maxed) — so a single "greu"
  // did nothing, "potrivit" never adapted, and the rep target stayed a static
  // 4×10 "all the way, nu conteaza ca sunt exhausted". This rewrite reacts to
  // EACH logged set from THREE signals:
  //   (a) the rating (greu/potrivit/usor → RPE),
  //   (b) the ACTUAL logged load+reps vs the recommended target (deviation),
  //   (c) accumulated fatigue (set position — later sets allow a small taper).
  // PHASE-AWARE: STRENGTH autoregulates WEIGHT; MASA/hypertrophy (BULK/CUT/AUTO)
  // autoregulates REPS (hold weight); MAINTENANCE is mild. The over-/under-
  // performance signal is persisted via the normal log history (the next session's
  // getState reads it) so a too-low recommendation lifts the NEXT session too —
  // we never fabricate, we just feed the existing DP progression.
  //
  // This is the POST-confirm learning layer. It does NOT replace the AaFriction
  // over-recommendation SAFETY guard (which still asks "sure?" on an unsafe jump
  // BEFORE the set), nor the kcal floors, nor the never-fabricate DP invariants.
  /**
   * @param {string} ex
   * @param {number[]} recentRPEs RPE per logged set (last = most recent).
   * @param {number[]} recentReps reps per logged set (last = most recent).
   * @param {{ recKg?: number, recReps?: number, loggedKg?: number, setIdx?: number, nowMs?: number, userConfirmed?: boolean, wasManualOverride?: boolean, planReps?: number, energyPhase?: string | null } | number} [opts]
   *   Optional context: recKg/recReps = what was RECOMMENDED for the set just
   *   logged; loggedKg = the load the user ACTUALLY logged for that set (defaults
   *   to the DP history lastW when omitted); setIdx = 0-based position of the NEXT
   *   set (fatigue); userConfirmed = the user explicitly confirmed a flagged
   *   fat-finger value (#5/A) so calibration may learn from it; planReps = dp/firstSet.js. A bare number = legacy `nowMs`.
   */
  checkInSessionAdjust(ex, recentRPEs, recentReps, opts) {
    const ctx = (typeof opts === 'number' || opts == null) ? { nowMs: opts } : opts;
    const nowMs = ctx.nowMs;
    const dpState = this.getState(ex);
    const inc = this.getIncrement(ex);
    const phOv = /** @type {string | null} */ (DB.get('phase-override')) || 'AUTO';
    const inCut = this._isInCut(phOv, nowMs, ctx.energyPhase);
    const range = this.getPhaseAwareRepRange(ex, inCut);
    const rMin = range[0] ?? 8;
    const rMax = range[1] ?? 12;
    if (isAssisted(ex)) return assistedNextSet(ex, { kg: Number(ctx.loggedKg) || dpState.lastW, reps: Number(recentReps?.at(-1)), rpe: Number(recentRPEs?.at(-1)) || 7.5, recKg: ctx.recKg, recReps: ctx.recReps, range }, t);
    // Need >=1 rated set. Weight steps below use getPrev/NextWeightGym (dp_gym_ladder_steps_v1) → eased/override snaps to a REAL gym rung (Cable Row 79 greu → 73).
    if (!recentRPEs || !recentRPEs.length) return { adjust: false };

    const lastRPE = /** @type {number} */ (recentRPEs[recentRPEs.length - 1]);
    const loggedReps = (recentReps && recentReps.length)
      ? /** @type {number} */ (recentReps[recentReps.length - 1]) : null;
    // The load the user ACTUALLY logged for the set just rated. Prefer the
    // explicit value from the caller (the UI's logged kg); fall back to the DP
    // history lastW only when not provided (legacy callers / engine-only tests).
    const loggedKg = (Number.isFinite(Number(ctx.loggedKg)) && Number(ctx.loggedKg) > 0)
      ? Number(ctx.loggedKg) : dpState.lastW;

    // Calibrate intra-session even on a FIRST-EVER session (Bug 4): the old gate
    // bailed whenever there was no prior DP history (!dpState.lastW), so a brand
    // new user's first session never adapted no matter how the sets went. We can
    // calibrate as soon as we have a real load to reason about THIS session —
    // either prior history (dpState.lastW) OR the load the user just logged.
    // Without either, there is genuinely nothing to recalibrate against.
    if (!dpState.lastW && !(Number.isFinite(loggedKg) && loggedKg > 0)) {
      return { adjust: false };
    }

    // Learn the per-session BUCKETED bias from this set so the STARTING
    // recommendation of subsequent exercises in the same bucket is calibrated
    // (load deviation + rating). Bucketed → a compound/large lift never biases a
    // biceps curl. Recorded once per rated set; reading happens in _recommendRaw.
    // _recordSessionBias self-guards on a valid recKg, so this is a no-op when
    // the caller did not pass a recommendation.
    if (Number.isFinite(loggedKg) && loggedKg > 0) {
      // #5/A anomaly guard (belt-and-suspenders): if the logged load is an
      // implausible fat-finger (×10 typo / past the physical ceiling) AND the user
      // did NOT explicitly confirm it (ctx.userConfirmed !== true), skip the
      // calibration + session-bias learning so a single outlier can never poison
      // the per-exercise factor / the session bucket — even if it lands in `logs`.
      // A CONFIRMED-real outlier (userConfirmed===true) flows through normally.
      const suspect = ctx.userConfirmed === true ? null : sanityCheckSet({
        ex, w: loggedKg, reps: loggedReps,
        lastLoggedW: dpState.lastW || null, ownLoads: ownLoadsForGuard(ex),
        maxKg: resolveMaxKg({ curated: /** @type {Record<string, number>} */ (this.MAX_KG)[ex], meta: getExerciseMetadata(ex), flagOn: isEnabled('dp_load_model_v1') }),
        bwKg: this._currentBodyweightKg(),
        sex: 'm',
      });
      // #6/B ego-jump cap (dp_ego_cap_v1, default OFF → byte-identical): a
      // USER-DRIVEN ego jump (logged ≫ rec) that was THEN too hard / short on reps
      // also down-weights this set's calibration so the inflated kg doesn't bake
      // into the per-exercise factor (the prescription cap itself is returned
      // below). Flag-off → egoJump is always false → identical legacy path.
      // A big jump rated EASY (usor, lastRPE <= 6.5) is demonstrated capacity, NOT
      // an ego jump — exempt it so the cap + "it got heavy" warning never fires on a
      // set the user rated easy. Flag OFF → wasEasy:false → byte-identical legacy.
      const egoCapEasyExempt = isEnabled('dp_ego_cap_easy_exempt_v1');
      const egoJump = isEnabled('dp_ego_cap_v1') && isEgoJump({
        recKg: Number(ctx.recKg), loggedKg, loggedReps, rMin, shownReps: isEnabled('dp_ego_cap_target_reps_v1') ? Number(ctx.recReps) : null,
        wasHard: lastRPE >= 9.5,
        wasEasy: egoCapEasyExempt && (lastRPE <= 6.5),
      });
      // #65 log-outlier detector (dp_log_outlier_v1, default OFF → never called →
      // byte-identical): a logged set whose RIR-corrected e1RM is > OUTLIER_Z σ above
      // the user's MATURE Kalman posterior mu is a likely over-log → EXCLUDE it from
      // calibration learning (same gate slot as the fat-finger suspect + ego jump),
      // KEEP it in logs, and record it to the reversible dp-log-quarantine ledger. A
      // user-CONFIRMED set (userConfirmed===true) bypasses (consistent with the
      // fat-finger confirm path). ON-but-Kalman-OFF → loadPosterior null → not-outlier
      // → degrades to fat-finger-only. The set's ts is already-quarantined → skip a
      // second ledger write (idempotent on re-render).
      let outlier = { isOutlier: false, z: null };
      if (ctx.userConfirmed !== true && isEnabled('dp_log_outlier_v1')) {
        const obsE1RM = this.e1RMForSet(loggedKg, loggedReps, lastRPE, ex);
        if (obsE1RM != null) {
          outlier = logOutlier(obsE1RM, loadPosterior(ex));
          if (outlier.isOutlier) {
            const setTs = Number(ctx.nowMs) || Date.now();
            if (!isQuarantined(ex, setTs)) {
              quarantineSet(ex, { ts: setTs, w: loggedKg, reps: loggedReps, z: outlier.z });
            }
          }
        }
      }
      const calibrationSafe = !(suspect && suspect.field === 'weight') && !egoJump && !outlier.isOutlier;
      if (calibrationSafe) {
        this._recordSessionBias(ex, { recKg: Number(ctx.recKg), loggedKg, lastRPE, nowMs });
        // Persistent per-exercise machine-calibration: learn the STABLE offset of
        // THIS exercise on the user's real machine. recKg is the already-adjusted
        // recommendation, so the slow EMA captures the durable per-machine reality
        // without baking in synergist pre-fatigue / recovery / readiness transients
        // (see _recordCalibration). Self-guards on a valid (recKg, loggedKg).
        this._recordCalibration(ex, { recKg: Number(ctx.recKg), loggedKg });
      }

      // #6/B ego-jump cap — the prescription side. Send the NEXT set back to the
      // original rec (snapped + PR-floored below, so it only ever LOWERS a
      // too-aggressive load toward the proven working weight, never craters) and
      // warn (Gigel-honest, not scolding). Returned here so it precedes the
      // generic deviation/rating branches (an ego jump is a more specific signal).
      // Flag-off → egoJump false → this block never runs (byte-identical).
      if (egoJump) {
        const recKgNum = Number(ctx.recKg);
        const cappedRaw = egoCappedKg(recKgNum);
        let cappedKg = this.roundToStep(cappedRaw, ex);
        // PR-floor: never cap below the user's demonstrated working load.
        const floor = this._demoWorkingW(ex, rMin);
        if (floor > 0 && cappedKg < floor) cappedKg = this.roundToStep(floor, ex);
        // Only emit when the cap actually LOWERS the load below what they logged.
        if (cappedKg > 0 && cappedKg < loggedKg) {
          return { adjust: true, dir: 'down', newKg: cappedKg, msg: t('workout.adjust.egoCap', { kg: cappedKg }) };
        }
      }
    }

    // STRENGTH phase autoregulates WEIGHT; everything else (BULK/CUT/AUTO masa-
    // like) autoregulates REPS. MAINTENANCE flagged for milder magnitudes.
    const isStrength = phOv === 'STRENGTH';
    const isMaint = phOv === 'MAINTENANCE';

    // ── (b) Performance deviation: did the user demonstrate FAR more/less than
    // we recommended? Compare against the set's recommendation when provided.
    const recKg = Number(ctx.recKg);
    const recReps = Number(ctx.recReps);
    const haveRec = Number.isFinite(recKg) && recKg > 0 && Number.isFinite(recReps) && recReps > 0;
    const failed = haveRec && !isStrength && isEnabled('dp_failed_set_lighten_v1') ? failedSetTarget({ kg: loggedKg, recKg, reps: loggedReps, recReps, rpe: lastRPE }, { prev: (kg) => getPrevWeightGym(kg, ex), ableKg: (kg, reps) => this.roundToStep(this._kgFromE1RM(this.e1RMForSet(kg, reps, lastRPE, ex) ?? 0, recReps) || kg, ex), t }) : null; if (failed) return failed;
    const first = haveRec && !this.getLogs(ex, 1, true).length ? firstSetTarget(ex, { kg: loggedKg, recKg, reps: loggedReps, recReps, planReps: ctx.planReps, rpes: recentRPEs, rMax, strength: isStrength }, { next: (kg) => getNextWeightGym(kg, ex), prev: (kg) => getPrevWeightGym(kg, ex), t }) : null; if (first) return first;
    if (haveRec && loggedReps != null && loggedReps > 0 && !(isEnabled('dp_insession_override_follow_v1') && overrideReadsLoad({ ...ctx, loggedKg, recKg, isStrength }))) {
      const recVol = recKg * recReps;
      const loggedVol = loggedKg * loggedReps;
      const volRatio = loggedVol / recVol;
      // FAR over (≥1.5× the recommended set volume) AND not a near-failure rating
      // → the recommendation was too low. Ramp the next set toward the demonstrated
      // capacity. Heavy-low-reps (chose strength: loggedKg well above recKg) moves
      // the WEIGHT toward what they lifted + lowers the rep target; light-high-reps
      // adds reps (or weight in strength phase).
      if (volRatio >= 1.5 && lastRPE < 9.5) {
        const heavyLowReps = loggedKg >= recKg * 1.3;
        if (isStrength || heavyLowReps) {
          // Move target weight toward the demonstrated load — but SMOOTH: one
          // step up from the recommendation toward what they actually lifted
          // (never jump straight to loggedKg in a single set).
          const aimed = Math.min(loggedKg, this.roundToStep(recKg + inc * 2, ex));
          const newKg = this.roundToStep(Math.max(aimed, recKg + inc), ex);
          const newReps = heavyLowReps ? Math.max(rMin, Math.round(recReps * 0.85)) : recReps;
          if (newKg > recKg) {
            return {
              adjust: true, dir: 'up', newKg, newReps,
              msg: t('workout.adjust.overPerformWeight', { kg: newKg }),
            };
          }
        } else {
          // Hypertrophy/masa over-performance → raise the REP target toward what
          // they hit, one smooth step (cap at rMax + a little headroom).
          const newReps = Math.min(rMax + 2, Math.max(recReps + 1, Math.min(loggedReps, recReps + 2)));
          if (newReps > recReps) {
            return {
              adjust: true, dir: 'up', newReps, holdKg: recKg,
              msg: t('workout.adjust.overPerformReps', { reps: newReps }),
            };
          }
        }
      }
      // FAR under (≤0.6× recommended volume) AND it felt hard → ease the next set.
      if (volRatio <= 0.6 && lastRPE >= 8) {
        if (isStrength) {
          const newKg = getPrevWeightGym(loggedKg, ex);
          if (newKg < loggedKg) {
            return { adjust: true, dir: 'down', newKg, msg: t('workout.adjust.underWeight', { kg: newKg }) };
          }
        } else {
          const newReps = Math.max(rMin, (loggedReps ?? recReps) - 1);
          if (newReps < recReps) {
            return { adjust: true, dir: 'down', newReps, holdKg: recKg, msg: t('workout.adjust.underReps', { reps: newReps }) };
          }
        }
      }
    }

    // ── (a) Rating-driven per-set autoregulation (single set, responsive). ──────
    // RPE thresholds map from the in-session coarse ratings (usor≈6.5, potrivit≈7.5,
    // greu≈10 in the UI map): greu → ease, usor → hold/nudge up, potrivit → hold.
    const baseReps = haveRec ? recReps : (loggedReps ?? rMin);
    const baseKg = haveRec ? recKg : loggedKg;
    // Fatigue taper (c): later sets (setIdx ≥ 2) naturally allow one fewer rep.
    const setIdx = Number(ctx.setIdx);
    const lateSet = Number.isFinite(setIdx) && setIdx >= 2;

    // (a0) F1 manual-override recalibration — bidirectional (DOWN anchor + UP on
    // demonstrated e1RM capacity). dp/inSessionOverride.js; no override → null →
    // legacy. Reasons off the JUST-LOGGED load (not dpState.lastW, empty all
    // session on a cold-start lift) so an override is honored on the first session.
    const override = manualOverrideTarget(
      { wasManualOverride: ctx.wasManualOverride, haveRec, loggedKg, loggedReps, recKg, recReps, lastRPE, ex, followOneStep: isEnabled('dp_insession_follow_user_v1'), followReps: isEnabled('dp_insession_override_follow_v1'), upReps: isEnabled('dp_override_up_reps_v1'), strictBelow: isEnabled('dp_override_bottom_rung_v1') },
      { getPrevWeight: getPrevWeightGym, getNextWeight: getNextWeightGym, roundToStep: (kg, e) => this.roundToStep(kg, e), e1RMForSet: (w, reps, rpe, e) => this.e1RMForSet(w, reps, rpe, e), t },
    );
    if (override) return override;

    // GREU (single hard set) → ease the NEXT set MODESTLY.
    if (lastRPE >= 9.5) {
      if (isStrength) {
        // G1 parity (live 07-10): STRENGTH ease anchors on the heavier LOGGED load too (79 greu -> 73, not 66) — same flag as the hypertrophy branch below.
        const easeFrom = isEnabled('dp_greu_ease_from_logged_v1') ? Math.max(baseKg, loggedKg) : baseKg;
        const newKg = getPrevWeightGym(easeFrom, ex);
        if (newKg < easeFrom) {
          return { adjust: true, dir: 'down', newKg, msg: t('workout.adjust.greuWeight', { kg: newKg }) };
        }
        return { adjust: false };
      }
      // Gigel rule 2026-06-06 (dp-hard-eases, in-session): a hard set must VISIBLY ease the WEIGHT one step when prior history exists — holding kg + trimming reps reads as "coach did nothing". DOWN only.
      if (dpState.lastW > 0) {
        const easedKg = getPrevWeightGym(isEnabled('dp_greu_ease_from_logged_v1') ? Math.max(baseKg, loggedKg) : baseKg, ex);
        if (easedKg < (isEnabled('dp_greu_ease_from_logged_v1') ? Math.max(baseKg, loggedKg) : baseKg)) {
          return { adjust: true, dir: 'down', newKg: easedKg, msg: t('workout.adjust.greuWeight', { kg: easedKg }) };
        }
      }
      // Gym-log arc 2026-06-11 (STICKY root cause): a COLD-START exercise has
      // lastW=0 (logs persist at session-finish, not per-set), so the visible
      // weight-ease above never fired in-session — Daniel's real Straight-Arm
      // Lat Pulldown failed 3 sets straight (50×9/45×10/41×8, all greu) while
      // the rec HELD 50×12. The set just LOGGED is a real load signal: when the
      // user moved weight TODAY (loggedKg > 0), ease one step below what they
      // actually did, even without persisted history.
      if (loggedKg > 0) {
        const easedKg = getPrevWeightGym(loggedKg, ex);
        if (easedKg < (isEnabled('dp_greu_ease_from_logged_v1') ? loggedKg : baseKg)) {
          return { adjust: true, dir: 'down', newKg: easedKg, msg: t('workout.adjust.greuWeight', { kg: easedKg }) };
        }
      }
      // Cold-start (no working load yet) OR already at the lightest step — no reliable
      // load to drop from, so trim the rep target instead (−1 maint / −2 hypertrophy),
      // floored. Keeps the first-ever session conservative rather than echoing the set.
      const drop = isMaint ? 1 : 2;
      const newReps = Math.max(rMin, baseReps - drop);
      if (newReps < baseReps) {
        return { adjust: true, dir: 'down', newReps, holdKg: baseKg, msg: t('workout.adjust.greuReps', { reps: newReps }) };
      }
      return { adjust: false };
    }

    // USOR (clearly easy, 2+ in reserve) → nudge UP modestly. Hold otherwise.
    if (lastRPE <= 6.5) {
      // Only nudge up when the user actually completed (≥) the rep target — an
      // easy rating on sub-target reps is a wash, hold.
      const hitTarget = loggedReps == null || loggedReps >= baseReps;
      if (hitTarget && !lateSet) {
        if (isStrength) {
          const newKg = this.roundToStep((isEnabled('dp_usor_climb_from_logged_v1') ? Math.max(baseKg, loggedKg) : baseKg) + inc, ex);
          if (newKg > (isEnabled('dp_usor_climb_from_logged_v1') ? loggedKg : baseKg)) {
            return { adjust: true, dir: 'up', newKg, msg: t('workout.adjust.usorWeight', { kg: newKg }) };
          }
        } else {
          const newReps = Math.min(rMax, baseReps + 1);
          if (newReps > baseReps) {
            return { adjust: true, dir: 'up', newReps, holdKg: baseKg, msg: t('workout.adjust.usorReps', { reps: newReps }) };
          }
        }
      }
      return { adjust: false };
    }

    // dp_insession_follow_user_v1: a potrivit set short on reps at/under the rec load → next target = reps done.
    if (isEnabled('dp_insession_follow_user_v1') && loggedReps != null && loggedReps > 0 && loggedReps < baseReps && loggedKg <= baseKg + 1e-9) {
      return { adjust: true, dir: 'down', newReps: loggedReps, holdKg: baseKg, msg: t('workout.adjust.taperReps', { reps: loggedReps }) };
    }
    // POTRIVIT → hold, with a small natural taper on LATE sets only (−1 rep in
    // hypertrophy, weight unchanged — fatigue accumulation, not a correction).
    if (lateSet && !isStrength) {
      const newReps = Math.max(rMin, baseReps - 1);
      if (newReps < baseReps) {
        return { adjust: true, dir: 'down', newReps, holdKg: baseKg, msg: t('workout.adjust.taperReps', { reps: newReps }) };
      }
    }
    return { adjust: false };
  },

  // Returns phase-aware rep range for ex.
  /**
   * @param {string} ex
   * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
   */
  getRepsRange(ex, nowMs) {
    const phOv = /** @type {string | null} */ (DB.get('phase-override')) || 'AUTO';
    const inCut = this._isInCut(phOv, nowMs);
    return this.getPhaseAwareRepRange(ex, inCut);
  },

  /** @param {number} rir */
  getIntensityLabel(rir) {
    if (rir <= 1) return '🔴 La limita';
    if (rir <= 2) return '🟠 Greu';
    if (rir <= 3) return '🟡 Provocator';
    return '🟢 Confortabil';
  },

  /**
   * @param {string} ex
   * @param {number | null} readinessScore
   * @param {any} _muscleState
   * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
   * @param {('usoara'|'normala'|'grea'|null)} [sessionRating] Post-session
   *   subjective rating from the LAST session (workoutStore.lastRating). An
   *   honest coach must NOT blindly push when the user said the session was hard:
   *   'grea' demotes an INCREASE day to a HOLD (same mechanism as low readiness).
   *   'usoara'/'normala'/null leave the normal double-progression untouched.
   *   Optional trailing param — existing callers are byte-identical.
   * @param {ReadonlyArray<{name?:string, sets?:number}>} [priorExercises] The
   *   exercises ALREADY positioned earlier in TODAY's session plan (ordered, the
   *   ones before `ex`). Used by the intra-session synergist pre-fatigue discount:
   *   if `ex` is a small-muscle isolation (biceps/triceps/delts/forearms/calves)
   *   and an earlier compound used that muscle as a SYNERGIST, the starting load
   *   is shaved a modest, capped amount so it is not prescribed as if fresh.
   *   Omitted / empty → no discount (the isolation is treated as the first work of
   *   the session). Byte-identical for every existing caller that does not pass it.
   */
  getSmartRecommendation(ex, readinessScore, _muscleState, nowMs, sessionRating, priorExercises, opts = {}) {
    // F6c #37 — thread the resolved energy phase (read-only) into the climb logic.
    // Absent → no throttle; behind dp_deficit_throttle_v1 (default OFF) → no-op.
    const energyPhase = opts && typeof opts.energyPhase === 'string' ? opts.energyPhase : null;
    // F6c #35 — thread the CHRONOLOGICAL onboarding age (read-only) into the climb
    // logic for the tendon load-rate cap. Absent/invalid → neutral; behind
    // dp_tendon_cap_v1 (default OFF) → no-op.
    const ageYears = opts && Number.isFinite(Number(opts.ageYears)) ? Number(opts.ageYears) : undefined;
    if (isAssisted(ex)) return /** @type {any} */ (assistedRec(this, ex, { nowMs, phase: energyPhase, sex: opts?.sex, holdBack: (readinessScore != null && readinessScore < 60) || sessionRating === 'grea' })); if (opts && (opts.sex === 'm' || opts.sex === 'f')) this._sex = opts.sex; // H1: real sex -> ceiling factor (absent -> ceilingE1RM male default = byte-identical)
    const plate = firstPlateRec(this, ex, { nowMs, holdBack: (readinessScore != null && readinessScore < 60) || sessionRating === 'grea', lighterWeek: opts?.lighterWeek === true }); if (plate?.rec) return /** @type {any} */ (plate.rec); const base = this.recommend(ex, nowMs, energyPhase, ageYears);
    /** @type {Record<string, any>} */
    let result = { ...base };
    // F2 #2 — RIR label override: when Goal Adaptation supplies a rir_target_modifier
    // [min,max] band, the displayed intensity label reflects the engine's intended
    // RIR (band floor — the harder end the user trains toward) instead of DP's raw
    // per-exercise rir. Label only — NO load/reps change. Absent → DP's rir-derived
    // label (byte-identical). Bounded by getIntensityLabel's own thresholds.
    const rirMod = opts && Array.isArray(opts.rirTargetModifier) ? opts.rirTargetModifier : null;
    const labelRir =
      rirMod && Number.isFinite(rirMod[0]) ? rirMod[0] : (result.rir ?? 2);
    result.intensityLabel = this.getIntensityLabel(labelRir);

    // Readiness check: don't increase if tired. Covers BOTH the standard INCREASE
    // and the CATCH UP climb — with dp_e1rm_v1 ON, a top-reps / under-seeded set
    // routes a weight climb through CATCH UP (e1RM lifts the demonstrated working
    // load), and a fatigued user (readiness < 60) must not get that aggressive climb
    // either (pre-flip, top-reps was INCREASE → covered; the gate must follow the
    // status the climb now takes). OFF, the climb is INCREASE → unchanged behavior.
    const isClimbStatus = result.status === 'INCREASE' || result.status === 'CATCH UP';
    if (readinessScore != null && readinessScore < 60 && isClimbStatus) {
      result.kg = this.getState(ex).lastW;
      result.status = 'CONSOLIDATE';
      result.statusLabel = '🟡 Consolidam reps';
      result.statusColor = 'var(--accent)';
      result.progressionNote = `Recuperare incompleta · Mentinem ${result.kg} kg azi`;
    }

    // Post-session rating gate (Daniel bug 2026-05-31): the user rated the LAST
    // session 'grea' — do NOT push a weight increase this session. Hold the load
    // (back to lastW) and keep reps, exactly like the low-readiness gate above.
    // Only demotes an INCREASE; HOLD/CONSOLIDATE/SCALE-BACK are already non-pushing.
    // Deliberately does NOT demote CATCH UP: a find-your-weight catch-up toward an
    // under-seeded user's real capacity is the correct response to a still-climbing
    // user even when the session felt hard (the climb self-stops on potrivit) — and
    // demoting it stalls the follower (cohort-sim regression observed).
    if (sessionRating === 'grea' && result.status === 'INCREASE') {
      result.kg = this.getState(ex).lastW;
      result.status = 'CONSOLIDATE';
      result.statusLabel = '🟡 Consolidam reps';
      result.statusColor = 'var(--accent)';
      result.progressionNote = `Ultima sesiune a fost grea · Mentinem ${result.kg} kg azi`;
    }

    // ── INTRA-SESSION SYNERGIST PRE-FATIGUE (the gap) ───────────────────────────
    // If this is a small-muscle isolation and an earlier compound this session used
    // that muscle as a synergist, shave a modest, capped amount off the prescribed
    // load — the muscle is NOT fresh. Applied AFTER readiness/rating gates so it
    // discounts the final intended load, then snapped back to a real equipment
    // value. Discount fraction is exposed for explainability/testing. Conservative:
    // never touches a compound, never an isolation with no prior synergist work,
    // never more than SYNERGIST_DISCOUNT_CAP. Bodyweight/0-load left untouched (the
    // load axis is reps, not external kg). Orthogonal to _recordSessionBias (load-
    // deviation bucket EMA) and muscleRecovery (across-session hours) — no double-
    // count: those never see this session's plan-ordered synergist volume.
    const synergistLoad = isEnabled('dp_prefatigue_relative_v1') ? applyRelativePreFatigue(this, ex, result, priorExercises, withoutFinishers(/** @type {any} */ (allLoggedRows() ?? DB.get('logs')))) : this.accumulateSynergistLoad(priorExercises || []);
    const discountFraction = this.synergistDiscountFraction(ex, synergistLoad);
    if (discountFraction > 0 && Number.isFinite(result.kg) && result.kg > 0) {
      const preKg = result.kg;
      // Nearest-snap the discounted target. On fine increments (dumbbells, finer
      // cables) this already lands on a lower step and we honor it directly.
      let discountedKg = this.roundToStep(preKg * (1 - discountFraction), ex);
      // DEFECT-1: on a COARSE stack the 8-12% haircut can round back UP to preKg
      // (e.g. 23kg matrix_cable: 21.07 → nearest is 23), so the discount silently
      // no-ops at common loads. When the discount is genuine but nearest-snap did
      // not move the load down, drop to the next-LOWER available equipment step so
      // the lighter intent is honored. Bounded to ONE step below preKg (never an
      // over-drop): getPrevWeight returns exactly the adjacent lower step, and we
      // only take it if it actually moves down (already at the stack floor → no-op).
      if (discountedKg >= preKg) {
        const prevKg = getPrevWeight(preKg, ex);
        if (prevKg < preKg) discountedKg = prevKg;
      }
      // PR-FLOOR (gym-log 2026-06-12): the discount must NEVER push the load below the
      // DEMONSTRATED working capacity — the SAME floor recommend() enforces, which the
      // DEFECT-1 coarse-ladder full-step drop silently violated (Bayesian Curl 14→9
      // below proven 14). Clamp up to the floor: pre-fatigue lightens WITHIN proven
      // capacity, never below it (a return-deload is moot here — its block below wins).
      const synFloorW = this._demoWorkingW(ex, result.repsTarget ?? 8);
      if (synFloorW > 0 && discountedKg < synFloorW) discountedKg = this.roundToStep(synFloorW, ex);
      // Commit only if the load actually moved DOWN (never report a discount we did
      // not apply — at the equipment floor, or the PR-floor pinned it back to preKg).
      if (discountedKg < preKg) {
        result.kg = discountedKg;
        result.synergistDiscount = discountFraction;
        result.synergistPreFatigue = { ...synergistLoad };
        result.synergistKgBefore = preKg;
      }
    }

    // ── RETURN-AFTER-GAP DELOAD + RAMP (detraining, decision #3) ────────────────
    // Applied as the LAST load multiplier — after readiness / rating / synergist
    // gates — so it always wins on a genuine comeback (it only ever LOWERS the
    // load + caps PR, so it cannot conflict with those gates). Anchored on the
    // PRE-GAP working load (not the gated rec), so the comeback is a true fraction
    // of what the user actually trained before the gap. NO-OP when there is no
    // qualifying gap (cold start / single log / gap < 3 weeks) → byte-unchanged.
    const held = /** @type {{ kg?: number, cutOnly?: boolean, to?: number }} */ ({}), rd = this._returnDeload(ex, nowMs, held);
    if (rd?.multiplier === 1) oldLoadAgain(result, rd.preGapW, this.getLogs(ex, 60), this._climbNote(ex, rd.preGapW)); else if (rd && Number.isFinite(result.kg) && result.kg > 0) {
      const target = rd.preGapW * (rd.cut ?? rd.multiplier);
      // NO PR on the comeback: never prescribe at/above the pre-gap working load
      // (cap intensity). The deload target is already below it, but the cap also
      // guards the ramp's final sessions from snapping back up to / past it.
      const cappedTarget = Math.min(target, getPrevWeight(rd.preGapW, ex));
      const shown = shownKg(this, ex, rd, held.to ?? 0, result.repsTarget || 8, nowMs ?? clockNow(), (k) => getPrevWeightGym(k, ex)), cutKg = underShare(ex, this.roundToStep(Math.max(0, cappedTarget), ex), rd, this.RETURN_DELOAD_MILD, (k) => getPrevWeightGym(k, ex)), deloadKg = Math.max(shown, rd.cut === undefined ? cutKg : liftBackKg(rd, result.kg, cutKg, (k) => this.roundToStep(k, ex), (k) => getPrevWeightGym(k, ex)));
      // The return window is AUTHORITATIVE on the load: it both deloads the first
      // session back AND ramps each subsequent session toward (but never up to)
      // the pre-gap working load — faster than DP's one-step climb, and capped
      // below PR. So it overrides whatever the normal path produced (which on the
      // ramp is the slow climb from the already-low comeback lastW). It only ever
      // sits BELOW the pre-gap load (the cap), so it never pushes past PR.
      if (deloadKg > 0 && !(held.cutOnly && deloadKg > result.kg)) {
        result.kg = deloadKg;
        result.status = 'RETURN DELOAD';
        result.statusColor = 'var(--accent2)';
        result.statusLabel = '🟡 Revenire dupa pauza';
        const wk = Math.round(rd.gapWeeks);
        result.progressionNote = rd.session === 0
          ? rd.cut !== undefined ? t('why.note.liftBack', { weeks: wk, kg: deloadKg }) : `Pauza de ~${wk} saptamani · pornim usor la ${deloadKg} kg si urcam treptat, fara PR azi.`
          : deloadKg >= rd.preGapW ? this._climbNote(ex, deloadKg) : `Revenire in crestere · ${deloadKg} kg azi, continuam sa urcam catre nivelul de dinainte.`;
        // Set-trim on the comeback — the schedule layer applies this against its
        // own recovery-aware MIN floor (never below 1 working set).
        result.setsAdjust = -this.RETURN_SET_TRIM;
        // Forensic flags (explainability / future PR-floor exemption — decision #6
        // must NOT floor the comeback up to PR while returnDeload is present).
        result.returnDeload = {
          multiplier: rd.multiplier,
          preGapKg: rd.preGapW,
          gapWeeks: rd.gapWeeks,
          session: rd.session, ...(rd.cut === undefined ? {} : { lift: true }),
        };
      }
    }

    // Rep range instead of fixed — phase-aware (CUT caps isolation to 10)
    const phOv2 = /** @type {string | null} */ (DB.get('phase-override')) || 'AUTO';
    const inCut2 = this._isInCut(phOv2, nowMs, energyPhase);
    const range = this.getPhaseAwareRepRange(ex, inCut2);
    let [rMin, rMax] = range;

    // ── #2/C PLATEAU → INTERVENTION (dp_plateau_intervention_v1, default OFF) ────
    // GLUE the existing stagnationDetector (detector) + classifyPlateau (the
    // near-ceiling-vs-problem classifier, until now unconsumed). On a real
    // stagnation, classify by mu/ceiling and resolve the right intervention:
    //   near_ceiling → narrate + rotate a same-muscle VARIATION (no deload);
    //   problem      → escalating rep_shift → deload → variation;
    //   midrange     → none (double-progression handles it).
    // The descriptor is annotated on the result for the consumer (React deload /
    // substitution layer); the only LOAD/REP change applied engine-side is the
    // problem rep_shift (move the target band up one), which never touches kg and
    // is bounded by rMax. EXEMPT during a return-deload comeback (never fight the
    // ramp). Flag-OFF → the whole block is skipped → byte-identical legacy.
    if (isEnabled('dp_plateau_intervention_v1') && !result.returnDeload) {
      const stag = this._stagnationWeeks(ex);
      if (stag >= 1) { // cheap pre-gate; the module enforces PLATEAU_MIN_WEEKS
        const rMinC = rMin ?? 8;
        const mu = this._bestE1RM(ex, rMinC);
        const ceil = this._ceilingKg(ex, rMinC) > 0
          ? ceilingE1RM(ex, this._currentBodyweightKg(), this._sex, this._trainingAge(ex))
          : (resolveMaxKg({ curated: /** @type {Record<string, number>} */ (this.MAX_KG)[ex], meta: getExerciseMetadata(ex), flagOn: isEnabled('dp_load_model_v1') }) || 0);
        const intervention = classifyAndIntervene({
          stagnationWeeks: stag, mu, ceiling: ceil, ex,
          occurrence: this._plateauOccurrence(ex),
          triedNames: [ex],
        });
        if (intervention) {
          result.plateauIntervention = intervention;
          // The only engine-applicable action here: a problem-plateau rep_shift
          // nudges the rep target up one (toward rMax) to break a stalled band.
          // Never changes kg; the deload / variation actions are consumer-driven.
          if (intervention.classification === 'problem'
              && intervention.action === 'rep_shift'
              && Number.isFinite(result.repsTarget)) {
            result.repsTarget = Math.min(rMax ?? rMin ?? 12, result.repsTarget + 1);
          }
        }
      }
    }
    let rMinSafe = rMin ?? 8;
    let rMaxSafe = rMax ?? 12;
    // F2 #2 — Goal Adaptation rep_range_modifier [min,max]: the engine's intended
    // per-(template,phase,mode) rep band. INTERSECT with the phase-aware range
    // (never widen past it — the CUT cap + per-exercise REP_RANGES stay
    // authoritative ceilings); empty intersection falls back to the phase band.
    // Then clamp the prescribed repsTarget into the intersected band so the goal
    // actually narrows the prescribed reps. Absent/malformed → byte-identical.
    const repMod = opts && Array.isArray(opts.repRangeModifier) ? opts.repRangeModifier : null;
    let goalIsForta = false; // forta signature (goal low < default floor) — gates the corridor below
    if (repMod && Number.isFinite(repMod[0]) && Number.isFinite(repMod[1])) {
      // W-Goal — UNCLAMP the rep floor for STRENGTH on a barbell compound. Normally
      // the goal band INTERSECTS the per-exercise REP_RANGES (max(default_lo, goal_lo)),
      // which floors forta's [3,8] up to the [8,12] default → forta ≡ hipertrofie on
      // every main lift. When dp_strength_goal_v1 is ON and this is an e1RM-eligible
      // COMPOUND whose goal band asks for fewer reps than the default floor, let the
      // GOAL low win so forta actually prescribes ~3-6. Gated + scoped to compounds →
      // hipertrofie/other goals (low >= default) and isolation lifts are untouched.
      const goalLo = Math.min(repMod[0], repMod[1]);
      goalIsForta = goalLo < rMinSafe && (!isEnabled('dp_corridor_forta_only_v1') || goalLo <= 6); // forta = a LOW absolute band
      const strengthUnclamp =
        isEnabled('dp_strength_goal_v1')
        && goalLo < rMinSafe
        && getExerciseMetadata(ex)?.tier === 1
        && this._e1rmEligible(ex);
      const lo = strengthUnclamp ? goalLo : Math.max(rMinSafe, goalLo);
      const hi = Math.min(rMaxSafe, Math.max(repMod[0], repMod[1]));
      if (lo <= hi) {
        rMinSafe = lo;
        rMaxSafe = hi;
        if (Number.isFinite(result.repsTarget)) {
          // Strength trains at the LOW (heavy) end: when we unclamped for forta,
          // anchor to the new floor instead of inheriting the [8,12] default target
          // (which would re-pin at 8 and erase the unclamp). Other goals just narrow.
          const desired = strengthUnclamp ? rMinSafe : result.repsTarget;
          result.repsTarget = Math.max(rMinSafe, Math.min(rMaxSafe, desired));
        }
      }
    }
    if (opts?.loadFollowsReps === true && result.kg > 0 && this._e1rmEligible(ex)) loadFollowsReps(/** @type {any} */ (result), this.getLogs(ex, 60), { rMin: rMinSafe, prev: (k) => getPrevWeightGym(k, ex) }); if (isEnabled('dp_failed_load_hold_v1') && !result.returnDeload && result.kg > 0 && this._e1rmEligible(ex)) holdFailedPin(result, this.getLogs(ex, 60), { now: nowMs ?? clockNow(), rMin: rMinSafe, rirOf: (r) => this._rirFromRpe(r, ex), prev: (k) => getPrevWeightGym(k, ex), next: (k) => getNextWeightGym(k, ex) });
    if (isEnabled('dp_hard_load_follow_v1') && !result.returnDeload && result.kg > 0 && this._e1rmEligible(ex)) holdWorkedLoad(result, this.getLogs(ex, 24), { rMin: rMinSafe, rMax: rMaxSafe, prev: (k) => getPrevWeightGym(k, ex) }); if (result.kg > 0) holdAfterZero(result, zeroTries(ex), () => this.getLogs(ex, 60), { now: nowMs ?? clockNow(), rMin: rMinSafe, rMax: rMaxSafe, rirOf: (r) => this._rirFromRpe(r, ex), prev: (k) => getPrevWeightGym(k, ex) }); // dp_zero_reps_v1
    if (isEnabled('dp_reps_follow_recent_v1') && !result.returnDeload && Number.isFinite(result.repsTarget) && result.kg > 0) result.repsTarget = followRecentReps(this.getLogs(ex, 12), result.kg, result.repsTarget); const pastTop = repsPastTop(result, ex, this.getLogs(ex, 24), rMaxSafe); // dp_stack_top_v1
    if (result.preFatigueReps > 0 && Number.isFinite(result.repsTarget)) result.repsTarget = fatiguedReps(result, result.repsTarget); if (!result.returnDeload && this._e1rmEligible(ex)) adjustPress(result, ex, priorExercises, withoutFinishers(/** @type {any} */ (allLoggedRows() ?? DB.get('logs'))) ?? [], nowMs ?? clockNow()); // dp_prefatigue_relative_v1 after the goal band; dp/pressAfterPress.js
    const rTarget = result.repsTarget || rMinSafe;
    const rLow = Math.max(isEnabled('dp_reps_follow_recent_v1') && rTarget < rMinSafe ? rTarget : rMinSafe, rTarget - 1);
    const rHigh = pastTop ? rTarget + 1 : Math.min(rMaxSafe + 2, rTarget + 1);

    // ── #4/I MPC — model-predictive progression (dp_mpc_v1, default OFF) ─────────
    // Look one short horizon ahead over a small bounded candidate set {greedy, +1
    // step, +2 steps}, simulate each forward through the engine's OWN pure e1RM
    // model (ceiling/gainDecay + Kalman), score (gain toward ceiling − over-cap −
    // oscillation), and pick the best — but SELECTIVELY: the greedy load wins unless
    // a candidate beats it by OVERRIDE_MARGIN, so the common case is the greedy step
    // (golden-safe). Only on a climbing status (not a hold/scale-back/return-deload),
    // bounded by the ceiling. Needs e1RM + Kalman + ceiling (the forward model) →
    // flag-OFF (or any dep off / e1RM-ineligible) → no MPC → byte-identical legacy.
    if (isEnabled('dp_mpc_v1') && !result.returnDeload && !result.pressAfterPress
        && (result.status === 'INCREASE' || result.status === 'CATCH UP')
        && Number.isFinite(result.kg) && result.kg > 0
        && this._e1rmEligible(ex)) {
      const greedyKg = result.kg;
      const plus1 = getNextWeight(greedyKg, ex);
      const plus2 = getNextWeight(plus1, ex);
      // Distinct, monotone candidate loads (a coarse stack may collapse +1/+2).
      const candKgs = [greedyKg, plus1, plus2].filter((v, i, a) => a.indexOf(v) === i && v >= greedyKg);
      const ceilKg = this._ceilingKg(ex, rTarget);
      const ceilE1RM = ceilKg > 0
        ? ceilingE1RM(ex, this._currentBodyweightKg(), this._sex, this._trainingAge(ex))
        : 0;
      // Candidate e1RMs at the rep target (the model's currency).
      const candE1RMs = candKgs.map((kg) => this.e1RMForSet(kg, rTarget, 7.5, ex)).filter((e) => e != null);
      if (candE1RMs.length >= 2) {
        const muNow = this._bestE1RM(ex, rMinSafe);
        const sigmaNow = this._posteriorSigma(ex);
        const stepE1RM = candE1RMs.length >= 2 ? (candE1RMs[1] - candE1RMs[0]) : 0;
        const pick = chooseCandidate(candE1RMs, 0, {
          ceiling: ceilE1RM, muNow, sigmaNow: sigmaNow ?? 8, stepE1RM,
        });
        if (pick.overrodeGreedy && pick.idx < candKgs.length) {
          const chosenKg = candKgs[pick.idx];
          // Never let MPC push above the realistic ceiling kg (hard bound).
          const cappedKg = ceilKg > 0 ? Math.min(chosenKg, this.roundToStep(ceilKg, ex)) : chosenKg;
          if (cappedKg > greedyKg) {
            result.kg = cappedKg;
            result.mpc = { from: greedyKg, to: cappedKg, scores: pick.scores };
          }
        }
      }
    }

    if (!result.returnDeload && result.kg > 0) limitClimb(result, this.getState(ex), this.getLogs(ex, 60), { ex, rMin: rMinSafe, next: (k) => getNextWeightGym(k, ex), prev: (k) => getPrevWeightGym(k, ex) }); // dp_climb_known_limit_v1
    // F2 §3 / F3 #6 — intensity corridor (e1RM band) as the LAST load step, after every
    // gate. Bounds implied %1RM into the goal band. EXEMPT during a return-deload comeback
    // (F2 §3b, never fight the ramp). Goal scope: dp_intensity_corridor_v1 opens it for
    // every goal; dp_strength_goal_v1 ONLY for forta (else masa's corridor caps a legit load).
    const corridor = opts && opts.intensityCorridor ? opts.intensityCorridor : null;
    const corridorAllowed = isEnabled('dp_intensity_corridor_v1') || (isEnabled('dp_strength_goal_v1') && (goalIsForta || opts?.loadFollowsReps === true));
    if (corridor && corridorAllowed && !result.returnDeload && Number.isFinite(result.kg) && result.kg > 0) {
      const bounded = this._applyIntensityCorridor(result.kg, ex, rTarget, corridor);
      if (!((goalIsForta || opts?.loadFollowsReps === true) && strengthClimb(result, ex, this.getLogs(ex, 24), bounded, { ...corridor, untired: opts?.loadFollowsReps === true, firstLow: opts?.lowRepsEarned === true, rMin: rMinSafe, rMax: rMaxSafe, next: (k) => getNextWeightGym(k, ex), prev: (k) => getPrevWeightGym(k, ex), estimate: (k, r, e) => this.e1RMForSet(k, r, e, ex) })) && Number.isFinite(bounded) && bounded > 0 && bounded !== result.kg && (goalIsForta || bounded < result.kg || opts?.loadFollowsReps !== true)) {
        result.kg = bounded;
        result.intensityCorridorApplied = { floor: corridor.floor, ceiling: corridor.ceiling, kg: bounded };
      }
    }

    result.repsRange ??= `${rLow}–${rHigh}`;

    // ── #1/H ACTIVE PROBING (dp_active_probing_v1, default OFF) ──────────────────
    // When the Kalman posterior is WIDE (sigma > threshold — new lift / long
    // layoff), the user is FRESH (readiness >= HIGH), and the last set was not hard,
    // OFFER a single deliberate calibration set (slightly heavier, bounded by the
    // ceiling + ego-cap). It is a DESCRIPTOR only — result.kg is NOT changed (the
    // consumer offers the probe as an explicit opt-in set), so flag-ON leaves the
    // main prescription byte-identical. EXEMPT during a return-deload comeback
    // (never probe on the way back). Needs dp_strength_kalman_v1 for sigma →
    // flag-OFF (or no posterior) → no probe → byte-identical legacy.
    if (isEnabled('dp_active_probing_v1') && !result.returnDeload
        && Number.isFinite(result.kg) && result.kg > 0) {
      const sigma = this._posteriorSigma(ex);
      const lastRpe = Number(this.getState(ex).lastRPE);
      if (shouldProbe({ ex, sigma, readinessScore, lastRpe: Number.isFinite(lastRpe) ? lastRpe : null })) {
        const ceilKg = this._ceilingKg(ex, rTarget);
        const nextStep = getNextWeight(result.kg, ex);
        const probeKg = this.roundToStep(probeSet(result.kg, ceilKg, nextStep), ex);
        // Only surface a probe that is a REAL step above the working load (on a
        // coarse stack the bounded overload can round back to the same rung → skip).
        if (probeFits(probeKg, result.kg)) {
          // noteKind = structured token; UI resolves the i18n copy (workout.activeProbe.*).
          result.activeProbe = { kg: probeKg, reps: rTarget, sigma, noteKind: 'calibration' };
        }
      }
    }

    // ── F6c #34 N-of-1 SELF-EXPERIMENT bias (dp_nof1_v1, ON 2026-06-14) ─────────
    // A DECIDED per-lift preference (the user's OWN response from a completed micro-
    // block A/B) biases this lift's SET COUNT: +1 for a 'volume' winner, −1 for an
    // 'intensity' winner, applied additively on the EXISTING setsAdjust channel (the
    // schedule layer clamps it against its own MIN floor — never below 1 working set).
    // Bounded to ±1 set → it can never produce an unsafe load (the kg is untouched;
    // ego/anomaly caps already applied above). A NULL/absent preference → 0 bias →
    // today's behavior even with the flag ON (the reversible default — most lifts
    // never have a decided preference). EXEMPT during a return-deload comeback (never
    // perturb the ramp). The bias is read ONLY when a real preference was decided.
    if (isEnabled('dp_nof1_v1') && !result.returnDeload) {
      const bias = nof1SetBias(loadNof1Preference(ex));
      if (bias !== 0) {
        result.setsAdjust = (Number(result.setsAdjust) || 0) + bias;
        result.nof1Bias = bias;
      }
    }
    if (opts?.loadFollowsReps === true && result.kg > 0 && this._e1rmEligible(ex)) leastReps(/** @type {any} */ (result), { rMin: rMinSafe, prev: (k) => getPrevWeightGym(k, ex) }); if (held.kg) capFirstBack(result, held.kg, this.getLogs(ex, 60), this._climbNote(ex, held.kg)); if (isEnabled('dp_note_matches_kg_v1') && noteKgStale(result.progressionNote, result.kg)) { const s = this.getState(ex), why = /In definire|^Recuperare incompleta|^Ultima sesiune a fost grea/.exec(result.progressionNote)?.[0]; result.progressionNote = `${why ? `${why} · ` : ''}Ultima data: ${s.lastW} kg × ${s.lastReps} reps · azi ${result.kg} kg × ${result.repsTarget}.`; } // replay1221: the note names the final kg; the reason stays (whyReason.ts matches it)
    if (isEnabled('dp_note_matches_reps_v1') && noteRepsStale(result.progressionNote, result.repsTarget)) result.progressionNote = result.progressionNote.replace(/tintim \d+/, `tintim ${result.repsTarget}`);
    return onRealPlates(onlyProtect(result, this.getLogs(ex, 60, true), () => DP.getSmartRecommendation(ex, readinessScore, _muscleState, nowMs, sessionRating, priorExercises, opts)), ex, plate); // dp_short_rest_v1
  }
};

// ── Estimare greutate initiala pentru exercitii fara istoric ──────────────────
// Cauta exercitii similare cu istoric si aplica un multiplicator conservativ.

/**
 * @param {string} exerciseName
 * @param {{ recentLogs?: Array<any>, bodyweightKg?: number | null, sex?: string | null, experience?: string | null } | null | undefined} ctx
 */
export function getInitialRecommendation(exerciseName, ctx) {
  const recentLogs = (ctx && ctx.recentLogs) || [];

  // Exact match in context (handles test log format 'exercise' field vs app 'ex' field)
  const exactLog = _findLastLog(exerciseName, recentLogs);
  if (exactLog && exactLog.weight) {
    const rounded = roundToEquipmentWeight(exactLog.weight, exerciseName);
    return {
      kg: rounded, weight: rounded, repsTarget: 8, reps: 8, sets: 3, rir: 2,
      status: 'CONSOLIDATE', statusColor: 'var(--accent)', statusLabel: '🟡 Continuam',
      isInitial: false, rationale: `Pornim de la ultima sesiune: ${exactLog.weight} kg`, confidence: 0.9
    };
  }

  // F3 #4 — cross-exercise transfer in e1RM space (flag dp_transfer_coldstart_v1,
  // default OFF → this whole block is skipped → byte-identical legacy). Seeds the
  // new lift's load from a RELATED lift the user has e1RM for (equipment_alternatives
  // → SIMILAR_EXERCISES → muscle match), normalizing the rep scheme. Wins over the
  // legacy raw-kg similar loop below; falls through to it / to the profile fallback
  // when no related e1RM exists.
  if (isEnabled('dp_transfer_coldstart_v1')) {
    const seed = DP.coldStartTransfer(exerciseName, 10, ctx?.sex);
    if (seed && seed.kg > 0) {
      const rounded = roundToEquipmentWeight(seed.kg, exerciseName);
      return {
        kg: rounded, weight: rounded, repsTarget: 10, reps: 10, sets: 3, rir: 3,
        status: 'INIT', statusColor: 'var(--text3)', statusLabel: '🟡 Pornire estimata',
        isInitial: true,
        rationale: `Pornim de la ${seed.source} (estimare e1RM ×${seed.ratio})`,
        confidence: 0.7,
      };
    }
  }

  const similar = /** @type {Record<string, string[]>} */ (SIMILAR_EXERCISES);
  const similarList = similar[exerciseName] || [];

  for (const similarName of similarList) {
    const lastLog = _findLastLog(similarName, recentLogs);
    if (lastLog && lastLog.weight) {
      // #11 unit-aware cross-equipment + #12 classifyPattern within-family skew (leg
      // press ≫ squat) on this legacy raw-kg path too, for parity with coldStartTransfer.
      const multiplier = getSimilarityMultiplier(exerciseName, similarName,
        (n) => getExerciseMetadata(n)?.equipment_type, (n) => classifyPattern(n));
      const estimated = lastLog.weight * multiplier;
      const rounded = roundToEquipmentWeight(estimated, exerciseName);
      return {
        kg: rounded,
        weight: rounded,
        repsTarget: 10,
        reps: 10,
        sets: 3,
        rir: 3,
        status: 'INIT',
        statusColor: 'var(--text3)',
        statusLabel: '🟡 Pornire estimata',
        isInitial: true,
        rationale: `Pornim de la ${similarName} · ${lastLog.weight} kg cu ajustare ×${multiplier}`,
        confidence: 0.7
      };
    }
  }

  // Fallback — no exact log, no similar-exercise log. Scale the starting weight
  // by the user's PROFILE (bodyweight + sex + experience) instead of returning
  // the bare equipment floor. The flat-floor fallback gave EVERY user (including
  // a 110kg trained lifter) the equipment minimum — the cold-start "Flat DB
  // Press 10kg" bug. suggestStartWeight applies a conservative per-movement
  // bodyweight coefficient (RIR + AaFriction recalibrate after the first set),
  // floored at the population prior, then we snap to the equipment stack (which
  // enforces the never-below-floor / never-absurd clamp).
  const bw = ctx && Number(ctx.bodyweightKg);
  const hasBw = !!bw && Number.isFinite(bw) && bw > 0;
  let fallbackKg;
  if (hasBw) {
    const experience = (ctx && typeof ctx.experience === 'string' && ctx.experience) || 'beginner';
    const scaled = suggestStartWeight(exerciseName, experience, {
      bodyweightKg: bw,
      sex: ctx ? ctx.sex : undefined,
    });
    // Snap to a real equipment value, then never below the equipment minimum.
    fallbackKg = Math.max(roundToEquipmentWeight(scaled, exerciseName), _minWeightForExercise(exerciseName));
  } else {
    // No bodyweight available → legacy conservative equipment minimum (unchanged).
    fallbackKg = _minWeightForExercise(exerciseName);
  }
  return {
    kg: fallbackKg,
    weight: fallbackKg,
    repsTarget: 10,
    reps: 10,
    sets: 3,
    rir: 3,
    status: 'INIT',
    statusColor: 'var(--text3)',
    statusLabel: '🟡 Pornim conservator',
    isInitial: true,
    rationale: 'Greutate de pornire · Recalibram dupa primul set',
    confidence: 0.4
  };
}

/**
 * @param {string} name
 * @param {Array<{logs?: Array<{ex?: string, w?: number, reps?: number | string}>}>} recentLogs
 */
function _findLastLog(name, recentLogs) {
  for (const session of recentLogs) {
    const logs = session.logs || [];
    const log = logs.find((l) => l.ex === name);
    if (log) return { weight: log.w, reps: log.reps };
  }
  return null;
}

/** @param {string} exerciseName */
function _minWeightForExercise(exerciseName) {
  /** @type {Record<string, string>} */
  const equipMap = {
    'Cable Curl': 'matrix_cable', 'Preacher Curl': 'matrix_cable',
    'Hammer Curl': 'dumbbell', 'Overhead Triceps': 'matrix_cable',
    'Pushdown': 'matrix_cable', 'Rear Delt Fly': 'pec_deck',
    'Face Pulls': 'matrix_cable', 'Lateral Raises (cable)': 'matrix_cable',
    'Cable Fly': 'matrix_cable', 'Leg Press': 'leg_press_plates'
  };
  /** @type {Record<string, number>} */
  const minByEquip = {
    'dumbbell': 7, 'matrix_cable': 5, 'bailib_stack': 5,
    'pec_deck': 18, 'leg_machine': 10, 'leg_press_plates': 20
  };
  const equip = equipMap[exerciseName] || (COMPOUND_EX.includes(exerciseName) ? 'bailib_stack' : 'matrix_cable');
  return minByEquip[equip] || 10;
}
