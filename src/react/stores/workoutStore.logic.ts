// ══ WORKOUT STORE — Pure logic helpers + constants ═══════════════════════════
// Extracted verbatim from workoutStore.ts (hygiene split, zero behavior change).
// Energy mapping + logs writeback builders + sessionsHistory overflow archive +
// streak day-boundary math. The store (workoutStore.ts) re-exports every symbol
// here so external importers resolve unchanged.

import { DB, todTs } from '../../db.js';
import { archiveSession } from '../lib/dexieMigration';
import { listOf } from '../lib/storeMerge';
import { isEnabled } from '../../util/featureFlags.js';
import { learnRecovery, saveRecoveryConstants, RECOVERY_CONSTANTS_KEY, bodyweightTrendRecoveryFactor } from '../../engine/muscleMap.js';
import { resolveActivePhase } from '../lib/phaseResolution';
import { observeLoggedWeights, saveLaddersFromLoads } from '../../engine/dp/equipmentLadder.js';
import { learnVolumeLandmarks, saveLearnedVolume, LEARNED_VOLUME_KEY } from '../../engine/periodization/learnedVolume.js';
import { learnFatigueCurve, saveFatigueCurve, FATIGUE_CURVE_KEY } from '../../engine/dp/fatigueCurve.js';
import { distillAndPersistBehaviorTuning } from '../../engine/dp/behaviorDistill.js';
import { debugLog } from '../lib/debugLog';
import { formatKg } from '../lib/format';
import { refreshPRRecordsFromLogs, enrichExercisesWithPR, savedBefore } from '../lib/prRecordsWriteback';
import { DELETED_SET_KEY, getTombstones, markTombstones } from '../../util/tombstones.js';
import { correctionMark } from '../../util/correctedRow.js';
import { t } from '../../i18n/index.js';
import { DP } from '../../engine/dp.js';
import { resolveCanonical } from '../../engine/exerciseAliases.js';
import { useOnboardingStore } from './onboardingStore';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { experienceToEngine } from '../lib/scheduleAdapterAggregate.session';
import {
  activeWeekFromOverride,
  activeWeekFromScheduleStore,
  activeWeekForFrequency,
} from '../../engine/schedule/scheduleAdapter/frequencySplit.js';
import { getCalendarOverride } from '../../engine/schedule/scheduleAdapter/calendarOverrideStorage.js';
import { activeGym } from '../../engine/dp/gymProfile.js';
import { dropZeroTries } from '../../engine/dp/zeroTry.js';
import { withoutFinishers } from '../../engine/dp/finishers.js';
import { restWasShort } from '../../engine/dp/shortRest.js';
import { flatDoneFirst } from '../../engine/dp/pressOrder.js';
import { loadOf } from '../../engine/dp/assistedLift.js';
import type {
  SessionIntensityMod,
  EnergyLight,
  LastSessionSummary,
  LogEntry,
  SessionExerciseBreakdown,
  ExerciseHistoryEntry,
  WorkoutState,
} from './workoutStore.types';

// Non-localized paused-session title SENTINEL (NOT user copy). Persisted on the
// pausedSnapshot when pauseSession receives an empty/whitespace title; the
// render boundary (ResumeSessionCard) detects it and substitutes a locale-aware
// label via t() — the store never persists Romanian copy (i18n leak harness).
export const PAUSED_SESSION_UNTITLED = '__paused_session_untitled__';

// Pre-workout readiness bucket → traffic-light, the SAME 1:1 map WorkoutPreview
// uses for its banner (plus = success/up, minus = danger/down, normal =
// neutral). Persisted on the finished session as energyEmoji + energy so the
// live energy engines read a real per-session readiness signal. Pure.
const INTENSITY_MOD_TO_ENERGY: Readonly<Record<SessionIntensityMod, EnergyLight>> = {
  plus: 'green',
  normal: 'yellow',
  minus: 'red',
};

export function energyLightForIntensityMod(mod: SessionIntensityMod): EnergyLight {
  return INTENSITY_MOD_TO_ENERGY[mod];
}

export const LOGS_MAX = 5000;

// ── Per-set coarse rating → numeric RPE (engine signal restoration) ─────────
// The React per-set flow captures only a coarse rating ('usor'/'potrivit'/
// 'greu', ExerciseHistoryEntry.rating) — no numeric RPE. The live engines that
// read DB('logs') (dp.getState lastRPE, fatigue avgRPE) therefore fell to the
// default 7 forever. Map each set's OWN coarse rating to a calibrated RPE via
// the canonical RIR↔RPE identity (RIR+RPE≈10; usor→RIR3 / potrivit→RIR2 /
// greu→RIR1, see scheduleAdapterAggregate RATING_TO_RIR):
//   - potrivit → 7.5: fatigue-neutral ((avgRPE-7.5) term = 0) + dp default-equiv
//   - usor     → 6.5: below neutral, pulls fatigue down, well under increase gate
//   - greu     → 8.5: above neutral, raises fatigue, but stays UNDER dp's
//                     lastRPE>=9 TOO-HEAVY cliff (a single honest hard set must
//                     not auto-flag over-conservative). Literal 10-RIR (=9) would
//                     trip that cliff on every greu set — too aggressive.
// Per-set stamp from each set's own rating — NU propagate one session rating
// onto all sets, NU fabricate per-set variation.
//
// ── TWO HORIZONS, TWO THRESHOLDS — deliberate divergence (do NOT unify) ───────
// There are intentionally TWO rating→RPE maps, one per decision horizon. They
// are co-located here so editing one without the other is impossible to miss
// (guard test pins the inequalities below):
//
//   RATING_TO_RPE (CROSS-SESSION, PERSISTED) — greu = 8.5.
//     Stamped onto persisted log rows (below) and read back by dp.js's
//     cross-session gates calibrated to this scale: greu gate (dp.js ~981,
//     lastRPE >= 8.5), consecutiveGreu, distress, easy. greu MUST stay < 9.5 so
//     a persisted honest hard set never accidentally trips the in-session-only
//     ease branch; and >= 8.5 so the cross-session greu gate fires.
//
//   INSESSION_RATING_TO_RPE (LIVE PER-SET) — greu = 10.
//     Fed ONLY to DP.checkInSessionAdjust for the live "this set was greu →
//     ease the NEXT set DOWN now" correction, whose greu branch fires at
//     lastRPE >= 9.5 (dp.js ~1327). greu MUST be >= 9.5 or that live ease branch
//     goes dead (a behavior regression).
//
// Unifying the numbers is a PRESCRIPTION change, not a cleanup: lowering
// in-session greu to 8.5 kills the live ease branch; raising persisted greu to
// 10 trips the cross-session ease/consecutiveGreu logic harder (moves live kg).
export const RATING_TO_RPE: Readonly<Record<'usor' | 'potrivit' | 'greu', number>> = {
  usor: 6.5,
  potrivit: 7.5,
  greu: 8.5,
};

// LIVE per-set horizon (see TWO HORIZONS note above). Lives here next to
// RATING_TO_RPE so the divergence is discoverable; imported by Workout.tsx and
// fed only to DP.checkInSessionAdjust. greu = 10 so the >= 9.5 in-session ease
// branch is reachable. Not persisted.
export const INSESSION_RATING_TO_RPE: Readonly<
  Record<'usor' | 'potrivit' | 'greu', number>
> = {
  usor: 6.5,
  potrivit: 7.5,
  greu: 10,
};

// U-11 (MED) — rolling cap pe sessionsHistory (persistat integral cu exercises
// breakdown per sesiune). Fara cap creste nelimitat → pe orizont 2-3 ani user
// zilnic atinge quota localStorage (~5MB) → zustand persist esueaza silent →
// pierdere istoric. Cap 500 = ~1.4 ani uz zilnic full-detail, peste fereastra
// 90-zile a oricarui consumer (RatingsStrip90Day/PRWallRecent/CoachTodayCard).
// Newest-tail (la fel ca append existent) → slice(-MAX) pastreaza recente.
//
// 08.040 fix — pana acum slice(-MAX) ARUNCA TACIT cea mai veche sesiune cand
// se depaseste cap-ul (ANDURA never-delete violation pe orizont 2-3 ani). Acum
// overflow-ul (sesiunile cele mai vechi care ar cadea afara) e ARHIVAT in Tier-1
// IDB (`archiveSession` din dexieMigration.ts, acelasi pattern ca rotatia CDL)
// INAINTE de slice, deci raman recuperabile via `getArchivedSessions` — zero
// pierdere silentioasa. Fire-and-forget + fail-silent (jsdom fara IndexedDB
// → no-op): arhivarea nu blocheaza + nu arunca pe path-ul de finish session.
export const SESSIONS_HISTORY_MAX = 500;

// dp_meso_anchor_cap_v1 — ts of the first session ever, kept when the cap drops it (the
// mesocycle weeks count from it). Device-local; another device uses completedAt.
export const TRAINING_START_KEY = 'training-start-ts';

/** dp_short_rest_v1 — did he start this set well before the prescribed rest was over (dp/shortRest.js)? */
export function cameTooSoon(
  s: Pick<WorkoutState, 'history' | 'sessionExercises' | 'sessionStart'>,
  exIdx: number,
  entry: ExerciseHistoryEntry,
): boolean {
  const prev = s.history[exIdx]?.at(-1);
  const prevTs = prev?.timestamp;
  if (!prevTs || prev.late || entry.durationSec || s.sessionExercises?.sessionStart !== s.sessionStart) return false;
  const before = Object.values(s.history).flat().filter((h) => !h.late).map((h) => h.timestamp ?? 0).filter((t) => t < prevTs);
  return restWasShort({
    ts: entry.timestamp ?? Date.now(),
    reps: entry.reps,
    restSec: s.sessionExercises?.list[exIdx]?.restSec ?? 0,
    prevTs,
    beforePrevTs: before.length > 0 ? Math.max(...before) : 0,
  });
}

/**
 * dp_session_back_load_v1 — the lowest energy, on a strength goal: the plan asked for more reps with less
 * (dp/strengthBand.js). Like a light week, that is no new working level: the next day goes on from the last normal one.
 */
const isTiredStrengthDay = (start: number): boolean => isEnabled('dp_session_back_load_v1')
  && useOnboardingStore.getState().data.goal === 'forta'
  && (DB.get<Record<string, number>>('readiness') ?? {})[todTs(start)] === 1;

export function buildLogEntriesFromSummary(
  summary: LastSessionSummary,
  sessionStart: number
): LogEntry[] {
  const entries: LogEntry[] = [];
  const exercises = summary.exercises ?? [];
  // dp_gym_scoped_rungs_v1 (Codex audit 12-15, weight #5) — which gym the sets were done at,
  // so one gym's loads never become another gym's rungs.
  const gymId = isEnabled('dp_gym_scoped_rungs_v1') ? activeGym()?.id ?? null : null;
  const tired = isTiredStrengthDay(sessionStart);
  for (const ex of exercises) {
    let setIdx = 0;
    // Daniel P0 (2026-06-05): the engine (DP.getLogs / getState / PR records)
    // keys on the ENGLISH canonical name. The screen records exerciseName as the
    // RO DISPLAY name ("Impins din piept"), so writing logs[].ex from it stranded
    // every log where DP couldn't find it → cold-start INIT every session →
    // ratings never moved the next recommendation (the "weight didn't move" bug).
    // Route logs[].ex from the engineName; fall back to exerciseName only for
    // legacy sessions (pre-fix) that never carried it.
    //
    // #6 canonical resolution (behind dp_library_chains_v1, default OFF → the
    // unresolved legacy derivation, byte-identical to pre-#6). When ON, the derived
    // key is passed through resolveCanonical so a legacy/RO-display name (the
    // exerciseName fallback path) can NEVER strand a log off the engine key again —
    // it resolves to the EN canonical the engine reads. IDENTITY for an already-
    // canonical engineName (the common case: engineName present → already the
    // library key); unknown names pass through unchanged.
    const rawKey = ex.engineName ?? ex.exerciseName;
    const engineKey = isEnabled('dp_library_chains_v1') ? resolveCanonical(rawKey) : rawKey;
    for (const s of ex.sets) {
      setIdx += 1;
      const ts = s.timestamp;
      entries.push({
        date: todTs(ts),
        ex: engineKey,
        w: s.kg,
        kg: s.kg,
        set: setIdx,
        sets: 1,
        reps: String(s.reps),
        ts,
        session: sessionStart,
        ...(s.isPR ? { isPR: true } : {}),
        // Gym-log arc 2026-06-11: CALIBRATION marker (level-set, not a record) —
        // detectPR excludes these rows from prevBest (like baseline), so a false
        // anchor never becomes the record to beat.
        ...(s.calibration ? { calibration: true } : {}),
        // dp_refused_rungs_v1 — the rec shown for this set (dp/loggedRungs refusedRungs).
        ...(typeof s.recKg === 'number' && s.recKg > 0 ? { rk: s.recKg } : {}),
        ...(summary.deload || (tired && getExerciseMetadata(engineKey)?.tier === 1) ? { dl: true as const } : {}),
        ...(s.shortRest ? { sr: true as const } : {}),
        // C17-METRIC-DURATION-LOST — persist the PERFORMED seconds for a
        // time/carry set so the durable log row records the real held work (was
        // lost as reps:0). Absent on reps sets → kg/reps consumers unchanged.
        ...(s.durationSec ? { durationSec: s.durationSec } : {}),
        // Per-set RPE from this set's OWN coarse rating (spread-conditional keeps
        // the entry clean when rating absent on a legacy breakdown).
        ...(s.rating ? { rpe: RATING_TO_RPE[s.rating] } : {}),
        ...(gymId ? { g: gymId } : {}),
      });
    }
  }
  // dp_own_press_order_v1 — the plan had the incline press first, he did the flat one first.
  const planned = isEnabled('dp_own_press_order_v1') && isEnabled('dp_incline_first_v1') && useOnboardingStore.getState().data.goal !== 'forta';
  const first = planned ? flatDoneFirst(entries) : null;
  return first?.size ? entries.map((e) => (first.has(e.ex) ? { ...e, ff: true as const } : e)) : entries;
}

export function persistSessionLogs(
  summary: LastSessionSummary,
  sessionStart: number | null
): void {
  if (sessionStart == null) return;
  try {
    const newEntries = buildLogEntriesFromSummary(summary, sessionStart);
    if (newEntries.length === 0) return;
    // listOf: a log restored with holes (or as an object) must still take this workout.
    const existing = listOf(DB.get<LogEntry[]>('logs'));
    // Newest-first: prepend new entries reversed so chronologically-latest set
    // ends up at index 0 (matches legacy unshift loop order). New entries
    // already iterated exIdx ascending + setIdx ascending; reverse to get
    // latest-set-first within session.
    // The rows land before the store does, with the learners in between (seconds on an
    // A13): an app killed there reopens the same session and saves it a second time.
    const own = new Set(newEntries.map((e) => `${e.ts}|${e.ex}`));
    const ownTs = newEntries.map((e) => e.ts);
    const again = savedBefore(existing, ownTs);
    const prior = existing.filter((e) => !Number.isFinite(e.ts) || !own.has(`${e.ts}|${e.ex}`));
    // A set he deleted before that second save: its row goes too, here and in the cloud.
    const kept = new Set(ownTs);
    const gone = new Set(prior.filter((e) => Number.isFinite(e.ts) && !kept.has(e.ts) && again(e)).map((e) => e.ts));
    if (gone.size > 0) {
      markTombstones(gone, DELETED_SET_KEY);
      const records = DB.get<Array<{ ts?: number }>>('pr-records') ?? [];
      if (records.some((r) => gone.has(r?.ts as number))) DB.set('pr-records', records.filter((r) => !gone.has(r?.ts as number)));
    }
    const merged = [...newEntries.slice().reverse(), ...prior.filter((e) => !gone.has(e.ts))].slice(0, LOGS_MAX);
    DB.set('logs', merged);
    // dp_finisher_sets_v1 — what he adds after his own sets teaches nothing here.
    const learnt = withoutFinishers(merged);
    // F3 #5 — learn the per-muscle recovery constant from the freshly-updated log
    // history (flag dp_learned_recovery_v1, default OFF → skipped → byte-identical).
    // Single authoritative per-session write site (avoids re-learning on every
    // render read). Quota-guarded + fail-silent inside the try.
    if (isEnabled('dp_learned_recovery_v1')) {
      const prior = (DB.get(RECOVERY_CONSTANTS_KEY) as Record<string, { hours: number; n: number }>) || undefined;
      // F6c #21 — bodyweight-trend → recovery nudge (flag dp_strength_bw_ratio_v1,
      // default OFF → factor 1 → byte-identical). A sustained cut slows the learned
      // recovery; a surplus speeds it (REUSING the existing [0.5x, 2x] clamp). The
      // resolved phase token is passed in (engine never imports nutrition).
      const bwTrendFactor = isEnabled('dp_strength_bw_ratio_v1')
        ? bodyweightTrendRecoveryFactor(
            DB.get('weights') as Record<string, number> | null,
            resolveActivePhase(),
          )
        : 1;
      const learned = learnRecovery(learnt as unknown as Parameters<typeof learnRecovery>[0], prior, bwTrendFactor, {
        recentBaseline: isEnabled('dp_recovery_recent_baseline_v1'),
      });
      if (Object.keys(learned).length) saveRecoveryConstants(learned);
    }
    // F4 #10 — learn the per-gym equipment ladder (true load increment) for each
    // exercise just logged (flag dp_learned_ladder_v1, default OFF → skipped →
    // byte-identical). Same authoritative per-session write site as recovery
    // above. The inference needs the full distinct-load history per exercise, so
    // it reads from `merged` (the just-updated log). Quota-guarded + fail-silent.
    if (isEnabled('dp_learned_ladder_v1') || isEnabled('dp_user_ladder_v1')) {
      const loadsByEx: Record<string, number[]> = {};
      for (const l of learnt as Array<{ ex?: string; w?: number }>) {
        if (typeof l.ex !== 'string' || !l.ex || !(Number(l.w) > 0)) continue;
        (loadsByEx[l.ex] ??= []).push(Number(l.w));
      }
      // Per-user STATION LADDER (founder goal 2026-06-12, flag dp_user_ladder_v1):
      // learn THIS user's real rungs (step + observed range) from their distinct
      // logged loads on THIS station, responsive after ~3 distinct logs, so the
      // rec snaps to THEIR gym — never the founder's hard-coded stacks. Writes the
      // range fields into the SAME synced dp-equipment-ladder record. When ON this
      // SUPERSEDES the strict modal-step-only write (it records {step,range}).
      // Legacy modal-step-only learn (dp_learned_ladder_v1) — only refines the step
      // granularity, skipped where the user ladder recorded the exercise (never
      // clobbers the range fields). One read + one write for every exercise.
      saveLaddersFromLoads(loadsByEx, {
        user: isEnabled('dp_user_ladder_v1'),
        legacy: isEnabled('dp_learned_ladder_v1'),
      });
    }
    // Gym-log arc 2026-06-11 — equipment-ladder TEMPLATE observations (flag
    // dp_equipment_ladder_v1). Every logged weight feeds the per-exercise
    // observation set (`dp-equipment-obs`); 2-3 distinct values matching a common
    // commercial stack/dumbbell/plate template resolve the machine's WHOLE ladder
    // (Daniel: "daca omu logheaza x, sa stie ca aparatul are greutatile y").
    // Same authoritative write site as the learned-step above; fail-silent.
    // One read + one write for the whole log (was one write per row: 37 s on an A13).
    if (isEnabled('dp_equipment_ladder_v1')) {
      observeLoggedWeights(learnt as Array<{ ex?: string; w?: number }>);
    }
    // F4 #3/F — learn the per-user temperament RIR bias (sandbagger vs grinder)
    // from the freshly-updated log history (flag dp_temperament_v1, default OFF →
    // skipped → byte-identical). Same authoritative per-session write site. The
    // fold reads from `logs` (already persisted above) inside DP. Quota-guarded +
    // fail-silent. isInCut is unknown at this layer → false (the rep-range floor it
    // tunes is the only effect, and the structural-RIR signal is robust to it).
    if (isEnabled('dp_temperament_v1')) {
      DP.learnTemperament(false);
    }
    // F6b V1 #10 — learn the per-user productive volume band (personalMEV/MAV) per
    // muscle from the freshly-updated log history (flag dp_learned_volume_v1, default
    // OFF → skipped → byte-identical). Same authoritative per-session write site. When
    // dp_effective_reps_v1 is ALSO on, learn on EFFECTIVE (stimulus) volume rather than
    // raw set count (V3 dose link). Quota-guarded + fail-silent inside the try.
    if (isEnabled('dp_learned_volume_v1')) {
      const priorVol = (DB.get(LEARNED_VOLUME_KEY) as Record<string, { mev: number; mav: number; n: number }>) || undefined;
      const learnedVol = learnVolumeLandmarks(
        learnt as unknown as Parameters<typeof learnVolumeLandmarks>[0],
        priorVol,
        { effective: isEnabled('dp_effective_reps_v1'), fixInversions: isEnabled('dp_learned_volume_fix_v1'), steady: isEnabled('dp_learned_volume_steady_v1') }
      );
      if (Object.keys(learnedVol).length) saveLearnedVolume(learnedVol);
    }
    // F6a #20 — learn the per-user per-exercise reps-drop-off curve at fixed load
    // (flag dp_fatigue_curve_v1, default OFF → skipped → byte-identical). Same
    // authoritative per-session write site. A MAINTAINER (flat curve, drop-off
    // late/never) → +1 working set / a CRASHER (early drop-off) → -1, consumed by
    // distributeGroupSets via fatigueSetsAdjust. EMA-continued from the persisted
    // cache so the curve never saw-tooths. Quota-guarded + fail-silent inside the try.
    if (isEnabled('dp_fatigue_curve_v1')) {
      const priorCurve = (DB.get(FATIGUE_CURVE_KEY) as Record<string, { dropIndex: number; n: number }>) || undefined;
      const learnedCurve = learnFatigueCurve(
        learnt as unknown as Parameters<typeof learnFatigueCurve>[0],
        priorCurve,
      );
      if (Object.keys(learnedCurve).length) saveFatigueCurve(learnedCurve);
    }
    // #59 D107 — distill the durable behavior log (behavior_tier1) into the per-user
    // rating-semantic tuning (flag dp_behavior_distill_v1, default OFF → skipped →
    // byte-identical). The log read is ASYNC (IDB) so this is FIRED-AND-FORGOTTEN —
    // never awaited, never blocks the sync finish path; the distillation is pure +
    // fail-silent inside. The tuning (dp-behavior-tuning) is read by dp._rirFromRpe
    // on the NEXT recommendation. Debug-noise (`tap`) is excluded INSIDE the
    // distiller (only `rec`/`log` semantic events feed it).
    if (isEnabled('dp_behavior_distill_v1')) {
      void distillAndPersistBehaviorTuning(() => debugLog.snapshot());
    }
    // F6c #34 — advance the live N-of-1 self-experiment by ONE on this session
    // completion (flag dp_nof1_v1, ON 2026-06-14 → the experiment scheduler runs;
    // OFF would skip it → byte-identical, no experiment scheduled, no preference
    // written — the reversible default). Same authoritative per-session write site
    // as the learners above. DP owns the
    // signal reads (the in-flight state, the per-arm #31 slope, the posterior
    // sigma) + the persistence; this seam supplies ONLY the lifts logged this
    // session (EN-canonical, from `newEntries[].ex`) + the two guardrail inputs
    // it can't read engine-side: the resolved nutrition phase (CUT confounds) +
    // the onboarding experience (a beginner has no stable baseline). Quota-
    // guarded + fail-silent inside the try.
    if (isEnabled('dp_nof1_v1')) {
      const loggedExNames = [...new Set(newEntries.map((e) => e.ex).filter(Boolean))];
      const experience = experienceToEngine(useOnboardingStore.getState().data.experience);
      const step = DP.stepNof1Experiment(loggedExNames, {
        phaseToken: resolveActivePhase(),
        isBeginner: experience === 'beginner',
      });
      // A3 — narrate the WINNER. When an experiment just CONCLUDED with a real
      // decided arm ('volume'|'intensity', null = inconclusive → no narration),
      // stash a one-shot record the post-session coach surface reads + clears.
      // READ-ONLY narration of the decision DP already made/persisted above — NOT
      // in the compose path, never touches the prescription → fp-regression unmoved.
      // Quota-guarded + fail-silent (same try as the step itself).
      if (step && step.action === 'decide' && step.arm && step.exercise) {
        DB.set('dp-nof1-narration', {
          exercise: step.exercise,
          arm: step.arm,
          ts: Date.now(),
        });
      }
    }
  } catch {
    // Soft-fail — storage quota / SSR jsdom edge. Engine adapters tolerate
    // missing logs (return 'DATE INSUFICIENTE' baseline). Preserves zero-
    // throw render contract Zustand action boundary.
  }
}

// Cycle-5 audit (LOW) — when a mislogged session is DELETED, its per-set log
// rows must also leave DB('logs') and the pr-records hash must be recomputed.
// Otherwise a PR from a later-deleted session lingers on the PR Wall + inflates
// the Records count (the session vanishes from History but its logs persist).
//
// Correlation: the durable log row's `ts` IS the set's own timestamp
// (buildLogEntriesFromSummary: `ts = s.timestamp`), the SAME value carried on the
// deleted summary's `exercises[*].sets[*].timestamp`. That is the robust key —
// `LogEntry.session` is `sessionStart` (session START), which differs from the
// summary's `ts` (session FINISH) for a normal session, so matching on session-ts
// alone would miss the rows. We additionally drop rows whose `l.session === ts`
// as a belt-and-suspenders for the null-sessionStart fallback path (finishSession
// then writes `session: summary.ts`). After pruning, refreshPRRecordsFromLogs()
// recomputes pr-records from the SURVIVING logs. Soft-fail (same zero-throw
// render contract as persistSessionLogs). Pure on the store side.
export function purgeDeletedSessionLogs(
  summary: LastSessionSummary | undefined,
  ts: number,
  remaining: ReadonlyArray<LastSessionSummary> = [],
): void {
  try {
    const logs = DB.get<LogEntry[]>('logs') ?? [];
    // Collect the deleted session's set timestamps (primary correlation key).
    const setTimestamps = new Set<number>();
    for (const ex of summary?.exercises ?? []) {
      for (const s of ex.sets) {
        if (typeof s.timestamp === 'number') setTimestamps.add(s.timestamp);
      }
    }
    // Tombstone every set, also the ones whose rows are not on this device: the session
    // can arrive before its rows (two separate requests), and a row pulled after the
    // delete came back for good on every device (audit 12-20 sync-5).
    markTombstones(setTimestamps, 'logs');
    // The loads he could not lift once in that session go with it (dp_zero_reps_v1).
    const from = Math.min(...setTimestamps) - 30 * 60_000;
    dropZeroTries((z) => z.ts >= from && z.ts <= ts);
    if (logs.length === 0) {
      // merge:false — a genuine delete must be able to REMOVE a PR (a merge would
      // re-keep the deleted record, making deletions impossible). Force a rebuild.
      refreshPRRecordsFromLogs({ merge: false });
      return;
    }
    const surviving = logs.filter(
      (l) => !setTimestamps.has(l.ts) && l.session !== ts,
    );
    if (surviving.length !== logs.length) {
      // Tombstone every removed row (Codex audit 12-15, sync #7): when the session's
      // cloud push landed but the flat one did not, the summary was gone everywhere and
      // the cloud's `logs` brought the rows back — the engine learned a deleted workout.
      // One tombstone write for the whole session (was one per removed row).
      markTombstones(logs.filter((l) => l.session === ts).map((l) => l.ts), 'logs');
      DB.set('logs', surviving);
    }
    // merge:false — recompute from the SURVIVING logs only so a deleted-session PR
    // is genuinely removed (the finish path uses the default merge:true to survive
    // the 5000-log prune; deletion must override that to allow removal). A record older
    // than the window has no log left to rebuild from: it stays unless this session set it.
    const windowStart = Math.min(...logs.map((l) => l.ts));
    refreshPRRecordsFromLogs({ merge: false, keep: (r) => r.ts < windowStart && !setTimestamps.has(r.ts), older: () => remaining.flatMap((x) => buildLogEntriesFromSummary(x, x.ts)) });
  } catch {
    // Soft-fail — storage / SSR jsdom edge. Leaving the logs as-is is safe; the
    // tombstone already removed the session from History. Zero-throw at the
    // Zustand action boundary.
  }
}

// 08.040 — archive the sessions that a SESSIONS_HISTORY_MAX cap would otherwise
// drop, into the Tier-1 IDB archive (same never-delete pattern as CDL rotation).
// `nextHistory` is the about-to-be-persisted list BEFORE the slice; we archive
// exactly the oldest (head) overflow that slice(-MAX) would discard. Pure on the
// store side — the archive write is fire-and-forget + fail-silent (no IndexedDB
// in jsdom → archiveSession no-ops). Exported for test determinism.
export function archiveOverflowSessions(
  nextHistory: readonly LastSessionSummary[],
  max: number = SESSIONS_HISTORY_MAX,
): void {
  if (nextHistory.length <= max) return;
  const overflow = nextHistory.slice(0, nextHistory.length - max); // oldest head
  try {
    const first = overflow[0]?.ts;
    const kept = DB.get<number>(TRAINING_START_KEY);
    if (typeof first === 'number' && first > 0 && !(typeof kept === 'number' && kept <= first)) DB.set(TRAINING_START_KEY, first);
  } catch { /* storage unavailable — the anchor falls back to the onboarding date */ }
  for (const s of overflow) {
    // Fire-and-forget — never block / throw on the finish path. archiveSession
    // already swallows its own errors.
    void archiveSession(s);
  }
}

// ── U-05 streak day-boundary helpers ────────────────────────────────────────
// `next` streak from prior state: same calendar day → unchanged (no double-
// count pe 2 sesiuni/zi), exact next day → +1, gap > 1 day OR no prior streak
// → reset la 1. ISO day-keys via todTs (toLocaleDateString('sv'), tz-safe per
// useSessionsByDate.ts). Pure + exported pentru test determinism.
export function diffCalendarDays(fromIso: string, toIso: string): number {
  // ISO day "YYYY-MM-DD" parsed as UTC midnight → integer day delta, DST-safe.
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return Number.NaN;
  return Math.round((to - from) / 86_400_000);
}

// Weekday index (Monday=0 .. Sunday=6) for an ISO day-key "YYYY-MM-DD". UTC-parsed
// to match diffCalendarDays' day-key math (getUTCDay of T00:00:00Z = the weekday of
// that calendar date). Mirrors the engine's mapDateToIndex convention (dateHelpers.js).
function weekdayFromIso(iso: string): number {
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(t)) return -1;
  const jsDow = new Date(t).getUTCDay(); // Sunday=0 .. Saturday=6
  return jsDow === 0 ? 6 : jsDow - 1; // → Monday=0
}

// Count SCHEDULED training days that fall STRICTLY BETWEEN fromIso and toIso
// (exclusive of both endpoints), per the user's active-week tuple (length 7,
// Monday=0, true = training day). A non-zero count means the user skipped a
// scheduled session in the gap → the streak is broken. activeWeek absent → -1
// (caller falls back to plain calendar-consecutive behavior).
export function scheduledTrainingDaysMissed(
  activeWeek: ReadonlyArray<boolean> | null | undefined,
  fromIso: string,
  toIso: string,
): number {
  if (!Array.isArray(activeWeek) || activeWeek.length !== 7) return -1;
  const delta = diffCalendarDays(fromIso, toIso);
  if (!Number.isFinite(delta) || delta <= 1) return 0; // adjacent / same day → none skipped
  const fromWd = weekdayFromIso(fromIso);
  if (fromWd < 0) return -1;
  let missed = 0;
  // Days strictly between: offsets 1 .. delta-1 from fromIso.
  for (let offset = 1; offset < delta; offset++) {
    const wd = (fromWd + offset) % 7;
    if (activeWeek[wd] === true) missed++;
  }
  return missed;
}

export function nextStreak(
  prevStreak: number,
  lastStreakDate: string | null,
  todayIso: string,
  activeWeek?: ReadonlyArray<boolean> | null,
): number {
  if (lastStreakDate === null) return 1;
  const delta = diffCalendarDays(lastStreakDate, todayIso);
  // One day back = flying west, or a session started before midnight after one saved past it.
  if (delta === -1) return prevStreak;
  if (!Number.isFinite(delta) || delta < 0) return 1; // corrupt/future date → reset
  if (delta === 0) return prevStreak; // aceeasi zi → no-op (U-05: 2 sesiuni/zi != 2 zile)
  if (delta === 1) return prevStreak + 1; // ziua urmatoare → +1
  // Gap > 1 CALENDAR day. Schedule-aware: an UNBROKEN streak when NO scheduled
  // training day was missed in the gap (e.g. Mon→Wed with Tue a scheduled rest).
  // Only a genuinely MISSED scheduled session breaks it. No activeWeek → -1 →
  // legacy calendar-consecutive reset (back-compat for callers without schedule).
  const missed = scheduledTrainingDaysMissed(activeWeek, lastStreakDate, todayIso);
  if (missed === 0) return prevStreak + 1; // rest-day gap, perfect adherence → +1
  return 1; // a scheduled session was skipped → reset la 1
}

/** The day a workout was started, as the streak counts it. */
export const trainedDay = (s: LastSessionSummary): string => todTs(s.ts - (s.durationMin ?? 0) * 60_000);

/**
 * The streak earned on two devices, each unaware of the other's workouts (sync audit 12-23):
 * three days on an offline phone and the fourth on the web left 1, the count of the later date.
 * The older count goes on through the workouts after its date; when a side counted without a
 * workout from before its own date (missed), the whole history is counted. Same rule as
 * nextStreak, and never lower than kept: a deleted session does not take the streak back.
 */
export function streakOfBoth(
  kept: { streak: number; date: string | null },
  older: { streak: number; date: string | null } | null,
  sessions: ReadonlyArray<LastSessionSummary>,
  missed: boolean,
  week: ReadonlyArray<boolean> | null = resolveStreakActiveWeek(),
): number {
  if (!kept.date) return kept.streak;
  const days = [...new Set(sessions.filter((s) => Number.isFinite(s?.ts) && s.ts > 0).map(trainedDay))]
    .filter((d) => d <= kept.date!).sort();
  const run = (from: { streak: number; date: string | null }): number => {
    let { streak, date } = from;
    for (const d of days) if (date === null || d > date) { streak = nextStreak(streak, date, d, week); date = d; }
    return date === kept.date ? streak : 0;
  };
  return Math.max(kept.streak, older?.date ? run(older) : 0, missed ? run({ streak: 0, date: null }) : 0);
}

// Resolve the user's active-week tuple the SAME way the engine does
// (getDailyWorkout.js: override → schedule-store → frequency default), so the
// streak's "scheduled training day" notion matches the calendar the user sees.
// Soft-fails to null on any error → streak falls back to calendar-consecutive.
export function resolveStreakActiveWeek(): ReadonlyArray<boolean> | null {
  try {
    const frequency = useOnboardingStore.getState().data.frequency;
    return (
      activeWeekFromOverride(getCalendarOverride()) ??
      activeWeekFromScheduleStore() ??
      activeWeekForFrequency(frequency)
    );
  } catch {
    return null;
  }
}

// ══ EDIT-LOG (founder request 2026-07-15: "sa editezi greutatea si reps, in
// cazul in care loghezi gresit") ══════════════════════════════════════════════
// Two PURE halves of a mis-log correction. The SUMMARY half rewrites one set in
// a LastSessionSummary (sessionsHistory / lastSession) and recomputes the
// exercise aggregates (totalVolume + Epley peakOneRM) so History stays honest.
// The LOGS half rewrites the matching durable engine row (matched by the set's
// own timestamp — buildLogEntriesFromSummary stamps ts = set.timestamp, unique
// per set) so DP/PR read the corrected load next session. An edited set drops
// its isPR flag when values changed (the celebration is no longer provable);
// pr-records itself is left to the next writeback (follow-up). Sync-safe: the
// row keeps its ts, and the firebase array merge is local-wins on equal ts.

/** One-set edit payload. Reps sets only (a durationSec metric set is not editable
 *  here — its load axis is seconds, a different flow). */
// rating (founder 2026-11-22: "la History când dau fix aș vrea să meargă să repar și Just
// right, nu doar kg și reps") — optional; absent keeps the logged rating.
export interface SetEdit { kg: number; reps: number; rating?: 'usor' | 'potrivit' | 'greu' }

function validSetEdit(edit: SetEdit): boolean {
  return (
    Number.isFinite(edit.kg) && edit.kg >= 0 &&
    Number.isFinite(edit.reps) && Number.isInteger(edit.reps) && edit.reps > 0 &&
    (edit.rating === undefined || edit.rating in RATING_TO_RPE)
  );
}

function setAggregates(sets: SessionExerciseBreakdown['sets'], name: string): Pick<SessionExerciseBreakdown, 'totalVolume' | 'peakOneRM'> {
  let totalVolume = 0;
  let peakOneRM = 0;
  for (const s of sets) {
    const kg = loadOf(name, s.kg);
    totalVolume += kg * s.reps;
    const oneRM = kg * (1 + s.reps / 30); // Epley — same formula as PostRpe
    if (oneRM > peakOneRM) peakOneRM = oneRM;
  }
  return { totalVolume, peakOneRM: Math.round(peakOneRM * 10) / 10 };
}

/** Rewrite one set inside a summary + recompute that exercise's aggregates.
 *  Returns the NEW summary, or null when the target is missing/not editable
 *  (bad edit, metric set) — callers treat null as no-op. */
export function applySetEditToSummary(
  summary: LastSessionSummary,
  exerciseId: string,
  setIdx: number,
  edit: SetEdit,
): LastSessionSummary | null {
  if (!validSetEdit(edit)) return null;
  const exercises = summary.exercises ?? [];
  const exPos = exercises.findIndex((e) => e.exerciseId === exerciseId);
  if (exPos === -1) return null;
  const ex = exercises[exPos]!;
  const target = ex.sets[setIdx];
  if (!target || target.durationSec) return null; // metric sets: not this flow
  const loadChanged = target.kg !== edit.kg || target.reps !== edit.reps;
  const ratingChanged = edit.rating !== undefined && edit.rating !== target.rating;
  if (!loadChanged && !ratingChanged) return summary;
  const newSets = ex.sets.map((s, i) => {
    if (i !== setIdx) return s;
    const rated = ratingChanged ? { rating: edit.rating as NonNullable<SetEdit['rating']> } : {};
    if (!loadChanged) return { ...s, ...rated };
    // Drop the PR celebration flags — the record claim is no longer provable.
    const { isPR: _pr, prType: _pt, ...rest } = s as typeof s & { isPR?: boolean; prType?: string };
    return { ...rest, kg: edit.kg, reps: edit.reps, ...rated };
  });
  const newEx = { ...ex, sets: newSets, ...setAggregates(newSets, ex.engineName ?? ex.exerciseName) };
  // The session totals follow the corrected set, so Istoric's tonnage and meta line
  // stop showing the old load (Codex fix-review 12-16 sync #7).
  const totals: Partial<LastSessionSummary> = {};
  if (loadChanged && typeof summary.volumeKg === 'number') {
    totals.volumeKg = summary.volumeKg + loadOf(ex.engineName ?? ex.exerciseName, edit.kg * edit.reps - target.kg * target.reps);
    const oldKg = `${formatKg(summary.volumeKg)} kg`;
    if (typeof summary.meta === 'string' && summary.meta.endsWith(oldKg)) {
      totals.meta = `${summary.meta.slice(0, -oldKg.length)}${formatKg(totals.volumeKg)} kg`;
    }
  }
  return { ...summary, ...totals, exercises: exercises.map((e, i) => (i === exPos ? newEx : e)) };
}

/** Take one set out of a summary: the exercise aggregates, the session totals and the meta
 *  line follow; an exercise left without sets goes too. Null when the target is missing. */
export function applySetDeleteToSummary(
  summary: LastSessionSummary,
  exerciseId: string,
  setIdx: number,
): LastSessionSummary | null {
  const exercises = summary.exercises ?? [];
  const exPos = exercises.findIndex((e) => e.exerciseId === exerciseId);
  const ex = exercises[exPos];
  const target = ex?.sets[setIdx];
  if (!ex || !target) return null;
  const sets = ex.sets.filter((_, i) => i !== setIdx);
  const totals: Partial<LastSessionSummary> = {};
  let meta = summary.meta;
  if (typeof summary.sets === 'number') {
    const n = summary.sets - 1;
    totals.sets = n;
    if (typeof meta === 'string') {
      meta = meta.replace(/^(\d+) (\S+)/, (all: string, count: string, word: string) =>
        Number(count) !== summary.sets ? all : `${n} ${n === 1 ? t('common.set') : word}`);
    }
  }
  if (typeof summary.volumeKg === 'number') {
    totals.volumeKg = summary.volumeKg - loadOf(ex.engineName ?? ex.exerciseName, target.kg) * target.reps;
    const oldKg = `${formatKg(summary.volumeKg)} kg`;
    if (typeof meta === 'string' && meta.endsWith(oldKg)) {
      meta = `${meta.slice(0, -oldKg.length)}${formatKg(totals.volumeKg)} kg`;
    }
  }
  return {
    ...summary,
    ...totals,
    meta,
    exercises: sets.length > 0
      ? exercises.map((e, i) => (i === exPos ? { ...ex, sets, ...setAggregates(sets, ex.engineName ?? ex.exerciseName) } : e))
      : exercises.filter((_, i) => i !== exPos),
  };
}

/** The durable half of a set delete: its log row + tombstone + the records, as for a deleted
 *  session, then the numbers of the sets left in that exercise. */
export function purgeDeletedSetLog(
  ex: SessionExerciseBreakdown,
  setIdx: number,
  edited: LastSessionSummary,
  sessions: ReadonlyArray<LastSessionSummary>,
): void {
  const target = ex.sets[setIdx]!;
  purgeDeletedSessionLogs({ ...edited, exercises: [{ ...ex, sets: [target] }] }, NaN, sessions);
  if (Number.isFinite(target.timestamp)) markTombstones([target.timestamp], DELETED_SET_KEY);
  try {
    const left = edited.exercises?.find((e) => e.exerciseId === ex.exerciseId)?.sets ?? [];
    const key = logKeyOfExercise(ex);
    const setNo = new Map(left.map((s, i) => [s.timestamp, i + 1]));
    let touched = false;
    const logs = (DB.get<LogEntry[]>('logs') ?? []).map((row) => {
      const n = row.ex === key ? setNo.get(row.ts) : undefined;
      if (n === undefined || n === row.set) return row;
      touched = true;
      // Right after its own stamp: the other devices take the number, but a set corrected
      // elsewhere meanwhile keeps the correction (sync audit 12-23).
      return { ...row, set: n, editedAt: (Number(row.editedAt) || 0) + 1 };
    });
    if (touched) DB.set('logs', logs);
  } catch { /* a logs write must never block the summary fix */ }
}

/** Another device's later edit of the same session can still carry a set deleted here (or
 *  the other way round): the deleted set stays out of the merged copy. */
export function withoutDeletedSets(sessions: LastSessionSummary[]): LastSessionSummary[] {
  const gone = new Set(Object.entries(getTombstones()).filter(([, v]) => v?.key === DELETED_SET_KEY).map(([id]) => Number(id)));
  if (gone.size === 0) return sessions;
  return sessions.map((sess) => {
    let out = sess;
    for (const ex of Array.isArray(sess?.exercises) ? sess.exercises : []) {
      const sets = Array.isArray(ex?.sets) ? ex.sets : [];
      for (let i = sets.length - 1; i >= 0; i--) {
        if (gone.has(sets[i]?.timestamp as number)) out = applySetDeleteToSummary(out, ex.exerciseId, i) ?? out;
      }
    }
    return out;
  });
}

/** Rewrite the durable engine log row for one edited set. Rows are matched by the
 *  set's OWN timestamp (unique per set — buildLogEntriesFromSummary stamps ts =
 *  set.timestamp). Keeps ts (sync identity), updates w + kg + reps (string, the
 *  persisted shape) and drops isPR. Returns the new array, or null when no row
 *  matched (nothing to persist — e.g. session not yet finished). */
export function applySetEditToLogs(
  logs: ReadonlyArray<LogEntry>,
  setTimestamp: number,
  edit: SetEdit,
): LogEntry[] | null {
  if (!validSetEdit(edit) || !Number.isFinite(setTimestamp)) return null;
  let touched = false;
  const out = logs.map((row) => {
    if (row.ts !== setTimestamp) return row;
    touched = true;
    const rpe = edit.rating ? { rpe: RATING_TO_RPE[edit.rating] } : {};
    if (row.w === edit.kg && String(row.reps) === String(edit.reps)) return { ...row, ...rpe } as LogEntry;
    const { isPR: _pr, ...rest } = row as LogEntry & { isPR?: boolean };
    return { ...rest, w: edit.kg, kg: edit.kg, reps: String(edit.reps), ...rpe } as LogEntry;
  });
  return touched ? out : null;
}

/** When somebody corrected it, 0 if nobody did: a copy only renumbered counts up from 0. */
const correctedAt = (x: { editedAt?: number } | undefined): number => {
  const at = Number(x?.editedAt) || 0;
  return at > 1e9 ? at : 0;
};

/** The same summary with one set's own correction time. */
export function stampSet(summary: LastSessionSummary, exerciseId: string, setIdx: number, editedAt: number): LastSessionSummary {
  let done = false; // the first match, as applySetEditToSummary
  return { ...summary, exercises: (summary.exercises ?? []).map((e) => {
    if (done || e.exerciseId !== exerciseId) return e;
    done = true;
    return { ...e, sets: e.sets.map((s, i) => (i === setIdx ? { ...s, editedAt } : s)) };
  }) };
}

/**
 * Istoric and the log agree on every corrected set (sync audit 12-23). A session merges whole,
 * the later edit wins; its log rows merge one by one. Two sets of one session corrected on two
 * devices kept both corrections in the log and only one in Istoric. The later correction of
 * the SET wins, on whichever side it is; a set nobody corrected is left alone. Data from before
 * the per-set stamp has it only on the row, so there the row decides; a row never corrected in a
 * corrected session missed it (an older client corrected Istoric before its log had arrived).
 * The session gets the stamp right after its own: every device computes the same copy, and an
 * older client takes it. Null when they agree already.
 */
export function agreeWithLogs(
  sessions: ReadonlyArray<LastSessionSummary>,
  logs: ReadonlyArray<LogEntry>,
): { sessions: LastSessionSummary[]; logs: LogEntry[] | null; lifts: string[]; fromTs: number } | null {
  const rows = new Map(logs.map((r) => [r?.ts, r]));
  const lifts = new Set<string>();
  let fromTs = Infinity;
  let nextLogs: LogEntry[] | null = null;
  const next = sessions.map((sess) => {
    let out = sess;
    const exercises = Array.isArray(sess?.exercises) ? sess.exercises : [];
    exercises.forEach((ex, pos) => (Array.isArray(ex?.sets) ? ex.sets : []).forEach((set, i) => {
      const row = rows.get(set?.timestamp);
      const rowAt = correctedAt(row);
      const setAt = correctedAt(set) || (rowAt === 0 ? correctedAt(sess) : 0);
      if (!row || (rowAt === 0 && setAt === 0) || set.durationSec) return;
      const rating = (Object.keys(RATING_TO_RPE) as Array<keyof typeof RATING_TO_RPE>).find((k) => RATING_TO_RPE[k] === row.rpe) ?? set.rating;
      if (Number(row.w) === set.kg && Number(row.reps) === set.reps && rating === set.rating) return;
      const key = logKeyOfExercise(ex);
      if (row.ex !== key || exercises.findIndex((e) => e?.exerciseId === ex.exerciseId) !== pos) return;
      if (rowAt >= setAt) {
        const fixed = applySetEditToSummary(out, ex.exerciseId, i, { kg: Number(row.w), reps: Number(row.reps), rating });
        if (!fixed || fixed === out) return;
        out = stampSet(fixed, ex.exerciseId, i, rowAt);
      } else {
        const fixed = applySetEditToLogs(nextLogs ?? logs, set.timestamp, { kg: set.kg, reps: set.reps, rating: set.rating });
        if (!fixed) return;
        nextLogs = fixed.map((r) => (r.ts === set.timestamp ? { ...r, ...correctionMark(row, setAt), editedAt: setAt } : r));
      }
      lifts.add(key);
      fromTs = Math.min(fromTs, sess.ts);
    }));
    return out === sess ? sess : { ...out, editedAt: (Number(sess.editedAt) || 0) + 1 };
  });
  return lifts.size > 0 ? { sessions: next, logs: nextLogs, lifts: [...lifts], fromTs } : null;
}

// dp_pr_flags_recompute_v1 (2026-12-21) — the engine key of one breakdown exercise, the
// same derivation buildLogEntriesFromSummary writes logs[].ex with.
export function logKeyOfExercise(ex: { engineName?: string; exerciseName: string }): string {
  const rawKey = ex.engineName ?? ex.exerciseName;
  return isEnabled('dp_library_chains_v1') ? resolveCanonical(rawKey) : rawKey;
}

type BreakdownSet = SessionExerciseBreakdown['sets'][number];

/** Re-stamp the per-set isPR/prType of ONE lift, chronologically, from `fromTs` on, after
 *  a set of it was corrected or a session of it deleted. Same rule as the finish path
 *  (enrichExercisesWithPR over detectPR, calibration and baseline excluded): a session's
 *  sets are judged against every earlier row of the lift — the other sessions in the
 *  history plus the log rows older than them. Returns ONLY the sessions whose flags
 *  changed (ts -> new summary), so an untouched session is never rewritten. */
export function recomputeExercisePRFlags(
  sessions: ReadonlyArray<LastSessionSummary>,
  key: string,
  fromTs: number,
  logs: ReadonlyArray<LogEntry>,
): Map<number, LastSessionSummary> {
  const changed = new Map<number, LastSessionSummary>();
  const withLift = sessions
    .filter((sess) => (sess.exercises ?? []).some((e) => logKeyOfExercise(e) === key))
    .sort((a, b) => a.ts - b.ts);
  if (withLift.length === 0) return changed;
  const setTs = (sess: LastSessionSummary, s: BreakdownSet): number => (Number.isFinite(s.timestamp) ? s.timestamp : sess.ts);
  // Every row of the lift: the history's sets (current truth) + log rows no session holds.
  const rows: Array<{ ex: string; w: number; reps: number; ts: number; session: number; calibration?: boolean; baseline?: boolean }> = [];
  const own = new Set<number>();
  for (const sess of withLift) {
    for (const e of sess.exercises ?? []) {
      if (logKeyOfExercise(e) !== key) continue;
      for (const s of e.sets) {
        const ts = setTs(sess, s);
        own.add(ts);
        rows.push({ ex: key, w: s.kg, reps: s.reps, ts, session: sess.ts, ...(s.calibration ? { calibration: true } : {}) });
      }
    }
  }
  for (const l of logs) {
    if (!l || l.ex !== key || own.has(l.ts)) continue;
    const b = l as LogEntry & { baseline?: boolean; calibration?: boolean };
    rows.push({ ex: key, w: Number(l.w), reps: Number(l.reps), ts: l.ts, session: NaN,
      ...(b.calibration ? { calibration: true } : {}), ...(b.baseline ? { baseline: true } : {}) });
  }
  for (const sess of withLift) {
    if (sess.ts < fromTs) continue;
    const exercises = sess.exercises ?? [];
    const mine = exercises.map((e, i) => ({ e, i })).filter(({ e }) => logKeyOfExercise(e) === key);
    let first = Infinity;
    for (const { e } of mine) for (const s of e.sets) first = Math.min(first, setTs(sess, s));
    const prior = rows.filter((r) => r.session !== sess.ts && r.ts < first);
    const stripped = mine.map(({ e }) => ({
      ...e,
      engineName: key,
      sets: e.sets.map((s) => {
        const { isPR: _pr, prType: _pt, ...rest } = s;
        return rest;
      }),
    }));
    const judged = enrichExercisesWithPR(stripped, prior);
    let differs = false;
    const next = exercises.slice();
    mine.forEach(({ e, i }, k) => {
      const sets = judged[k]!.sets;
      if (sets.some((s, j) => !!s.isPR !== !!e.sets[j]!.isPR || (s.prType ?? null) !== (e.sets[j]!.prType ?? null))) {
        differs = true;
        next[i] = { ...e, sets };
      }
    });
    if (differs) changed.set(sess.ts, { ...sess, exercises: next });
  }
  return changed;
}

/** Carry the re-stamped flags onto the durable log rows of the changed sessions (the
 *  proactive "record recent" reads logs[].isPR). No `editedAt`: nobody corrected these sets.
 *  Returns the new array, or null when no row changed. */
export function applyPRFlagsToLogs(
  logs: ReadonlyArray<LogEntry>,
  changed: ReadonlyMap<number, LastSessionSummary>,
  key: string,
): LogEntry[] | null {
  const flagAt = new Map<number, boolean>();
  for (const sess of changed.values()) {
    for (const e of sess.exercises ?? []) {
      if (logKeyOfExercise(e) !== key) continue;
      for (const s of e.sets) if (Number.isFinite(s.timestamp)) flagAt.set(s.timestamp, !!s.isPR);
    }
  }
  let touched = false;
  const out = logs.map((row) => {
    const pr = flagAt.get(row.ts);
    if (pr === undefined || row.ex !== key || pr === !!row.isPR) return row;
    touched = true;
    const { isPR: _pr, ...rest } = row;
    return { ...rest, ...(pr ? { isPR: true } : {}) } as LogEntry;
  });
  return touched ? out : null;
}

/** The log rows carry the badges of the history: a merged row can bring those another device had
 *  before the pull. Null when none differs. */
export function badgesOntoLogs(
  sessions: ReadonlyArray<LastSessionSummary>,
  logs: ReadonlyArray<LogEntry>,
): LogEntry[] | null {
  const sets = new Map<number, { pr: boolean; ex: SessionExerciseBreakdown }>();
  for (const sess of sessions) {
    for (const ex of sess?.exercises ?? []) for (const s of ex?.sets ?? []) sets.set(s.timestamp, { pr: !!s.isPR, ex });
  }
  let touched = false;
  const out = logs.map((row) => {
    const set = sets.get(row?.ts);
    if (!set || set.pr === !!row.isPR || row.ex !== logKeyOfExercise(set.ex)) return row;
    touched = true;
    const { isPR: _pr, ...rest } = row;
    return { ...rest, ...(set.pr ? { isPR: true } : {}) } as LogEntry;
  });
  return touched ? out : null;
}

/** dp_pr_flags_recompute_v1 — after an Istoric correction or a delete: re-stamp the PR
 *  flags of the affected lifts in the history + the log rows. Returns the new history, or null
 *  when no flag moved. The changed sessions get no `editedAt`: stamped as if edited, their old
 *  loads beat a real correction made on another device. The other devices re-stamp theirs when
 *  they pull (storeSync _agreeWorkout). Soft-fail: a throw leaves the flags as they were. */
export function restampPRFlags(
  sessions: ReadonlyArray<LastSessionSummary>,
  keys: ReadonlyArray<string>,
  fromTs: number,
): LastSessionSummary[] | null {
  if (!isEnabled('dp_pr_flags_recompute_v1')) return null;
  try {
    let logs = DB.get<LogEntry[]>('logs') ?? [];
    let next: LastSessionSummary[] | null = null;
    let logsChanged = false;
    for (const key of new Set(keys)) {
      const changed = recomputeExercisePRFlags(next ?? sessions, key, fromTs, logs);
      if (changed.size === 0) continue;
      next = (next ?? sessions).map((sess) => changed.get(sess.ts) ?? sess);
      const newLogs = applyPRFlagsToLogs(logs, changed, key);
      if (newLogs) { logs = newLogs; logsChanged = true; }
    }
    if (logsChanged) DB.set('logs', logs);
    return next;
  } catch {
    return null;
  }
}
