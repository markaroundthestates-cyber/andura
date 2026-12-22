// Engine #1 Periodization V1 — public API per ADR 026 §9.1 + ADR 018 §2.
//
// Pure function `evaluate(ctx) → PeriodizationResult` total + deterministic +
// async-capable (DP-2). ZERO side effects per ADR 030 D2 thin scope.
//
// Wire-up Faza 3 STRANGLER post engines #1-#8 V1 LANDED — separate task.
// V1 implementation acest task tactical pure-function module only.
//
// Source: 03-decisions/_FROZEN/026-offline-coaching-decision-tree-exhaustive.md §9.1

import {
  computePhase,
  volumeMultiplierForPhase,
  intensityMultiplierForPhase,
  resolveTrigger,
} from './mesocycle.js';
import {
  resolvePersonaId,
  resolveGoalId,
  resolveExperienceId,
  computeVolumeMap,
} from './volumeLandmarks.js';
import { readLearnedVolume } from './learnedVolume.js';
import { BEGINNER_VOLUME_V2_MODIFIERS, BEGINNER_OLDER_AGE_MIN } from './constants.js';
import { isEnabled } from '../../util/featureFlags.js';
import {
  computeMacrocycleBlock,
  effectiveBlockScaling,
} from './macrocycle.js';
import {
  emitConstraintObject,
  intensityCorridorForGoal,
  enforceHardCapIntensity,
} from './crossEngineHooks.js';

export const ENGINE_ID = 'periodization';

// ── #76 deloadBias → deload CADENCE (energy→volume work, dp_energy_volume_v1) ──
// energyVolumeFactor (dp/ceiling.js) surfaces a deloadBias ∈ [0,1] — a deeper /
// sustained energy DEFICIT warrants deloads MORE OFTEN. The volume + RIR halves of
// that signal are already wired (compose.ts scaleSetsByEnergy + shiftRirBand); the
// CADENCE half was surfaced-but-dropped (DEADCODE-AUDIT / spec §9). This consumes
// it: a STRONG sustained-deficit bias pulls the calendar deload FORWARD by one week
// (PEAK W3 → DELOAD), so a hard cut deloads sooner instead of grinding the PEAK week
// into a deeper hole. Bounded — it can ONLY pull a deload that the W4 calendar would
// fire anyway one week earlier (never deepens it, never moves it >1 week, never adds
// a deload outside the mesocycle). Threshold ≈ a sustained ≥24% deficit (deloadBias
// reaches ~0.76 there; energyVolumeFactor t-curve, ceiling.js). DESIGN PROPOSAL knob
// — sim-swept, not invented (mirrors the ceiling.js cut-band caveat).
export const DELOAD_BIAS_PULL_FORWARD = 0.75;

/**
 * Compute confidence level based on ctx data completeness.
 *
 * @param {Object} input
 * @param {boolean} input.hasUser
 * @param {boolean} input.hasRecentSessions
 * @param {boolean} input.hasMacrocycleAnchor
 * @returns {'low'|'medium'|'high'}
 */
function computeConfidence({ hasUser, hasRecentSessions, hasMacrocycleAnchor }) {
  let score = 0;
  if (hasUser) score += 1;
  if (hasRecentSessions) score += 1;
  if (hasMacrocycleAnchor) score += 1;
  if (score >= 3) return 'high';
  if (score === 2) return 'medium';
  return 'low';
}

/**
 * Evaluate Periodization Engine #1 per ADR 026 §9.1 spec V1.
 *
 * Total function: NEVER throws. Insufficient ctx → returns valid
 * PeriodizationResult cu tier 'none', confidence 'low', signals empty.
 *
 * Deterministic: identical ctx → identical output. ZERO Date.now / Math.random.
 *
 * Pure: NO side effects (NO localStorage / Firebase / mutation of ctx).
 *
 * @param {import('../../coach/orchestrator/types.js').EngineContext} [ctx]
 * @returns {Promise<import('./types.js').PeriodizationResult>}
 */
export async function evaluate(ctx) {
  /** @type {string[]} */
  const signals = [];
  /** @type {Object} */
  const trace = {};

  // Defensive ctx unpacking — total function semantics
  const safeCtx = ctx && typeof ctx === 'object' ? ctx : {};
  const user = safeCtx.user && typeof safeCtx.user === 'object' ? safeCtx.user : {};
  const recentSessions = Array.isArray(safeCtx.recentSessions) ? safeCtx.recentSessions : [];
  const profileTier = typeof safeCtx.profileTier === 'string' ? safeCtx.profileTier : null;
  const meta = safeCtx.meta && typeof safeCtx.meta === 'object' ? safeCtx.meta : {};

  const personaId = resolvePersonaId(user);
  const goalId = resolveGoalId(user);
  // §experience-volume 2026-06-07 — scale the starting weekly volume by training
  // experience so a beginner starts near MEV (recovery + adherence room) instead
  // of the full advanced dose. Composed multiplicatively with persona + goal.
  const experienceId = resolveExperienceId(user);
  // §beginner-volume-v2 2026-06-13 (dp_beginner_volume_v2, default ON) — a LOWER
  // beginner volume scalar so a high-frequency novice lands in the evidence-based
  // band (~10-12 emphasized / ~60-70 total weekly sets) instead of the 0.70-driven
  // ~88-96 total. Resolved here (the only computeVolumeMap caller) so the static
  // EXPERIENCE_MODIFIERS table is untouched (fp pins the flag OFF → 0.70 →
  // byte-identical). Only fed for a BEGINNER; older beginners (age ≥ 60) take the
  // more conservative `older` notch. The per-group MEV floor still binds below.
  const beginnerScalar =
    experienceId === 'incepator' && isEnabled('dp_beginner_volume_v2')
      ? (Number(user.age) >= BEGINNER_OLDER_AGE_MIN
          ? BEGINNER_VOLUME_V2_MODIFIERS.older
          : BEGINNER_VOLUME_V2_MODIFIERS.default)
      : undefined;
  trace.personaId = personaId;
  trace.goalId = goalId;
  trace.experienceId = experienceId;
  trace.beginnerScalar = beginnerScalar ?? null;

  // Macrocycle position from elapsed weeks (orchestrator passes via meta)
  const weeksElapsed = Number(meta.weeksElapsed);
  const hasMacrocycleAnchor = Number.isFinite(weeksElapsed) && weeksElapsed >= 0;
  const block = computeMacrocycleBlock(hasMacrocycleAnchor ? weeksElapsed : 0, goalId);
  trace.block = block;

  // Effective block scaling (Maria adaptive override applied)
  const { scaling, gateSignals } = effectiveBlockScaling({
    mesocycleIdx: block.mesocycleIdx,
    personaId,
    profileTier,
    recentSessions,
  });
  signals.push(...gateSignals);
  trace.blockScaling = scaling;

  // #76 deloadBias cadence pull-forward (dp_energy_volume_v1). A strong sustained
  // deficit bias on the PEAK week (W3) advances the deload one week early. Flag OFF
  // OR bias below threshold OR not on W3 → weekInMesocycle unchanged → byte-identical
  // phase. Only EVER W3→W4-equivalent (PEAK→DELOAD); never touches W1/W2 (too early
  // to deload) nor W4 (already deload). The deficit-deload still rides the SAME
  // CALENDAR deload machinery + multipliers — it just lands a week sooner.
  const deloadBias = Number(meta.deloadBias);
  const biasHigh =
    isEnabled('dp_energy_volume_v1') &&
    Number.isFinite(deloadBias) &&
    deloadBias >= DELOAD_BIAS_PULL_FORWARD;
  // dp_deload_pull_latch_v1 (Codex audit 12-15, program #7) — the builder decides the pull
  // ONCE per mesocycle (meta.deloadPulledThisMeso, latched on its first W3 day): the day's
  // bias flipped around the threshold and ran deload → load → deload in three days. When
  // present it wins over today's bias for both the W3 pull and the W4 "consumed".
  const pulls = typeof meta.deloadPulledThisMeso === 'boolean' ? meta.deloadPulledThisMeso : biasHigh;
  // dp_deload_no_chain_v1 — a reactive deload just ran: this scheduled one is not repeated.
  const alreadyRested = meta.scheduledDeloadDone === true;
  const biasPullsForward = pulls && block.weekInMesocycle === 3 && !alreadyRested;
  // dp_deload_pull_consumes_w4_v1 (founder live 2026-08-28) — the W3 pull-forward
  // means the deload lands a week SOONER, not an EXTRA week: with a sustained
  // deficit the bias stays high, so W3 deloaded AND then calendar W4 deloaded
  // again = a 2-week back-to-back double-deload every mesocycle (founder replay:
  // minus 08-13→08-24 continuous). ON + bias high + real W4 → the deload already
  // happened in W3 → treat W4 as the post-deload W1-equivalent (LOAD). Flag OFF /
  // bias low → calendar W4 deloads exactly as before (byte-identical; parent
  // dp_energy_volume_v1 is pinned OFF in fp, so fp never reaches this branch).
  const biasConsumedW4 =
    pulls && block.weekInMesocycle === 4 && isEnabled('dp_deload_pull_consumes_w4_v1');
  const reactiveConsumedW4 = alreadyRested && block.weekInMesocycle === 4;
  const effectiveWeekInMeso = biasPullsForward ? 4 : biasConsumedW4 || reactiveConsumedW4 ? 1 : block.weekInMesocycle;
  if (biasPullsForward) {
    signals.push('deload_cadence_pull_forward_w3_to_w4_energy_deficit_bias_76');
  }
  if (biasConsumedW4) {
    signals.push('deload_cadence_w4_consumed_by_w3_pull_no_back_to_back');
  }
  if (alreadyRested) signals.push('scheduled_deload_skipped_reactive_just_ran');
  trace.deloadBias = Number.isFinite(deloadBias) ? deloadBias : null;
  trace.biasPullsForward = biasPullsForward;

  // Phase + multipliers
  const phase = computePhase(effectiveWeekInMeso);
  const phaseVolMul = volumeMultiplierForPhase(phase);
  const phaseIntMul = intensityMultiplierForPhase(phase);
  trace.phase = phase;
  trace.phaseVolMul = phaseVolMul;
  trace.phaseIntMul = phaseIntMul;

  // Trigger hierarchy resolution (EARLY_SAFETY > EXTENSION_MARIUS > CALENDAR)
  const earlySafetyTriggered = meta.earlySafetyTriggered === true;
  const consecutiveExtensions = Number(meta.consecutiveExtensions) || 0;
  const triggerInfo = resolveTrigger({
    earlySafetyTriggered,
    personaId,
    recentSessions,
    consecutiveExtensions,
  });
  signals.push(...triggerInfo.signals);
  trace.trigger = triggerInfo.trigger;

  // Deload window emission per Cluster 1 + Cluster 2 trigger source
  /** @type {import('./types.js').DeloadWindow} */
  let deloadWindow = null;
  if (triggerInfo.trigger === 'EARLY_SAFETY') {
    deloadWindow = { trigger: 'EARLY_SAFETY', days: 7 };
  } else if (phase === 'DELOAD' && triggerInfo.trigger !== 'EXTENSION_MARIUS') {
    deloadWindow = { trigger: 'CALENDAR', days: 7 };
  } else if (triggerInfo.trigger === 'EXTENSION_MARIUS') {
    deloadWindow = null; // extension granted — no deload this week
    signals.push('marius_extension_granted_no_deload');
  }
  trace.deloadWindow = deloadWindow;

  // Volume map computation (Israetel × persona × goal × scaling × phase)
  const recoveryGreen = safeCtx.recoveryGreen === true || (safeCtx.recovery && safeCtx.recovery.green === true);
  const recoveryStrength = (safeCtx.recovery && safeCtx.recovery.strength) || undefined;
  // F6b V1 #10 — the per-user LEARNED MEV/MAV band (dp_learned_volume_v1, default
  // OFF). readLearnedVolume returns null when the flag is OFF or there's no learned
  // data → the `?? baseline` fallback in computeMuscleVolumeTarget = byte-identical
  // to the static Israetel table. The orchestrator may also pre-inject it via
  // meta.learnedVolume (preferred when present, e.g. a future pure-context path).
  const learned =
    (safeCtx.meta && typeof safeCtx.meta === 'object' && safeCtx.meta.learnedVolume) || readLearnedVolume() || undefined;
  const volumeMap = computeVolumeMap({
    personaId,
    goalId,
    experienceId,
    beginnerScalar,
    blockScaling: scaling,
    phaseVolumeMul: phaseVolMul,
    recoveryGreen,
    recoveryStrength,
    learned,
  });
  trace.volumeMap = volumeMap;

  // Intensity corridor (goal-derived, hard-capped 90% 1RM, phase-multiplied)
  const baseCorridor = intensityCorridorForGoal(goalId);
  const phaseAdjustedCorridor = enforceHardCapIntensity({
    floor:   baseCorridor.floor * phaseIntMul,
    ceiling: baseCorridor.ceiling * phaseIntMul,
  });
  trace.intensityCorridor = phaseAdjustedCorridor;

  // Constraint Object emitted via Cluster 5 cross-engine hooks
  const constraintObject = emitConstraintObject({
    phase,
    volumeMap,
    intensityCorridor: phaseAdjustedCorridor,
    deloadWindow,
  });
  trace.constraintObject = constraintObject;

  /** @type {import('./types.js').PeriodizationBlueprint} */
  const blueprint = {
    mesocycle_phase:      phase,
    volume_target_pct:    volumeMap,
    intensity_target_pct: phaseAdjustedCorridor,
    macrocycle_block:     block,
    deload_window:        deloadWindow,
  };

  const confidence = computeConfidence({
    hasUser: Object.keys(user).length > 0,
    hasRecentSessions: recentSessions.length > 0,
    hasMacrocycleAnchor,
  });

  // Tier semantic per ADR 018 §2 enum: 'none' / 'LOW' / 'MED' / 'HIGH'
  // V1 default 'MED' when computed; 'none' when ctx empty (no user info)
  const tier = Object.keys(user).length === 0 ? 'none' : 'MED';

  return {
    id:               ENGINE_ID,
    tier,
    confidence,
    signals,
    recommendations:  [],   // V1 empty — Hook 1-4 Constraint Object emission via meta; downstream engines consume
    trace,
    meta:             blueprint,
  };
}
