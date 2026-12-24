// ══ SCHEDULE ADAPTER AGGREGATE — userState builder concern ════════════════
// Hygiene split (barrel re-export, zero behavior change): the builder-layer
// signal-completion helpers (energyDirection / weekIdx / bf / phase) + the
// SINGLE buildUserStateForPipeline overlay live here. buildUserStateForPipeline
// is re-exported by scheduleAdapterAggregate.ts; estimateBfFraction now lives in
// the ./bodyComp leaf and is re-exported through here → the public API is
// unchanged. readinessScoreForUser is consumed cross-module by the
// compose concern (export added for the sibling import; NOT in the barrel surface).

import { useWorkoutStore } from '../stores/workoutStore';
import type { LastSessionSummary } from '../stores/workoutStore';
import { SESSIONS_HISTORY_MAX, TRAINING_START_KEY } from '../stores/workoutStore.logic';
import { useOnboardingStore } from '../stores/onboardingStore';
import { useAerobicStore } from '../stores/aerobicStore';
import { MS_PER_DAY } from '../../constants.js';
import { now as clockNow } from '../../engine/clock.js';
import { getTodayReadiness } from '../../engine/readiness.js';
import { readinessWithFuel } from './fuel';
import { sessionsWithoutFinishers, withoutFinishers } from '../../engine/dp/finishers.js';
import { doneVolumeByGroupThisWeek } from '../../engine/schedule/intraWeekVolume.js';
import { getMissingEquipment, getWeekStartIso, primaryEmphasizedGroup } from '../../engine/schedule/scheduleAdapter.js';
import { availableEquipmentFor } from '../../engine/schedule/scheduleAdapter/availableEquipment.js';
import { equipmentAllowsLift } from '../../engine/sessionBuilder.js';
import { isEnabled } from '../../util/featureFlags.js';
import { DB } from '../../db.js';
import { resolvePersonaId, resolveGoalId } from '../../engine/periodization/volumeLandmarks.js';
import { computeMacrocycleBlock } from '../../engine/periodization/macrocycle.js';
import { DELOAD_BIAS_PULL_FORWARD } from '../../engine/periodization/index.js';
import { lightWeekGap } from '../../engine/deload/lightWeekGap.js';
import { estimateBfFraction, measuredBfPercent } from './bodyComp';
import { useProgresStore, latestBodyMeasurements } from '../stores/progresStore';
import { detectSubRecoveryDrift } from '../../engine/dp/subRecoveryDrift.js';
import { classifyPerformanceDip } from '../../engine/dp/dipClassifier.js';
import { computeACWR } from '../../engine/muscleRecovery.js';
import { calculateFatigueScore } from '../../engine/fatigue.js';
import { computeAdherence } from '../../engine/adherence.js';
import { energyVolumeFactor } from '../../engine/dp/ceiling.js';
import { detectStrongPerformance } from '../../engine/dp/performanceSignal.js';
import { resolveEnergyMagnitude } from './engineWrappers.nutrition';
import { absGateOpen, absSessionsBefore } from '../../engine/schedule/absDirect.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { DP } from '../../engine/dp.js';
import { isRung } from '../../engine/dp/bodyweightLadder.js';
import { OWN_BODY } from '../../engine/dp/barReady.js';
import { isBodyweightExercise } from '../../engine/bodyweightLoad.js';
import { mayHoldMachineRows } from '../../engine/dp/bodyAdded.js';
import { canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { resolveBehavioralTier } from '../../coach/orchestrator/utilities/convergenceGuard.js';
import {
  getCurrentWeightKg,
  readUserMaintenanceTDEE,
  readUserWeightKg,
  computeProteinTargetG,
} from './userTdee';
import { toEngineSession } from './scheduleAdapterAggregate.session';
import type { EngineSession } from './scheduleAdapterAggregate.session';
import {
  deriveInjurySignal,
  INJURY_LOOKBACK_DAYS,
  PAIN_CDL_KEY,
} from './scheduleAdapterAggregate.injury';
import type { PainCdlEntryRead } from './scheduleAdapterAggregate.injury';

// ── Builder-layer signal completion (energyDirection / weekIdx / bf / phase) ──
// Every helper below is PURE. They feed the SINGLE buildUserStateForPipeline
// overlay so the live engines that read recentSessions[*] / user / meta stop
// running on defaults. All degrade safe-absent (engines Number.isFinite /
// typeof-guard every field) → conservative baseline when a source is missing.

// energyEmoji (persisted traffic-light) → deload ENERGY_DIRECTION vocabulary
// (deload/constants.js: {UP,DOWN,NONE}). green->UP, yellow->NONE, red->DOWN.
// ONE persisted source (energyEmoji on the summary), the deload word derived at
// the boundary — NOT a third persisted copy.
const EMOJI_TO_DIRECTION: Readonly<Record<string, string>> = {
  green: 'UP',
  yellow: 'NONE',
  red: 'DOWN',
};

// Persisted last-change timestamp for the behavioral tier (dp_behavioral_tier_v1
// hysteresis — the profileTier_lastChange_ts field hint). Set only when the
// resolved tier actually moves; read on the next run to stop the tier yo-yoing.
const PROFILE_TIER_TS_KEY = 'profileTier_lastChange_ts';
// The tier that change moved to, written once with the stamp; the window holds it.
// Device-local like the stamp (neither is in the firebase.js sync lists).
const PROFILE_TIER_CHANGE_TIER_KEY = 'profileTier_lastChange_tier';

/**
 * Audit HIGH — readiness score cu tinta nutritionala REALA per-user (mentenanta
 * + proteine g/kg × greutate), NU flat 2000/180. Acelasi calcul ca
 * engineWrappers.getUserReadinessScore, inlinat aici ca sa NU cream un import
 * circular (engineWrappers importa deja din acest modul). Threadeaza targets in
 * engine; cold-start fara onboarding → null → engine cade pe flat.
 */
export function readinessScoreForUser(): number | null {
  const targetKcal = readUserMaintenanceTDEE();
  const targetProt = computeProteinTargetG(readUserWeightKg());
  return readinessWithFuel(targetKcal, targetProt);
}

/**
 * Audit MED — emoji-ul de energie de AZI (din EnergyCheck) → traffic-light
 * pentru engine-ul Energy Adjustment (resolveEmojiState citeste meta.energyEmoji
 * 'green'|'yellow'|'red'). EnergyCheck persista readiness 1-5 (saveReadiness);
 * il mapam pe banda traffic-light (mirror EnergyCheck intensity + EMOJI_TO_DIRECTION):
 *   5 (excelent) / 4 (bine) → green (UP)
 *   3 (normal)             → yellow (NONE)
 *   2 (slabit) / 1 (obosit) → red (DOWN)
 * Fara energy-check azi → undefined (engine ramane inert pe sesiunea curenta,
 * NU fabricam un semnal). Reads readiness store → I/O boundary.
 */
function readTodayEnergyEmoji(): string | undefined {
  const r = getTodayReadiness();
  if (r == null || !Number.isFinite(r)) return undefined;
  if (r >= 4) return 'green';
  if (r === 3) return 'yellow';
  if (r >= 1) return 'red';
  return undefined;
}

// 4-week mesocycle cycle length (mesocycle.isMariusDualSignalGreen requires
// weeks 1,2,3,4 present). Matches generator weekIdx = (i % 4) + 1.
const MESOCYCLE_WEEKS = 4;

/**
 * Earliest session timestamp = training start anchor. undefined when no
 * sessions yet (a brand-new user has no training history).
 * dp_meso_anchor_cap_v1 — a full history (SESSIONS_HISTORY_MAX) has lost its head: its
 * oldest session moves forward with every finish, so the week count stood still. There the
 * anchor is the start kept when the cap first dropped a session (archiveOverflowSessions),
 * or, on a device that pulled a full history, the end of onboarding (synced).
 */
function trainingStartTs(
  sessions: ReadonlyArray<LastSessionSummary>,
): number | undefined {
  let earliest = Infinity;
  for (const s of sessions) {
    const ts = Number(s?.ts);
    if (Number.isFinite(ts) && ts < earliest) earliest = ts;
  }
  if (sessions.length >= SESSIONS_HISTORY_MAX && isEnabled('dp_meso_anchor_cap_v1')) {
    const start = DB.get<number>(TRAINING_START_KEY) ?? useOnboardingStore.getState().completedAt;
    if (typeof start === 'number' && start > 0 && start < earliest) earliest = start;
  }
  return Number.isFinite(earliest) ? earliest : undefined;
}

/**
 * Whole training weeks from the start anchor to `ts`. Flag on: calendar weeks
 * from the Monday of the first session (local midnight, days rounded so DST
 * shifts never move a boundary) — a Monday-morning session opens the new week.
 * Flag off: 7-day windows from the first log's exact weekday+hour.
 */
function weeksSinceStart(startTs: number, ts: number): number {
  if (!isEnabled('dp_meso_week_monday_v1')) return Math.floor((ts - startTs) / (7 * MS_PER_DAY));
  const monday = new Date(startTs);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const day = new Date(ts);
  day.setHours(0, 0, 0, 0);
  return Math.floor(Math.round((day.getTime() - monday.getTime()) / MS_PER_DAY) / 7);
}

/**
 * The mesocycle week (1-4) the plan runs today: the same anchor and block math
 * as meta.weeksElapsed → periodization, for labels shown outside the plan (the
 * Progres strip counted sessions / 3 and disagreed with the deload week).
 */
export function mesocycleWeekNow(
  sessions: ReadonlyArray<LastSessionSummary>,
  goal: unknown,
  now: number = clockNow(),
): 1 | 2 | 3 | 4 {
  const startTs = trainingStartTs(sessions);
  const weeks = startTs === undefined ? 0 : Math.max(0, weeksSinceStart(startTs, now));
  return computeMacrocycleBlock(weeks, resolveGoalId(typeof goal === 'string' ? { goal } : {})).weekInMesocycle;
}

/**
 * Derive a session's mesocycle weekIdx (1-4) from its age relative to the
 * training start, modulo the 4-week cycle. No stateful counter — survives gaps
 * honestly (a break advances the modulo, matching real mesocycle drift).
 * undefined when the start anchor is unknown (single/no-timeline). Pure.
 */
function deriveWeekIdx(
  sessionTs: number,
  startTs: number | undefined,
  now: number,
): number | undefined {
  if (!Number.isFinite(sessionTs) || startTs === undefined) return undefined;
  const ts = Math.min(sessionTs, now);
  const weeks = weeksSinceStart(startTs, ts);
  if (!Number.isFinite(weeks) || weeks < 0) return undefined;
  return (weeks % MESOCYCLE_WEEKS) + 1;
}

// estimateBfFraction moved to ./bodyComp (leaf) to sever the nutrition→aggregate
// circular edge (madge hard-gate). Re-exported here so the barrel public surface
// (scheduleAdapterAggregate.ts) is unchanged.
export { estimateBfFraction } from './bodyComp';

/**
 * Profile tier from onboarding experience (specialization Gate 2 reads T1+).
 * incepator->T0 (calibration-window noise), intermediar->T1, avansat->T2. null
 * when experience missing → engine resolveTier returns null → conservative
 * baseline (specialization stays gated). Pure.
 */
/**
 * Distinct EN exercise names the user has logged with a weight (the PR-anchor
 * set for WP-4 selection). Reads the same `logs` channel DP.getLogs consumes.
 * Pure-ish (reads persisted DB only). Returns [] when nothing logged.
 */
function distinctLoggedExerciseNames(): string[] {
  const logs =
    ((DB.getShared ? DB.getShared('logs') : DB.get('logs')) as Array<{ ex?: string; w?: number }> | null) ?? [];
  const names = new Set<string>();
  for (const l of logs) {
    if (l && typeof l.ex === 'string' && l.ex && l.w) names.add(l.ex);
  }
  return [...names];
}

/** A persisted set row from the `logs` channel (EN engineName key). */
type LogRow = { ex?: string; w?: number; reps?: number | string; ts?: number; session?: number };

// How many most-recent distinct sessions feed the Specialization recent window
// (consensus B2 last-12-sessions, weaknessConsumer.js:144-164).
const SPECIALIZATION_RECENT_SESSIONS = 12;

/**
 * Specialization weakness-detector inputs (specialization/index.js:200-201).
 * Reads the SAME persisted `logs` channel distinctLoggedExerciseNames + DP
 * consume — native `{ex (EN), w, reps, ts, session}` shape (workoutStore.logic.ts:
 * 124-137). Passed THROUGH UNCHANGED: the detector wants exactly `{ex,w,reps}`
 * keyed on the EN name, so NO remap / NO EN-RO translation.
 *   - lifetime = full logs.
 *   - recent = rows whose `session` ∈ the 12 most-recent distinct session anchors
 *     (consensus requires recent ∧ lifetime to converge on the same top-1 weak
 *     group or Specialization defers — both windows MUST be fed).
 * Pure (reads persisted DB only). Empty → {lifetime:[], recent:[]} → engine stays
 * at its conservative no-target baseline (NU a fabricated signal).
 * Perf (2026-12-19, A13): the shared READ-ONLY parse (DB.getShared) — every reader
 * downstream (specialization detector, deload telemetry, ACWR) only reads the rows;
 * a private DB.get re-parsed the whole log on every compose (5x per Coach tab).
 */
function loggedSetsForWeakness(): { lifetime: LogRow[]; recent: LogRow[] } {
  const lifetime = withoutFinishers(((DB.getShared ? DB.getShared('logs') : DB.get('logs')) as LogRow[] | null) ?? []);
  if (lifetime.length === 0) return { lifetime: [], recent: [] };
  const distinctSessions = [
    ...new Set(
      lifetime
        .map((l) => l?.session)
        .filter((s): s is number => typeof s === 'number' && Number.isFinite(s)),
    ),
  ].sort((a, b) => b - a);
  const recentWindow = new Set(distinctSessions.slice(0, SPECIALIZATION_RECENT_SESSIONS));
  const recent =
    recentWindow.size === 0
      ? []
      : lifetime.filter((l) => typeof l?.session === 'number' && recentWindow.has(l.session));
  return { lifetime, recent };
}

/**
 * I/O boundary for the demonstrated-performance signal (founder live 2026-08-28).
 * The energy modulation reads only the kcal deficit, so a deep cut applies the
 * MAXIMUM protection (−30% volume, +2 RIR, deload pulled forward every mesocycle)
 * even to a user setting PRs and rating most sets `potrivit`. This reads the two
 * durable channels the verdict needs and delegates to the PURE detector.
 *
 * Flag OFF (dp_energy_perf_aware_v1) → null → energyVolumeFactor keeps its legacy
 * single-argument behaviour (byte-identical). Never throws.
 */
export function readStrongPerformanceSignal(now: number): { strong: boolean } | null {
  if (!isEnabled('dp_energy_perf_aware_v1')) return null;
  try {
    const logs = ((DB.getShared ? DB.getShared('logs') : DB.get('logs')) as Array<{ ts?: number; rpe?: number }> | null) ?? [];
    const prs = (DB.get('pr-records') as Array<{ ts?: number }> | null) ?? [];
    return detectStrongPerformance(withoutFinishers(logs), prs, now);
  } catch {
    return null; // never block a plan on a telemetry read
  }
}

export function tierForExperience(experience: unknown): 'T0' | 'T1' | 'T2' | null {
  switch (experience) {
    case 'incepator':
      return 'T0';
    case 'intermediar':
      return 'T1';
    case 'avansat':
      return 'T2';
    default:
      return null;
  }
}

/**
 * The tier the plan is made for: what he says he is, replaced by what his lifts say once there are
 * sessions (dp_behavioral_tier_v1). The plan and the swap lists read the same one.
 */
export function profileTierNow(prNames: readonly string[] = distinctLoggedExerciseNames(), now = clockNow()): string | null {
  const { experience, sex } = useOnboardingStore.getState().data;
  const seedTier = tierForExperience(experience);
  if (!isEnabled('dp_behavioral_tier_v1')) return seedTier;
  const lastChangeTs = DB.get<number>(PROFILE_TIER_TS_KEY) ?? null;
  const byLevel = isEnabled('dp_beginner_level_v1');
  const pastBeginner = seedTier === 'T1' || seedTier === 'T2';
  // The body's share of a push-up or a row under the bar is no barbell load: ten push-ups made a beginner
  // woman intermediate. Somebody past beginner leaves out only the machine rows read again with the body.
  const saysLevel = (n: string): boolean => {
    const lift = canonicalLoggedName(n);
    return !(pastBeginner ? mayHoldMachineRows(lift) : isBodyweightExercise(lift));
  };
  const exerciseNames = byLevel ? prNames.filter(saysLevel) : prNames;
  const read = (since: number | null) => resolveBehavioralTier({
    seedTier,
    bodyweightKg: getCurrentWeightKg(),
    sex,
    sessionCount: (useWorkoutStore.getState().sessionsHistory ?? []).length,
    lastChangeTs: since,
    lastChangeTier: DB.get<string>(PROFILE_TIER_CHANGE_TIER_KEY) ?? null,
    now,
    exerciseNames,
    getLogsFor: (ex: string) => DP.getLogs(ex, 12),
    e1RMForSet: (w: number, reps: number | string, rpe: number | undefined, ex: string) =>
      DP.e1RMForSet(w, Number(reps), rpe, ex),
  });
  const res = read(lastChangeTs);
  // A level held since an older version read those sets, with no lift behind it, is not held.
  if (byLevel && seedTier === 'T0' && !res.changed && res.tier !== 'T0' && read(null).tier === 'T0') return 'T0';
  // `changed` is measured against the SEED, so it stays true on every run once the
  // behavioral tier differs from the self-report — re-stamping "now" each plan.
  // Only the stamp's presence gates the hysteresis, so write it once: the churn
  // rewrote storage mid-compose and threw away every cached plan (A13 2026-12-18).
  // The tier it moved to is kept with it: the window holds that tier, so this plan,
  // its sibling days and every later surface agree.
  if (res.changed && res.lastChangeTs !== null && lastChangeTs === null) {
    DB.set(PROFILE_TIER_TS_KEY, res.lastChangeTs);
    DB.set(PROFILE_TIER_CHANGE_TIER_KEY, res.tier);
  }
  return res.tier;
}

/**
 * Lifts above a beginner's level he has done, with or without added weight: his own body on the bar
 * is logged at 0 kg, which distinctLoggedExerciseNames leaves out. A baseline is not a set he did.
 */
export function hardLiftsDone(): string[] {
  const logs = ((DB.getShared ? DB.getShared('logs') : DB.get('logs')) as Array<{
    ex?: string; reps?: number | string; durationSec?: number; baseline?: boolean }> | null) ?? [];
  const done = new Set<string>();
  for (const l of logs) if (l?.ex && !l.baseline && (Number(l.reps) > 0 || Number(l.durationSec) > 0)) done.add(l.ex);
  // Also by the name it has today: an old row may hold the Romanian one. Once per name: a log is thousands of rows.
  const names = new Set([...done].flatMap((n) => [n, canonicalLoggedName(n)]));
  return [...names].filter((n) => n in OWN_BODY || (getExerciseMetadata(n)?.skill_level ?? 'beginner') !== 'beginner');
}

/**
 * Onboarding goal → nutrition phase (BULK/CUT/MAINTAIN), consistent with
 * goalAdaptation basePhaseForGoal/basePhaseForTemplate semantics. Specialization
 * Gate 3 activates on BULK/RECOMP; push-back/RECOMP detection read it. RECOMP is
 * a runtime sub-phase (detected from bf/trainingWeeks downstream), not a base
 * onboarding goal → the builder emits BULK/CUT/MAINTAIN only. null/auto ->
 * undefined (let the engine auto-detect; meta.goalPhase absent = conservative).
 * Pure.
 *
 * Deliberately a SEPARATE map from periodization resolveGoalId →
 * goalAdaptation basePhaseForGoal: those key on the canonical EN goal-id vocab
 * (hipertrofie/recompozitie/sanatate) and never return undefined, whereas this
 * boundary maps the RO onboarding Goal vocab (masa/mentenanta/auto — absent
 * upstream) and MUST emit undefined for 'auto'/null so the engine auto-detects.
 * Routing through the canonical chain would mis-default masa/mentenanta/slabire.
 */
function goalPhaseForGoal(goal: unknown): 'BULK' | 'CUT' | 'MAINTAIN' | undefined {
  switch (goal) {
    case 'forta':
    case 'masa':
      return 'BULK';
    case 'slabire':
      return 'CUT';
    case 'mentenanta':
      // §obiectiv-drop-longevitate 2026-05-28 — 'longevitate' dropped (semantic
      // dup of mentenanta); legacy persisted users migrated via onboardingStore.
      return 'MAINTAIN';
    default:
      return undefined; // 'auto' / null → engine auto-detect
  }
}

// ── F6a — composite deload-trigger telemetry assembly (the PARTIAL seam) ──────
// The deload engine reads its REACTIVE-AA trigger candidates off `meta` (deload/
// index.js:268-272: aaMarkerDirectActive + the energy-down feed). The builder
// previously assembled ONLY recentSessionsForEnergy (the energy candidate); the
// drift/composite candidate + the life-dip suppression were the PARTIAL boundary
// (registry §F6a §7). This assembles them — INERT unless a flag that reads it is
// ON, so with both flags OFF every field below is undefined → the trigger
// hierarchy is byte-identical to today.
//
//   #26 dp_subrecovery_drift_v1 → meta.aaMarkerDirectActive (early under-recovery
//        pre-empts a deload via the AA-trigger slot the engine already reads).
//   #32 dp_dip_classifier_v1    → meta.suppressReactiveDeload (a LIFE_DIP cause
//        suppresses the reactive deload — lifestyle patch, not training fatigue).
//
// PURE on its inputs (a read of the durable `logs` + the existing detectors); no
// DB writes. Returns only the keys whose owning flag is ON.
function buildDeloadTriggerTelemetry(
  logs: ReadonlyArray<{ ex?: string; w?: number; reps?: number | string; rpe?: number; ts?: number }>,
  now: number,
  // #32 LIFE_DIP lifestyle inputs. The caller resolves the REAL signals only when
  // dp_lifedip_inputs_v1 is ON (computeAdherence skipped-count + nutrition deficit);
  // when OFF it passes EXACTLY { closedDaysRecent: 0, kcalShortfall: false } so the
  // classifier sees today's blind inputs → byte-identical (the seam's OFF contract).
  lifestyle: { closedDaysRecent: number; kcalShortfall: boolean },
): { aaMarkerDirectActive?: boolean; suppressReactiveDeload?: boolean } {
  const driftOn = isEnabled('dp_subrecovery_drift_v1');
  const dipOn = isEnabled('dp_dip_classifier_v1');
  if (!driftOn && !dipOn) return {}; // both OFF → no telemetry → byte-identical.

  // Group the flat log into per-exercise newest-first slices (DP.getLogs order)
  // for the detectors. Keyed on the EN canonical engineName (the `ex` field).
  const byEx: Record<string, Array<{ ex: string; w?: number; reps?: number | string; rpe?: number; ts?: number }>> = {};
  for (const l of Array.isArray(logs) ? logs : []) {
    if (!l || typeof l.ex !== 'string' || !l.ex) continue;
    (byEx[l.ex] ??= []).push({ ex: l.ex, w: l.w, reps: l.reps, rpe: l.rpe, ts: l.ts });
  }
  for (const ex of Object.keys(byEx)) {
    (byEx[ex] ?? []).sort((a, b) => Number(b.ts ?? 0) - Number(a.ts ?? 0));
  }

  // e1RM fn only when dp_e1rm_v1 is ON (the drift detector degrades to rating-
  // drift-only otherwise — same graceful-degrade the module documents).
  // dp_drift_cut_rating_only_v1: on a real cut (the same >= 10% deficit band as
  // kcalShortfall below) a lower e1RM at the same load is the deficit, not
  // under-recovery — ratings only (founder 2026-12-03, reactive deload re-armed).
  const mag = isEnabled('dp_drift_cut_rating_only_v1') ? resolveEnergyMagnitude() : null;
  const onRealCut = mag !== null && mag.phase === 'CUT' && mag.severity >= 0.1;
  const strengthFn = isEnabled('dp_e1rm_v1')
    ? (w: number, reps: number | string, rpe?: number, ex?: string): number | null =>
        (DP as unknown as { e1RMForSet: (w: number, reps: number | string, rpe?: number, ex?: string) => number | null })
          .e1RMForSet(w, reps, rpe, ex)
    : null;
  const e1rmFn = onRealCut ? null : strengthFn;
  // dp_drift_held_on_cut_v1: strength cannot vote a deload on a cut, but held strength still clears one.
  const heldFn = onRealCut && isEnabled('dp_drift_held_on_cut_v1') && isEnabled('dp_drift_strength_held_v1') ? strengthFn : null;

  const drift = (driftOn || dipOn)
    ? detectSubRecoveryDrift(byEx, now, e1rmFn as Parameters<typeof detectSubRecoveryDrift>[2], heldFn as Parameters<typeof detectSubRecoveryDrift>[3])
    : { systemic: false };

  const out: { aaMarkerDirectActive?: boolean; suppressReactiveDeload?: boolean } = {};

  // #32 first — classify the dip CAUSE; LIFE_DIP suppresses the reactive deload.
  // The classifier consumes already-computed signals (gap via _returnDeload across
  // the user's logged exercises, ACWR, the #26 drift, fatigue.js sleep/notes). The
  // ACWR-HIGH-forces-FATIGUE guard inside it means a truly fatigued user is never
  // suppressed. Degrades safe (acwr null → not LIFE_DIP) → today's behavior.
  if (dipOn) {
    // Any qualifying training GAP across the user's logged exercises → DETRAINING
    // branch (the existing ramp owns it; the classifier only labels it).
    let returnDeload: { multiplier: number } | null = null;
    for (const ex of Object.keys(byEx)) {
      const rd = DP._returnDeload(ex, now) as { multiplier: number } | null;
      if (rd != null) { returnDeload = rd; break; }
    }
    const acwr = computeACWR(logs, now);
    const fatigue = calculateFatigueScore() as { recommend?: string; sleepBad?: number };
    const dip = classifyPerformanceDip({
      returnDeload,
      acwr,
      drift: { systemic: !!drift.systemic },
      fatigue,
      lifestyle,
    });
    if (dip.suppressDeload) out.suppressReactiveDeload = true;
  }

  // #26 — a systemic drift pattern feeds the AA-trigger candidate so an EARLY,
  // mild deload can PRE-EMPT a crater. If #32 suppressed (LIFE_DIP), the engine
  // zeroes the AA candidates anyway — but the classifier guarantees LIFE_DIP only
  // fires when drift is NOT systemic, so the two never contradict here.
  if (driftOn && drift.systemic) out.aaMarkerDirectActive = true;

  return out;
}

/** Local Monday 00:00 of the training week `now` is in. */
export function weekStartMsAt(now: number): number {
  // dp_week_start_local_v1 — a date-only string parses as UTC midnight: the week opened at
  // 02:00-03:00 on Monday in Romania and on Sunday evening in America.
  const day = getWeekStartIso(new Date(now));
  return new Date(isEnabled('dp_week_start_local_v1') ? `${day}T00:00:00` : day).getTime();
}

/**
 * Build the userState aggregate consumed by getDailyWorkout pipeline.
 * Primary-source slice fields verified (anti-recurrence D027 §5):
 *   - user: useOnboardingStore.data Big 6 + height (age/sex/goal/frequency/
 *     experience/weight/height), plus bfPct (Deurenberg estimate, FRACTION) +
 *     trainingWeeks (from the session timeline). Both estimated at the builder —
 *     NO new onboarding question (honors D078 minimal onboarding); both degrade
 *     safe-absent (Number.isFinite guarded downstream).
 *   - recentSessions: useWorkoutStore.sessionsHistory (newest-first), each mapped
 *     through the PURE toEngineSession then a SINGLE builder-layer overlay that
 *     stamps injury / energyDirection / weekIdx (the signal fields engines read
 *     off recentSessions[*] that toEngineSession cannot honestly derive alone).
 *   - meta: painButtonActive/painAffectedGroups (injury gate) + persona/goalPhase
 *     (specialization Gate 1/3). profileTier (Gate 2) is a top-level field.
 *
 * Every overlay/estimate is sourced from already-persisted data → ZERO migration
 * (derived fields materialize on the next pipeline run). NU fabricate fields care
 * nu există în stores (slip cause D027 §5): absent source → field omitted →
 * engine conservative baseline.
 */
export function buildUserStateForPipeline(): {
  user: Record<string, unknown>;
  recentSessions: ReadonlyArray<unknown>;
  aerobicSessions: ReadonlyArray<unknown>;
  weights: Record<string, unknown>;
  prNames: string[];
  profileTier: string | null;
  /** The level he says he is. */
  saidTier: string | null;
  flags: Record<string, unknown>;
  meta: Record<string, unknown>;
  weekContext: { volumeDone: Record<string, number>; weekStartMs: number; todayIdx: number };
} {
  const onboardingData = useOnboardingStore.getState().data;
  const sessionsHistory = useWorkoutStore.getState().sessionsHistory ?? [];
  // Aerobic CLASSES (aerobicStore) feed the recovery→plan loop: a hard spin class
  // (legs) eases tomorrow's leg budget. The engine reads each session's `type` +
  // `ts`/`date` (mergeAerobicRecovery) — the persisted shape passes straight
  // through. Empty → engine path byte-identical to resistance-only.
  const aerobicSessions = useAerobicStore.getState().sessions ?? [];
  // Route through the injectable engine clock (clock.js). Production: byte-
  // identical to Date.now() (no mock set). A simulated-date journey/test pins
  // the clock so weeksElapsed advances with the simulated arc (periodization
  // wave rotates W4/W8/W12) instead of freezing on the real wall clock.
  const now = clockNow();
  // Live injury safety signal from the Pain CDL channel (DB('pain-cdl')) — the
  // honest persisted source PainButton writes. Feeds BOTH pipeline injury gates
  // that were previously inert (meta:{}):
  //   - specialization Gate 4 reads meta.painButtonActive + meta.painAffectedGroups
  //   - goalAdaptation push-back reads recentSessions[*].injury + .daysAgo
  const injury = deriveInjurySignal(DB.get<PainCdlEntryRead[]>(PAIN_CDL_KEY), now);
  // Training start anchor (earliest session ts) — shared by weekIdx + trainingWeeks.
  const startTs = trainingStartTs(sessionsHistory);
  // sessionsHistory appends newest-tail (workoutStore.finishSession); engine
  // recentSessions consumers slice(0, N) expecting newest-first (types.js:17
  // "ordered desc by date" + mesocycle.js:99/triggerHierarchy.js:246 trailing
  // window). Reverse to newest-first, map each through the PURE toEngineSession,
  // then a SINGLE builder-layer overlay stamps the signal fields that have no
  // honest per-summary source (injury / energyDirection / weekIdx). One overlay
  // map — NU stack a second/third .map(). toEngineSession stays injury/energy/
  // weekIdx-free (purity contract test).
  // dp_finisher_sets_v1 — a finisher neither tires the plan nor makes a lift a usual one.
  const recentSessions = sessionsWithoutFinishers(sessionsHistory, now)
    .slice()
    .reverse()
    .map((s) => toEngineSession(s, now))
    .map((s) => {
      const overlay: Partial<EngineSession> = {};
      // injury:true on sessions inside the lookback window → push-back recent-
      // injury check (reads recentSessions[*].injury, NU meta).
      if (injury.active && s.daysAgo <= INJURY_LOOKBACK_DAYS) overlay.injury = true;
      // energyDirection from the persisted energyEmoji → deload isEnergyDownSustained.
      const direction =
        typeof s.energyEmoji === 'string' ? EMOJI_TO_DIRECTION[s.energyEmoji] : undefined;
      // dp_deload_self_feed_fix_v1 — SEVER the deload self-feed. A persisted red
      // (energyEmoji 'red' → DOWN) is fed back to the deload AA-trigger as a fresh
      // "energy DOWN" data point; but that red may itself be the engine's own
      // deload band reflected back (intensityMod 'minus' → red), so 3 stacked
      // deload reds re-arm the very deload that stamped them — a closed loop the
      // user's upward PRs can't break (founder logged red on 100% of sets while
      // PRing). When ON, a DOWN only counts when the red came from the user's REAL
      // EnergyCheck self-report (energyUserReported). UP/NONE are unaffected — only
      // the self-feeding DOWN path is gated; a genuine 3× user low-energy report
      // STILL triggers the deload. Flag OFF → legacy (any red → DOWN), byte-identical.
      const deDownSelfFeed =
        direction === EMOJI_TO_DIRECTION.red &&
        isEnabled('dp_deload_self_feed_fix_v1') &&
        s.energyUserReported !== true;
      if (direction !== undefined && !deDownSelfFeed) overlay.energyDirection = direction;
      // weekIdx from the session timeline modulo 4 → mesocycle dual-signal.
      const weekIdx = deriveWeekIdx(Number(s.ts), startTs, now);
      if (weekIdx !== undefined) overlay.weekIdx = weekIdx;
      return Object.keys(overlay).length > 0 ? { ...s, ...overlay } : s;
    });
  // Canonical greutate CURENTA: ultima greutate LOGATA > onboarding (sursa unica,
  // audit CRIT). Feed pipeline-ul (bf%/demografice) cu greutatea reala curenta —
  // era inghetata pe onboarding, deci logarea unei greutati nu misca planul.
  const currentWeightKg = getCurrentWeightKg();
  // Audit MED — emoji-ul de energie de AZI (EnergyCheck) pentru engine Energy
  // Adjustment (meta.energyEmoji). undefined cand fara energy-check azi.
  const todayEnergyEmoji = readTodayEnergyEmoji();
  // bfPct as a FRACTION (Deurenberg) — engine thresholds are fractional; a raw
  // percent would false-positive every user (CRITICAL trap, fact 10).
  // dp_bf_measured_v1 — a MEASURED BF (calipers / tape, the value the Progres strip
  // shows) beats the BMI-only Deurenberg the engine used to read (founder 2026-10-23:
  // strip 17.1% Navy vs engine 23.8%; post-weight-loss muscle reads as fat by BMI).
  const measuredPct = isEnabled('dp_bf_measured_v1')
    ? measuredBfPercent({
        sex: onboardingData.sex,
        height: onboardingData.height,
        age: onboardingData.age,
        latest: latestBodyMeasurements(useProgresStore.getState().bodyData ?? []),
      })
    : null;
  const bfPct = measuredPct != null
    ? Math.min(0.6, Math.max(0.03, measuredPct / 100))
    : estimateBfFraction({
        weight: currentWeightKg,
        height: onboardingData.height,
        age: onboardingData.age,
        sex: onboardingData.sex,
      });
  // trainingWeeks from the first-session date (0 when no sessions — a brand-new
  // user IS a newbie). Feeds templates.isNewbieEffect (<=12 weeks).
  const trainingWeeks =
    startTs === undefined
      ? 0
      : Math.max(0, weeksSinceStart(startTs, now));
  // Specialization meta wire (was unset → blocked at Gate 1 persona for EVERY
  // real user). persona = canonical age-based resolvePersonaId (reused, NOT
  // reinvented); profileTier from experience (Gate 2 reads T1+); goalPhase from
  // goal (Gate 3 activates BULK/RECOMP). Absent inputs → conservative baseline.
  const persona = resolvePersonaId(
    onboardingData.age !== null ? { age: onboardingData.age } : {},
  );
  // ── F emphasis = specialization-phase (T2+T4+T5, dp_emphasis_specialization_v1)
  // Route a USER-PICKED muscle-group emphasis into the EXISTING specialization
  // engine: the preset's primary emphasized group becomes the engine's user-picked
  // TARGET (meta.userOverrideWeakGroup — override beats the lagging detector, so
  // the pick is DETERMINISTIC with empty logs), the pick auto-accepts the proposal
  // (meta.userProposalAccepted — the pick IS the accept; anti-paternalism cuts the
  // other way for an explicit opt-in) and bypasses the persona/phase gate
  // (meta.userPickedEmphasis — keeps the injury gate + MRV cap), and the pick-time
  // clock (focusPresetPickedAt) → weeks-elapsed drives the 4-week mesocycle
  // auto-return. ALL gated behind the flag → flag-OFF sets NONE of these meta
  // fields, so buildWeaknessSignal resolves no target and the plan composition is
  // byte-identical to today. balanced / no primary group → also inert.
  const emphasisSpecOn = isEnabled('dp_emphasis_specialization_v1');
  const emphasisTargetGroup = emphasisSpecOn
    ? primaryEmphasizedGroup(onboardingData.focusPreset ?? 'balanced')
    : null;
  const emphasisPickedAt =
    typeof onboardingData.focusPresetPickedAt === 'number' &&
    Number.isFinite(onboardingData.focusPresetPickedAt)
      ? onboardingData.focusPresetPickedAt
      : null;
  // Weeks since the emphasis was picked (clock for computeMesocycleProgress, which
  // exits at >= 4). Floors to 0 for a just-picked emphasis. Absent pick-time → 0
  // (fresh — engine treats elapsed 0 as week 1, never exiting yet).
  const emphasisWeeksElapsed =
    emphasisTargetGroup && emphasisPickedAt !== null
      ? Math.max(0, Math.floor((now - emphasisPickedAt) / (7 * MS_PER_DAY)))
      : 0;
  const goalPhase = goalPhaseForGoal(onboardingData.goal);
  // PR-anchor set for WP-4 selection: distinct exercise names the user has
  // actually logged (weighted set). sessionBuilder prefers these over other
  // candidates so existing users keep visible PR continuity. EN canonical names
  // (logs key on the EN name, same as DP.getLogs / cold-start guidelines).
  const prNames = distinctLoggedExerciseNames();
  const equipment = availableEquipmentFor({ equipmentProfile: onboardingData.equipmentProfile }, getMissingEquipment());
  // Behavioral tier auto-detect (dp_behavioral_tier_v1, default OFF → byte-
  // identical: profileTier stays the self-report). When ON, the REAL training
  // level is inferred from logged behavior (strength relative to bodyweight is
  // the PRIMARY signal) and OVERRIDES the seed in both directions, with the
  // session count gating only the literal cold-start + hysteresis (the persisted
  // profileTier_lastChange_ts) preventing yo-yo. Strength = proof of training age,
  // so the in-app session count never blocks an advanced promotion. The resolved
  // tier flows to the pipeline as the top-level profileTier below (consumed by
  // sessionBuilder via minSessionForTier/tierCeiling/slot caps) — the same seam
  // the self-report drove. The last-change timestamp is persisted (the
  // profileTier_lastChange_ts field hint) so the hysteresis survives across runs.
  const profileTier = profileTierNow(prNames, now);
  // F1 T1 — Specialization weakness-detector inputs (lifetimeLogs + recentLogs).
  // Same persisted `logs` channel, native shape, passed through unchanged.
  const { lifetime: lifetimeLogs, recent: recentLogs } = loggedSetsForWeakness();
  // #32 LIFE_DIP lifestyle inputs (dp_lifedip_inputs_v1, 2026-06-15). The classifier
  // reads closedDaysRecent (>=2 missed → trigger) + kcalShortfall (a real deficit →
  // trigger), but both were fed HARD-CODED zeros at the builder seam, so 2 of its 3
  // lifestyle triggers were DEAD. When ON, resolve the REAL signals here:
  //   - closedDaysRecent = computeAdherence({windowDays:14}).skipped — the recent
  //     missed-session count over the same 2-week window the dip looks back across.
  //   - kcalShortfall = a CUT phase with a meaningful deficit. resolveEnergyMagnitude
  //     returns severity = |kcalTarget − maintenance| / maintenance (a fraction of
  //     maintenance), so the threshold is in deficit-fraction units. 0.10 (~10% under
  //     maintenance) is the principled floor: below ~10% the deficit is negligible
  //     recovery-wise (within day-to-day kcal noise), while a sustained ≥10% deficit
  //     is where impaired recovery / a lifestyle-sourced dip becomes plausible — the
  //     same magnitude band the energy-volume policy (§11) treats as a real cut.
  // OFF → keep EXACTLY { closedDaysRecent: 0, kcalShortfall: false } (byte-identical).
  const KCAL_SHORTFALL_DEFICIT_MIN = 0.1; // ~10% under maintenance → a real cut
  const lifestyle = isEnabled('dp_lifedip_inputs_v1')
    ? (() => {
        const skipped = computeAdherence({ windowDays: 14, nowMs: now }).skipped;
        const mag = resolveEnergyMagnitude();
        const kcalShortfall =
          mag !== null && mag.phase === 'CUT' && mag.severity >= KCAL_SHORTFALL_DEFICIT_MIN;
        return { closedDaysRecent: skipped, kcalShortfall };
      })()
    : { closedDaysRecent: 0, kcalShortfall: false };
  // F6a — composite deload-trigger telemetry (the PARTIAL seam). Both flags OFF →
  // {} → meta byte-identical. #26 sets aaMarkerDirectActive (drift pre-empt), #32
  // sets suppressReactiveDeload (LIFE_DIP suppress). Pure read of `logs`.
  const deloadTelemetry = buildDeloadTriggerTelemetry(
    lifetimeLogs as ReadonlyArray<{ ex?: string; w?: number; reps?: number | string; rpe?: number; ts?: number }>,
    now,
    lifestyle,
  );
  // #76 deloadBias → deload CADENCE (dp_energy_volume_v1). energyVolumeFactor
  // surfaces deloadBias ∈ [0,1] (deeper/sustained deficit → deloads sooner). The
  // volume + RIR halves are wired in compose; the cadence half pulls the CALENDAR
  // deload one week forward in periodization (index.js DELOAD_BIAS_PULL_FORWARD).
  // Flag OFF → energyMagnitude null → deloadBias 0 → omitted → periodization sees
  // no field → byte-identical cadence. Resolved here (the SAME magnitude compose
  // resolves) so the engine's meta carries it BEFORE periodization runs.
  const energyDeloadBias = isEnabled('dp_energy_volume_v1')
    ? (() => {
        const mag = resolveEnergyMagnitude();
        // Performance temper: a thriving user's bias drops below the pull-forward
        // threshold, so the deload stays on its calendar week instead of arriving
        // early every mesocycle. Flag OFF → null → legacy bias.
        return mag ? energyVolumeFactor(mag, readStrongPerformanceSignal(now)).deloadBias : 0;
      })()
    : 0;
  // dp_deload_pull_latch_v1 (Codex audit 12-15, program #7) — the pull-forward is decided
  // ONCE per mesocycle, on its first W3 day: his bias sits on the threshold (saturated
  // deficit, halved by the performance signal), and November ran deload → load → deload in
  // three days. W4 is "consumed" only when W3 really deloaded; no W3 seen → the calendar.
  let deloadPulledThisMeso: boolean | undefined;
  if (isEnabled('dp_energy_volume_v1') && isEnabled('dp_deload_pull_latch_v1')) {
    const goal = onboardingData.goal;
    const blk = computeMacrocycleBlock(trainingWeeks, resolveGoalId(typeof goal === 'string' ? { goal } : {}));
    // dp_deload_latch_meso_start_v1 (Codex fix-review 12-16 prog #3b) — mesocycleIdx is capped
    // at 3, so a 21-week forta block reused the meso-3 latch in weeks 13-21. Key on the real
    // mesocycle of the block (uncapped); the first three keep their old key (no latch reset).
    const mesoN = isEnabled('dp_deload_latch_meso_start_v1')
      ? Math.floor((Math.max(0, Math.floor(Number(trainingWeeks) || 0)) % blk.blockLengthWeeks) / 4) + 1
      : blk.mesocycleIdx;
    const meso = `${blk.blockIdx}:${mesoN}`;
    const latch = DB.get<{ meso?: string; pulled?: boolean }>('meso-deload-pull');
    if (latch && latch.meso === meso && typeof latch.pulled === 'boolean') {
      deloadPulledThisMeso = latch.pulled;
    } else if (blk.weekInMesocycle === 3) {
      deloadPulledThisMeso = energyDeloadBias >= DELOAD_BIAS_PULL_FORWARD;
      DB.set('meso-deload-pull', { meso, pulled: deloadPulledThisMeso });
    } else if (blk.weekInMesocycle === 4) {
      deloadPulledThisMeso = false;
    }
  }
  // dp_deload_no_chain_v1 — is today in a scheduled light week, and did a light one just run?
  const goalId = resolveGoalId(typeof onboardingData.goal === 'string' ? { goal: onboardingData.goal } : {});
  const mesoWeek = computeMacrocycleBlock(trainingWeeks, goalId).weekInMesocycle;
  const weekPulled = deloadPulledThisMeso ?? energyDeloadBias >= DELOAD_BIAS_PULL_FORWARD;
  const inScheduledDeload = mesoWeek === (weekPulled ? 3 : 4);
  const lightGap = isEnabled('dp_deload_no_chain_v1')
    ? lightWeekGap(sessionsHistory, now, inScheduledDeload ? (new Date(now).getDay() + 6) % 7 : -1)
    : { skipScheduled: false, holdReactive: false };
  // Intra-week deficit recovery (D-intra-week 2026-06-04) — DONE working-set volume
  // per Big-11 EN group for the CURRENT microcycle, computed React-side from the
  // RAW sessionsHistory (each LastSessionSummary carries per-exercise `sets`). The
  // engine-mapped recentSessions above may NOT retain per-exercise sets, so the
  // measurement MUST happen here from the raw store. weekStart = the user's
  // training-microcycle anchor (getWeekStartIso(now), Monday-anchored, NOT a
  // corporate calendar week) → ms. doneVolumeByGroupThisWeek counts only sessions
  // in [weekStartMs, now]. Threaded into getDailyWorkout via userState.weekContext,
  // where it is prorated + capped into TODAY's budget (recovery still overrides).
  // Cold start (no sessions this week) → volumeDone {} → makeup no-op downstream.
  const weekStartMs = weekStartMsAt(now);
  const weekContext = {
    volumeDone: doneVolumeByGroupThisWeek(sessionsHistory, weekStartMs, now) as Record<
      string,
      number
    >,
    weekStartMs,
    // The real weekday (Monday = 0): a previewed later day is not a skipped one.
    todayIdx: (new Date(now).getDay() + 6) % 7,
  };
  // dp_abs_direct_v1 (founder 2026-12-14) — direct abs ride the deficit. 'auto' (default)
  // opens the gate under a 5% deficit and closes it above 10%, keeping its last state in
  // between (DB 'abs-gate-open', so a noisy scale does not flap the abs week to week);
  // 'always' / 'off' are the user's own call (Setari > Antrenament). The engine
  // (absDirectToday) picks the day from the ab sessions trained this week BEFORE today.
  const absMode = onboardingData.absMode ?? 'auto';
  let absDirect: { count: number; lastTs: number | null } | null = null;
  if (isEnabled('dp_abs_direct_v1') && absMode !== 'off') {
    let open = true;
    if (absMode === 'auto') {
      open = absGateOpen(resolveEnergyMagnitude(now), DB.get<boolean>('abs-gate-open') === true);
      DB.set('abs-gate-open', open);
    }
    if (open) {
      const dayStart = new Date(now);
      dayStart.setHours(0, 0, 0, 0);
      absDirect = absSessionsBefore(sessionsHistory, weekStartMs, dayStart.getTime(), getExerciseMetadata);
    }
  }
  // dp_abs_off_no_core_v1 (Codex audit 12-15, program #5) — "Niciodata", or the auto gate
  // closed in a deficit (§D171), also keeps the regular core slot of a leg / full day out:
  // the 5% core share still seated a Decline Sit-up on some leg days.
  const noDirectCore = isEnabled('dp_abs_direct_v1') && isEnabled('dp_abs_off_no_core_v1') && absDirect === null;
  return {
    user: {
      age: onboardingData.age,
      sex: onboardingData.sex,
      goal: onboardingData.goal,
      frequency: onboardingData.frequency,
      // Focus selector (D-focus 2026-06-02) — the user's optional LOOK preset.
      // scheduleAdapter shapes volume + split around it; 'balanced' (default) →
      // ZERO change. Threaded like frequency (a setup-once onboarding param).
      focusPreset: onboardingData.focusPreset ?? 'balanced',
      experience: onboardingData.experience,
      // Canonical greutate curenta (ultima logata > onboarding) — audit CRIT.
      weight: currentWeightKg,
      height: onboardingData.height,
      // #81 explicit movement REFUSAL list (e.g. ['squat','deadlift']) → hard pool
      // exclusion in getDailyWorkout. Pass-through of the persisted onboarding field.
      // INPUT-CAPTURE BOUNDARY: the UI to set this is a follow-up; absent → omitted
      // → no exclusion (byte-identical). exactOptionalPropertyTypes: spread conditional.
      ...(Array.isArray(onboardingData.refusedPatterns) && onboardingData.refusedPatterns.length > 0
        ? { refusedPatterns: onboardingData.refusedPatterns }
        : {}),
      // #82 explicit AVAILABLE equipment profile (coarse types, e.g.
      // ['dumbbell','bodyweight'] for a home DB+bench+pull-up setup) → filters the
      // pool to only what the user has. Pass-through of the persisted onboarding field.
      // INPUT-CAPTURE BOUNDARY: the UI to set a home/DB-only profile is a follow-up;
      // absent → omitted → the missing-picker path (byte-identical).
      ...(Array.isArray(onboardingData.equipmentProfile) && onboardingData.equipmentProfile.length > 0
        ? { equipmentProfile: onboardingData.equipmentProfile }
        : {}),
      // Today's "Fara aparate" pick (TimeBudget step) — vacation / home session.
      ...(useWorkoutStore.getState().sessionBodyweightOnly ? { bodyweightOnly: true } : {}),
      // Degrade safe-absent: only set when the estimate/timeline is real.
      ...(bfPct !== undefined ? { bfPct } : {}),
      trainingWeeks,
      ...(absDirect ? { absDirect } : {}),
      ...(noDirectCore ? { noDirectCore: true } : {}),
    },
    recentSessions,
    // Aerobic CLASSES → recovery→plan loop (eases fresh groups, never deepens).
    aerobicSessions,
    weights: {},
    // WP-4 PR-anchor set (sessionBuilder prefers logged names).
    // A beginner keeps the harder lifts he does with his own body. Pull-ups and dips are never out of
    // his pool (dp/barReady.js); the advanced versions of dp/bodyweightLadder.js are the ladder's to give.
    // A set at 0 kg may come from a gym he left: it does not say there is a bar at home.
    prNames: profileTier === 'T1' || profileTier === 'T2' ? prNames : [...new Set([...prNames,
      ...hardLiftsDone().filter((n) => !(n in OWN_BODY) && !(getExerciseMetadata(n)?.skill_level === 'advanced' && isRung(n))
        && equipmentAllowsLift(n, equipment))])],
    // Gate 2 tier (specialization resolveTier reads top-level profileTier).
    profileTier,
    saidTier: tierForExperience(onboardingData.experience),
    flags: {},
    meta: {
      // painButtonActive + painAffectedGroups = specialization injury gate input
      // (activationGating Gate 4) — PRESERVED from the injury wire.
      painButtonActive: injury.active,
      painAffectedGroups: injury.affectedGroups,
      // persona (Gate 1) + goalPhase (Gate 3). Omit goalPhase when undefined
      // (goal 'auto'/null) → engine auto-detect, NU a fabricated phase.
      persona,
      ...(goalPhase !== undefined ? { goalPhase } : {}),
      // Fix #3 — macrocycle anchor (periodization/index.js:85 reads
      // meta.weeksElapsed). Was NEVER set → NaN → hasMacrocycleAnchor=false →
      // every user frozen at macrocycle week 0 forever (block 1 / meso 1 / LOAD).
      // weeksElapsed === trainingWeeks (weeks since the first logged session) —
      // SAME continuous count, single source (NU a second derivation that could
      // drift). Floors to the macrocycle block/mesocycle/phase via
      // computeMacrocycleBlock; advances volume scaling M1→M2→M3 + phase as the
      // user accumulates weeks. 0 for a brand-new user = correct (week 0, LOAD).
      weeksElapsed: trainingWeeks,
      // Fix #6 — reactive deload AA trigger (energy-down sustained). The deload
      // engine reads meta.recentSessionsForEnergy (deload/index.js:218) and
      // isEnergyDownSustained checks the 3 most recent for energyDirection==DOWN
      // (triggerHierarchy.js:244). The builder ALREADY stamps energyDirection on
      // recentSessions[*] (from persisted energyEmoji), but the deload engine
      // reads meta.recentSessionsForEnergy, NOT recentSessions[*] — the
      // field-name mismatch the audit flagged (§2). Pointing the meta field at
      // the same already-stamped array closes it: 3 consecutive red sessions →
      // REACTIVE_AA deload → intensity_modifier → intensityMod 'minus' downstream.
      // NU a new signal — the SAME energyDirection data, surfaced where deload
      // reads it. The composite trigger (performanceDropPct/restTimeMultiplier/
      // rirMismatch) needs CDL telemetry not assembled here — DEFERRED (see report).
      recentSessionsForEnergy: recentSessions,
      // F6a composite deload-trigger telemetry — #26 aaMarkerDirectActive (drift
      // pre-empt) + #32 suppressReactiveDeload (LIFE_DIP suppress). Conditional
      // spread: both flags OFF → {} → these keys are absent → the deload trigger
      // hierarchy reads undefined → byte-identical to today.
      ...deloadTelemetry,
      ...(lightGap.holdReactive ? { suppressReactiveDeload: true } : {}),
      ...(lightGap.skipScheduled ? { scheduledDeloadDone: true } : {}),
      // #76 deloadBias → periodization deload CADENCE. Only set when a real
      // (deficit) bias exists — 0 omitted so periodization reads undefined →
      // byte-identical when the flag is OFF or there's no deficit.
      ...(energyDeloadBias > 0 ? { deloadBias: energyDeloadBias } : {}),
      ...(deloadPulledThisMeso !== undefined ? { deloadPulledThisMeso } : {}),
      // Audit MED — emoji-ul de energie de AZI (EnergyCheck) → engine Energy
      // Adjustment (resolveEmojiState citeste meta.energyEmoji). Era nesetat →
      // engine inert pe sesiunea curenta (green→UP / yellow→NONE / red→DOWN nu
      // contribuiau). Omit cand fara energy-check azi (engine ramane inert onest,
      // NU fabricam semnal). exactOptionalPropertyTypes: spread conditional.
      ...(todayEnergyEmoji !== undefined ? { energyEmoji: todayEnergyEmoji } : {}),
      // F1 T2+T3 — top-level meta.energyDirection (UP/NONE/DOWN), derived from
      // TODAY's energyEmoji via the SAME EMOJI_TO_DIRECTION map the per-session
      // stamping uses (NU a second persisted copy). ONE field, FOUR readers:
      // Deload Hook D3 consumeEnergyReadiness (deload/index.js:237), Tempo
      // (tempo/index.js:172,212), Specialization light-coupling
      // (specialization/index.js:233), Warmup (warmup/index.js:196). Deload AA
      // already fired via the recentSessionsForEnergy fallback (:246); this
      // closes the null D3 readiness signal. Omit when no energy-check today
      // (or unmapped emoji) → engines stay at TODAY's conservative baseline,
      // NU a fabricated NONE.
      ...(todayEnergyEmoji !== undefined &&
      EMOJI_TO_DIRECTION[todayEnergyEmoji] !== undefined
        ? { energyDirection: EMOJI_TO_DIRECTION[todayEnergyEmoji] }
        : {}),
      // F1 T1 — Specialization weakness-detector inputs (specialization/index.js:
      // 200-201 buildWeaknessSignal). lifetimeLogs = full `logs`; recentLogs =
      // the last-12-distinct-sessions subset (consensus B2 — recent ∧ lifetime
      // must converge on the same top-1 weak group or Specialization defers, so
      // BOTH windows are fed). Once non-null, target_muscle_group folds into the
      // de-duped weakGroups Set at getDailyWorkout.js:284-287 (a SECOND weakness
      // source alongside getLaggingMuscles; the Set + MRV-capped
      // applyWeaknessAmplification absorb the overlap — see report). Omit when no
      // logs → engine keeps its conservative no-target baseline (NU fabricated).
      ...(lifetimeLogs.length ? { lifetimeLogs, recentLogs } : {}),
      // F emphasis = specialization-phase (T2+T4+T5) — only when the flag is on
      // AND the user picked a non-balanced emphasis with a primary group. These
      // four fields turn the user's LOOK pick into the spec engine's active
      // user-picked block: target (override beats detector), auto-accept (pick =
      // accept), gate bypass (explicit opt-in; injury gate + MRV cap KEPT), and
      // the 4-week meso clock. Conditional spread → flag-OFF / balanced emits NONE
      // → meta byte-identical to today → buildWeaknessSignal resolves no target.
      ...(emphasisTargetGroup
        ? {
            userOverrideWeakGroup: emphasisTargetGroup,
            userProposalAccepted: true,
            userPickedEmphasis: true,
            specializationWeeksElapsed: emphasisWeeksElapsed,
          }
        : {}),
    },
    // Intra-week deficit recovery — DONE volume + microcycle anchor for the engine
    // proration/spread (getDailyWorkout reads userState.weekContext). Computed from
    // RAW sessionsHistory (per-exercise sets); cold start → empty volumeDone.
    weekContext,
  };
}
