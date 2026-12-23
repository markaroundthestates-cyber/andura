// ══ WORKOUT STORE — Types + Mode FSM selector ════════════════════════════════
// Extracted verbatim from workoutStore.ts (hygiene split, zero behavior change).
// Pure type declarations + the WorkoutMode discriminated-union derivation. The
// store (workoutStore.ts) re-exports every symbol here so external importers
// resolve unchanged.

import type { PlannedExercise, PlannedWorkoutOutput } from '../lib/engineWrappers.types';

export type WorkoutPhase = 'logging' | 'rating' | 'rest' | 'transition' | 'idle';

export type SessionIntensityMod = 'plus' | 'normal' | 'minus';

export type EnergyLight = 'green' | 'yellow' | 'red';

// Pre-workout reframe (Daniel UX LOCK 2026-06-08) — the energy self-report is
// recorded on EnergyCheck, which now returns to the MAIN Antrenor page (no longer
// straight to workout-preview). The user then taps Start → time screen → preview,
// so the navigation location.state that USED to carry intensityMod/energyLevel
// from EnergyCheck to WorkoutPreview no longer survives the round-trip through the
// hub. This runtime-only slice is the durable carrier: EnergyCheck
// writes it, WorkoutPreview reads it (store-first, location.state fallback for the
// legacy override entry points — schedule-override/pain still push state directly).
// Cleared on session teardown (finish/discard/reset) so it never leaks to the next
// session (runtime-only; sessionContext/sessionTimeBudgetMin persist with the session).
export type EnergyLevelSelfReport = 'excelent' | 'bine' | 'normal' | 'slabit' | 'obosit';

export interface SessionEnergy {
  energyLevel: EnergyLevelSelfReport;
  intensityMod: SessionIntensityMod;
}

export interface SessionPainContext {
  region: string;
  intensity: 1 | 2 | 3;
}

export interface SessionContext {
  intensityMod: SessionIntensityMod;
  painContext: SessionPainContext | null;
  // The user's explicit "Mai usor / Mai greu azi" pick (ScheduleOverride). Unlike
  // the EnergyCheck self-report (which reaches the engine via readiness), nothing
  // else carries it — Workout applies it over the engine baseline.
  userIntensity?: 'minus' | 'plus';
}

// The "Alta grupa" pick the started session was composed with — the same options
// object WorkoutPreview passed to getTodayWorkout, so every in-session re-derive
// (Workout mount / resume, SessionPill, PostRpe) gets the SAME plan back.
export interface SessionPlanOptions {
  differentMuscle?: boolean;
  differentMuscleCluster?: string;
  // Training together (founder 2026-11-07): a friend who joined the host's live
  // session runs the host's exercises, prescribed for him (livePlan.ts).
  livePlan?: LivePlan;
  // Started on a rest day of the calendar (founder 2026-11-08) — compose anyway.
  trainOnRestDay?: boolean;
}

/** The host's workout as a joining friend receives it (no weights — his own). */
export interface LivePlan {
  host: string;
  hostName: string;
  title: string;
  sessionType?: string;
  startedAt: number;
  exercises: Array<{ engineName: string; sets: number }>;
}

export interface ExerciseHistoryEntry {
  // For LOADED exercises: the external kg the user lifted.
  // For BODYWEIGHT exercises: the EFFECTIVE load (bodyweight x fraction +
  // addedKg) so PR/volume/progression math (which all read `kg`) are correct
  // without per-consumer changes. The user-entered ADDED weight is preserved
  // separately in `addedKg` for honest display ("+ X kg").
  kg: number;
  reps: number;
  rating: 'usor' | 'potrivit' | 'greu';
  // Bodyweight exercises only: the added belt/dumbbell weight the user entered
  // (0 = pure bodyweight, negative = assisted). Absent for loaded exercises
  // (their `kg` already IS the entered load). Display-only; the training load
  // is `kg` (effective).
  addedKg?: number;
  // Phase 4 task_14: timestamp pentru aaFrictionDetect fast_sets pattern.
  // Optional pentru backward compat — logSet action auto-set Date.now()
  // dacă call site nu provides.
  timestamp?: number;
  // #7 metric-type capture — the PERFORMED duration in seconds for a time /
  // carry exercise (an isometric hold like Plank, or a loaded carry like
  // Farmer's Walk). Present ONLY for time/carry sets (the SetLogInput renders a
  // seconds field instead of / alongside reps). Absent for reps/weight sets →
  // every existing consumer (PR/volume/DP, which read kg/reps) is unchanged.
  durationSec?: number;
  // Engine identity captured AT LOG TIME from the live Workout screen, where it
  // is authoritative (currentExercise.engineName). Daniel P0 2026-06-06: PostRpe
  // used to re-derive the engine key from a FRESH getTodayWorkout() at finish,
  // indexed by exIdx — when that re-derivation drifted (midnight roll → null
  // plan, a swap the re-derived plan didn't reflect, reordered slots) the logs
  // were keyed under the RO display name → DP.getLogs never found them → the
  // coach cold-started forever on real manual entries. Recording the engine key
  // with the set makes the logs writeback independent of finish-time plan re-
  // derivation. Optional — legacy in-flight sets (pre-fix) lack it; PostRpe falls
  // back to the re-derived plan / performed swap for those.
  engineName?: string;
  // RO/locale DISPLAY name captured at log time (currentExercise.name), shown in
  // Istoric. Same finish-time-independence rationale as engineName. Optional for
  // backward compat.
  exerciseName?: string;
  // dp_refused_rungs_v1 — the load the screen recommended for THIS set. Rides to the
  // durable row as `rk` so a rung he steps past (offered 45, set 41) leaves the ladder.
  recKg?: number;
  /** The reps recommended for it, so a corrected set is judged against its own target. */
  recReps?: number;
  // dp_short_rest_v1 — he started it well before the prescribed rest was over (row `sr`).
  shortRest?: true;
  /** Added afterwards (forgotten_set_v1): its time is a guess, no rest is measured from it. */
  late?: true;
  /** He was asked if the number is right and said yes. */
  confirmed?: true;
  // CALIBRATION set (gym-log arc 2026-06-11): a benchmark over a cold-start rec
  // OR a massive manual jump (>= 1.5x rec) — a level-set, NOT a beaten record.
  // Rides into the durable `logs` row so detectPR (prEngine) excludes it from
  // prevBest (like `baseline`), keeping false anchors out of the PR wall.
  // Absent on normal sets → every existing consumer unchanged.
  calibration?: boolean;
}

// Phase 4 task_10/18: PR detection payload (engineWrappers.getPRDelta result).
export interface PRData {
  exercise: string;
  deltaKg: number;
  // Actual achieved weight of the PR set (engine raw.kg). The summary detail
  // line shows THIS (the real lift), not deltaKg — a reps/volume PR has
  // deltaKg=0, which rendered a misleading "0 kg" (Daniel audit 2026-06-05).
  // Optional for backward compat with persisted/legacy prData lacking it.
  kg?: number;
  type: 'weight' | 'reps' | 'volume';
  // Phase 4 task_18: enriched fields optional pentru backward compat (zero
  // legacy default cand absent). PostSummary banner Phase 5+ task_22
  // visual extension uses these.
  deltaPct?: number;
  oneRMEstimate?: number;
}

export interface PausedSession {
  title: string;
  meta: string;
  exIdx: number;
  setIdx: number;
  phase: WorkoutPhase;
  history: Record<number, ExerciseHistoryEntry[]>;
  sessionStart: number;
  // Rest-countdown state captured at pause so resuming MID-REST rehydrates the
  // timer instead of resolving rest instantly (which would skip/reset the
  // exercise advance). epoch ms the rest ends at (remaining = max(0, restEndsAt
  // - now)); restInitialSec drives the ring; pendingAdvance marks an
  // inter-exercise rest (on end → transition+advance, not back to logging).
  // Optional — legacy snapshots (pre-fix) lack them → resume treats as no rest.
  restEndsAt?: number | null;
  restInitialSec?: number;
  pendingAdvance?: boolean;
}

// Phase 5 task_03: per-exercise breakdown saved cu sessionsHistory pentru
// IstoricDetail granular render. Optional field — backward compat pentru
// sesiuni persisted Phase 4 fără breakdown.
export interface SessionExerciseBreakdown {
  exerciseId: string;
  // RO/locale DISPLAY name shown in Istoric ("Impins din piept"). NOT an engine key.
  exerciseName: string;
  // English canonical engine key ("Flat DB Press") — the identity DP / PR records
  // key on. Persisted so the writeback (buildLogEntriesFromSummary) routes
  // logs[].ex from THIS, not the RO display name. Optional — legacy sessions
  // (pre-fix) carry only exerciseName; the writeback falls back to it.
  engineName?: string;
  sets: Array<{
    kg: number;
    reps: number;
    rating: 'usor' | 'potrivit' | 'greu';
    timestamp: number;
    isPR?: boolean;
    // BUILD F6b V2 #14 — the PR TYPE (weight|reps|volume) carried past the flat
    // isPR boolean when dp_rep_volume_pr_v1 is ON (spec §1b.1). Additive +
    // optional — every pre-flag fixture stays valid; OFF readers ignore it.
    prType?: 'weight' | 'reps' | 'volume';
    // Gym-log arc 2026-06-11: calibration level-set marker (rides history →
    // breakdown → durable logs row; detectPR excludes it from prevBest).
    calibration?: boolean;
    // dp_refused_rungs_v1 — the rec shown for this set (durable row `rk`).
    recKg?: number;
    // dp_short_rest_v1 — started well before the rest was over (durable row `sr`).
    shortRest?: true;
    // When this set was last corrected in Istoric (same stamp as its log row's editedAt).
    editedAt?: number;
    // C17-METRIC-DURATION-LOST — the PERFORMED seconds for a time/carry set
    // (Plank, Farmer's Walk, etc.). Captured live (ExerciseHistoryEntry.durationSec)
    // but was dropped at writeback, leaving the durable row at reps:0. Carried
    // through breakdown → LogEntry so Istoric shows the real held seconds. Additive
    // + optional — absent on reps sets → every existing consumer unchanged.
    durationSec?: number;
  }>;
  totalVolume: number; // sum(kg*reps)
  peakOneRM: number; // max Epley estimate across sets, 1 decimal
}

export interface LastSessionSummary {
  title: string;
  meta: string; // "5 seturi · 52 min · 12 450 kg" — display string (legacy + UI)
  ts: number; // Date.now() la finish
  // When a set of this finished session was last corrected (Istoric edit): the later
  // correction wins the sync merge over an older copy of the same session.
  editedAt?: number;
  // The post-session rating given on PostRpe (dp_session_rating_on_summary_v1). Absent
  // when the session was saved without one (abandoned, a friend's Live copy).
  rating?: 'usoara' | 'normala' | 'grea';
  // The session ran on the engine's lighter deload loads (dp_deload_rows_apart_v1).
  deload?: true;
  // Phase 4 task_10: numeric fields preserved separat de display string
  // pentru clean consumption (eliminate PostSummary parseMeta regex stub).
  // Optional pentru backward compat cand persisted pre-migration.
  sets?: number;
  durationMin?: number;
  volumeKg?: number;
  // Phase 5 task_03: per-exercise breakdown pentru IstoricDetail.
  exercises?: SessionExerciseBreakdown[];
  // Pre-workout readiness traffic-light persisted on the finished session so the
  // live energy engines read a per-session signal off recentSessions[*]. Derived
  // from the session's pre-workout intensityMod (the same plus/normal/minus
  // readiness bucket WorkoutPreview shows): plus->green, normal->yellow,
  // minus->red. Two engine vocabularies, ONE persisted value:
  //   - energyEmoji ('green'|'yellow'|'red') → energyAdjustment green-streak UP gate
  //   - energy (same value)                  → recovery red-flag + mesocycle red gate
  // (energyDirection — deload vocabulary — is DERIVED from energyEmoji at the
  // pipeline builder layer, NOT persisted as a third copy.) Optional + absent
  // when the session had no energy-check (direct Antrenor entry) → engines see
  // no-signal baseline. NU fabricate green when absent.
  energyEmoji?: 'green' | 'yellow' | 'red';
  energy?: 'green' | 'yellow' | 'red';
  // dp_deload_self_feed_fix_v1 — PROVENANCE of energyEmoji. true ONLY when the
  // persisted traffic-light came from the user's REAL EnergyCheck self-report
  // (sessionEnergy present at finish). Absent when the energyEmoji is merely the
  // engine's own deload band reflected back (no fresh user check). The deload
  // AA-trigger reads a session's red as a fresh "energy DOWN" data point; a
  // deload-derived red feeding the deload that produced it is the self-feeding
  // loop (the founder logged red on 100% of sets while PRing). The builder gates
  // the DOWN→deload stamping on this flag so only a user-reported red counts.
  // Optional + only written when the fix flag is ON → flag OFF byte-identical.
  energyUserReported?: boolean;
  // Training partner's name when this session came from them (partner.ts).
  fromPartner?: string;
  // Friends (uids) who were in the live session this one was trained in: each saved his
  // own, so it is not offered to them ("Trimite si lui").
  liveWith?: string[];
  // Trained with a friend, however it was shared (since 2026-12-22): its lifts do not say
  // what he prefers (regularLifts.js).
  withFriends?: boolean;
}

// ── Logs writeback shim (CRIT #2 shape-check audit chat 5) ─────────────────
// Post-D028 vanilla retire → React-side workoutStore.finishSession never
// persists logs to DB. Engine adapters (readiness/fatigue/adherence/MMI/
// stagnationDetector) consume DB.get('logs') → permanent input-starved.
//
// Per-set flat schema matches legacy src/pages/coach/logging.js:195 engine
// consumer contract (NOT session-aggregate — engines filter by l.session +
// l.ex + l.w). Cap 5000 entries matches legacy logging.js:198 convention.
// Newest-first (unshift) preserves dp.getLogs slice(0, n) recency assumption.
//
// Cross-refs:
//   - src/engine/fatigue.js#calculateFatigueScore reads l.session + l.ts
//   - src/engine/dp.js#getLogs reads l.ex + l.w slice top N recent
//   - src/engine/prEngine.js#detectPR reads l.ex + l.w + l.reps
export interface LogEntry {
  date: string;
  ex: string;
  w: number;
  kg: number;
  set: number;
  sets: number;
  reps: string;
  ts: number;
  session: number;
  isPR?: boolean;
  // Per-set numeric RPE derived from the coarse per-set rating (RATING_TO_RPE).
  // Optional — backward compat with pre-migration logs (no source rating on
  // them). dp.getState reads `lastLog.rpe || 7`; fatigue reads `l.rpe` (top-2
  // avg/session) — both default neutral 7 when absent (no crash, no fabrication).
  rpe?: number;
  // C17-METRIC-DURATION-LOST — the PERFORMED seconds for a time/carry set, carried
  // from the breakdown so the durable log row records the real held work (was lost
  // as reps:0). Absent on reps/weight sets → engine consumers (PR/volume/DP read
  // w/kg/reps) unchanged.
  durationSec?: number;
  // dp_refused_rungs_v1 — the load recommended for this set (dp/loggedRungs).
  rk?: number;
  // Set of a deload session: not read as his working level (dp/deloadRows.js).
  dl?: true;
  // Set started well before the rest was over: a weaker one is not read as lost strength (dp/shortRest.js).
  sr?: true;
  // Flat press done before the incline one the plan had first (dp/pressOrder.js).
  ff?: true;
  // When this row was last corrected (Istoric edit) — the later correction wins the merge.
  editedAt?: number;
  // The values the last corrections replaced and the marks they left (util/correctedRow.js).
  was?: string[];
  seen?: number[];
  // dp_gym_scoped_rungs_v1 — the active gym (dp-gyms id) the set was done at.
  g?: string;
}

export interface WorkoutState {
  exIdx: number;
  setIdx: number;
  phase: WorkoutPhase;
  prHit: boolean;
  prData: PRData | null; // Phase 4 task_10: details despre PR detected (NU just flag)
  history: Record<number, ExerciseHistoryEntry[]>;
  sessionStart: number | null;
  // Rest-countdown persistence (cycle-7 fix) — the live rest timer + the
  // pending inter-exercise advance lived ONLY in Workout.tsx local state; only
  // `phase` survived a re-mount. Re-entering phase:'rest' (tab-switch/background
  // then resume via SessionPill) reset the local countdown to 0 → the effect
  // resolved rest INSTANTLY and, for an inter-exercise rest, dumped the user back
  // on the already-completed exercise WITHOUT advancing. Persist the rest state so
  // a re-mount rehydrates:
  //   restEndsAt   — epoch ms the rest ends (remaining = max(0, restEndsAt - now));
  //                  null = not resting.
  //   restInitialSec — total rest seconds at entry (drives the SVG ring ratio).
  //   pendingAdvance — true when this is an INTER-EXERCISE rest (on end → run the
  //                    transition + advanceExercise, not back to logging).
  // Cleared on every session teardown (start/pause/resume/discard/finish/reset).
  restEndsAt: number | null;
  restInitialSec: number;
  pendingAdvance: boolean;
  // The next set's in-session recommendation (Codex audit 12-15, session #7): the
  // engine's ease after a hard set lived only in screen state, so a reload during the
  // rest went back to the planned load. Keyed to the session / slot / lift / set.
  liveRec?: { sessionStart: number; exIdx: number; ex: string; setIdx: number; base: number; kg: number; reps: number; msg: string | null } | null;
  /** The same for lifts he is not on now, after a set was moved or added to them. */
  nextRecs?: Array<{ sessionStart: number; exIdx: number; ex: string; setIdx: number; base: number; kg: number; reps: number; msg: string | null }>;
  /** Which lift each replacement of this session stands in for ("Inapoi la ..."), by the
   *  replacement's id. Of another session = none. */
  swapOrigins?: { sessionStart: number | null; byId: Record<string, SwapOrigin> } | null;
  lastRating: 'usoara' | 'normala' | 'grea' | null;
  pausedSnapshot: PausedSession | null;
  lastSession: LastSessionSummary | null;
  // Phase 4 task_21: persisted past sessions cumulative list pentru Istoric
  // tab list view + detail navigation. Reverse-chrono append (newest tail).
  sessionsHistory: LastSessionSummary[];
  streak: number;
  // U-05 (HIGH) — ISO day (YYYY-MM-DD) of last streak increment. Persisted.
  // null = niciun streak inca. Day-boundary logic: aceeasi zi = no-op, ziua
  // urmatoare = +1, gap > 1 zi = reset la 1. Fara asta "streak" era doar
  // numar total sesiuni (2 sesiuni/zi = "2 zile consecutive" minciuna).
  lastStreakDate: string | null;
  // U-03 (HIGH) — session intensity/pain context. null = sesiune fara adaptare
  // (intrare directa Antrenor → workout). Set de WorkoutPreview.handleStart din
  // location.state inainte de navigate workout. Persisted with the live / paused
  // session (2026-10-14: a reload must not drop a pain or "Mai usor" pick).
  sessionContext: SessionContext | null;
  // Founder 2026-10-14 ("am zis ca vreau picioare si a inceput antrenamentul de
  // umeri piept"): the override reached the preview only — Workout re-derived the
  // scheduled plan. Set at Start, PERSISTED (a reload / pause must resume the same
  // plan the logged sets are index-aligned to), cleared on session teardown.
  // null = the scheduled plan.
  sessionPlanOptions: SessionPlanOptions | null;
  // Pre-workout reframe (Daniel UX LOCK 2026-06-08) — the energy self-report
  // (energyLevel + intensityMod) recorded on EnergyCheck. Survives the
  // EnergyCheck → main → Start → time-screen → workout-preview round-trip that
  // location.state cannot (the hub remount drops navigation state). WorkoutPreview
  // reads it store-first. Runtime-only (NOT persisted), cleared on session
  // teardown — same lifecycle as sessionContext.
  sessionEnergy: SessionEnergy | null;
  // Optional pre-session TIME budget (minutes) the user picked on EnergyCheck
  // ("How much time today?"). null = no limit / skipped → the persona+fatigue-
  // derived cap is used unchanged (byte-identical to the prior behavior). When
  // set, composePlannedWorkoutToday SHRINKS the effective cap to fit (it never
  // EXTENDS past the persona cap — safety: user time only ever tightens it).
  // Persisted with the live / paused session (2026-10-14: the trim can drop a
  // MIDDLE exercise, so a reload that lost the budget re-derived a different plan
  // than the one the logged sets are index-aligned to); cleared on session
  // teardown so it never leaks to the next session.
  sessionTimeBudgetMin: number | null;
  /** When it was picked: it counts for that day only (pickedTime.ts). */
  sessionTimeBudgetAt?: number | null;
  // Vacation / no-gym pick for today's session (TimeBudget step) — only exercises
  // that need no bar, bench or machine. Cleared with the time budget.
  sessionBodyweightOnly: boolean;
  // Training friends (uids) picked for today on the TimeBudget step — the saved
  // session is sent to them (partner.ts). Cleared with the time budget.
  sessionTrainWith: string[];
  // The live session this workout belongs to (host = me when I started it with
  // friends, else the friend whose plan I joined) — beats go to liveSessions/<host>.
  // `friends` = the uids seen training in it (noteLiveFriends).
  liveSession: { host: string; startedAt: number; friends?: string[] } | null;
  // Friends' order marks ("Ocupat" / "Fa-l acum") already followed on this session's list,
  // key → the mark's time. Persisted: a mark stays fresh for minutes, so a workout reopened
  // meanwhile would move the exercise again. Same lifecycle as sessionExercises.
  followedMarks: Record<string, number>;
  // Tombstones — the `ts` of every logged session the user explicitly DELETED
  // from Istoric (mislogged workout, Daniel's wife). Plain removal from
  // sessionsHistory is not enough: the cloud sync merges by UNION (mergeArrayUnion
  // never drops a remote entry), so a deleted session would RESURRECT on the next
  // hydrate. The tombstone is the positive record of the deletion — synced + re-
  // applied on merge so it stays gone on every device (never-delete-without-record).
  deletedSessionTs: number[];
  // A session left open (never finished) whose rehydrate found it stale (>6h):
  // the logged sets wait here until boot saves them (lib/abandonedSession.ts).
  // Founder 2026-12-02: the friend's Monday push (13 sets, no Finish) vanished.
  abandonedSession: { sessionStart: number; history: Record<number, ExerciseHistoryEntry[]>; deload?: true } | null;
  // Daniel smoke 2026-05-28 (#2 + #6) — "Nu vreau" exhaustive cycle. Per-exIdx
  // set of English canonical engine names the user has refused this session
  // (the original + every prior swap). resolveRefusalSwap consults this so each
  // candidate is offered ONCE before showing the "ai incercat tot" exhausted
  // copy. Runtime-only (NOT persisted) — fresh slate every session, day-zero
  // refusal history doesn't shape today's pool. Per-exIdx because the slot may
  // legitimately be re-used across exercises (refusing Bench at exIdx=0 must not
  // hide Bench from a future session that opens it at the same slot).
  refusalTriedByEx: Record<number, string[]>;
  /**
   * The exercise actually PERFORMED at each slot after an in-session swap
   * (busy / refusal / missing-equipment). Keyed by exIdx. PostRpe reads this so a
   * saved session records the SUBSTITUTE actually done, not the original
   * recommendation (history-records-recommendation bug 2026-06-03). Runtime-only,
   * fresh per session — same lifecycle as refusalTriedByEx.
   */
  performedExercises: Record<number, { id: string; name: string; engineName?: string }>;
  /**
   * Founder swap redesign 2026-06-05 — exercises the user DROPPED from today's
   * session via the pick-list's "I don't want to do this" row. Keyed by exIdx,
   * value = the dropped exercise's identity (so the "skipped" recovery UI can
   * name it). A drop is index-STABLE (it does NOT splice the exercises array —
   * that would shift every history[exIdx]/performedExercises key) — the slot is
   * marked dropped and the advance loop skips it. The user can RESTORE a dropped
   * slot (restoreExercise) when the machine frees up. Runtime-only, fresh per
   * session — same lifecycle as refusalTriedByEx/performedExercises.
   */
  droppedExercises: Record<number, { id: string; name: string; engineName?: string }>;
  /**
   * Slots moved later by "Ocupat" (busy), keyed by their CURRENT index and kept
   * aligned by every reorder — the screen offers "Fa-l acum" for the pending ones.
   * Same lifecycle as droppedExercises.
   */
  deferredExercises: Record<number, { name: string; engineName?: string }>;
  /**
   * The session's exercise LIST as the screen runs it (order + identity after every
   * "Ocupat" defer / "Fa-l acum" / swap), tagged with its sessionStart. The logged
   * sets are index-keyed, so a re-mount mid-session (the page reloaded during a rest)
   * must restore THIS list, not the freshly re-derived plan — else the screen shows
   * one exercise while the sets land on another's slot (2026-12-15: Kickback set 1,
   * then "Overhead set 2" on the same slot). null = no session.
   */
  sessionExercises: { sessionStart: number; list: readonly PlannedExercise[]; load?: SessionLoadState } | null;
}

export interface SwapOrigin {
  original: PlannedExercise;
  /** Leaving it counted as a refusal. */
  refused: boolean;
  /** Left because the machine was busy. */
  busy: boolean;
}

/** How hard today's plan runs (deload / energy scale): a re-mount shows the eased kg from the first frame. */
export interface SessionLoadState {
  intensityMod: PlannedWorkoutOutput['intensityMod'];
  energyAdjustment: PlannedWorkoutOutput['energyAdjustment'] | null;
  deloadPctDecrement: number | null;
}

// ── §44-C1 Discriminated Union — WorkoutMode FSM tag ────────────────────────
// Pure-function selector `getCurrentMode(state)` derives a tagged variant out
// of the existing WorkoutState shape (zero breaking change to consumers care
// still field-access direct). 5 mutually exclusive modes per audit §44:
//   idle      → no active session + no paused snapshot + no lastSession
//   active    → sessionStart set (phase logging|rating|transition)
//   resting   → sessionStart set + phase=rest
//   paused    → pausedSnapshot present, sessionStart null
//   finished  → lastSession present + idle + no paused (postSession surface)
// Exhaustiveness compiler check via `switch` on .kind cu `default: never`.
export type WorkoutMode = 'idle' | 'active' | 'resting' | 'paused' | 'finished';

export type WorkoutModeView =
  | { kind: 'idle' }
  | { kind: 'active'; sessionStart: number; exIdx: number; phase: WorkoutPhase }
  | { kind: 'resting'; sessionStart: number; exIdx: number }
  | { kind: 'paused'; snapshot: PausedSession }
  | { kind: 'finished'; lastSession: LastSessionSummary };

// Minimum-fields shape accepted de getCurrentMode (avoid over-binding la
// WorkoutState complet). Consumers pot pass-in literal subscriptions individual
// din primitive selectors — stable refs, NU object-identity churn per render.
export interface WorkoutModeInputs {
  phase: WorkoutPhase;
  sessionStart: number | null;
  pausedSnapshot: PausedSession | null;
  lastSession: LastSessionSummary | null;
  exIdx: number;
}

// Derive current mode from minimum WorkoutState slice. Priority order:
//   1. active session (sessionStart !== null) → resting if phase=rest else active
//   2. paused snapshot (no live session)
//   3. finished (lastSession present, no live, no paused)
//   4. idle (default)
export function getCurrentMode(state: WorkoutModeInputs): WorkoutModeView {
  if (state.sessionStart !== null) {
    if (state.phase === 'rest') {
      return { kind: 'resting', sessionStart: state.sessionStart, exIdx: state.exIdx };
    }
    return {
      kind: 'active',
      sessionStart: state.sessionStart,
      exIdx: state.exIdx,
      phase: state.phase,
    };
  }
  if (state.pausedSnapshot !== null) {
    return { kind: 'paused', snapshot: state.pausedSnapshot };
  }
  if (state.lastSession !== null) {
    return { kind: 'finished', lastSession: state.lastSession };
  }
  return { kind: 'idle' };
}

export interface WorkoutActions {
  startSession: (sessionStart: number) => void;
  // HIGH-CODE-05 fix: title preserved from caller (real workout name) NU
  // hardcoded 'Push' lie. Maria 65 antreneaza picioare → pauzeaza → resume
  // → vede 'Push' was Bugatti truth violation. Caller (Workout.tsx) reads
  // getTodayWorkout().workoutTitle and passes here. Empty string fallback
  // non-localized marker PAUSED_SESSION_UNTITLED NU silent pretend.
  pauseSession: (title: string) => void;
  resumeSession: () => void;
  /**
   * Discards the CURRENT in-progress session without persisting to
   * `sessionsHistory` / `lastSession`. Mid-session abandon path.
   *
   * Cleared: `exIdx`, `setIdx`, `phase`, `prHit`, `prData`, `history`,
   * `sessionStart`, `pausedSnapshot`.
   *
   * Preserved: `sessionsHistory`, `streak`, `lastSession`, `lastRating`
   * (pre-session rating context kept — only the session being abandoned
   * goes away). See {@link reset} for active-session wipe that also
   * clears `lastRating`.
   */
  discardSession: () => void;
  finishSession: (summary: LastSessionSummary) => void;
  setPhase: (phase: WorkoutPhase) => void;
  /**
   * Persist the live rest-countdown state so a mid-rest re-mount rehydrates the
   * timer (instead of resolving rest instantly + skipping the advance). Called by
   * Workout.tsx whenever it enters / extends / exits a rest. `restEndsAt` null
   * clears the rest (remaining = max(0, restEndsAt - now)). See WorkoutState
   * restEndsAt/restInitialSec/pendingAdvance. `phase` (optional) moves the phase in
   * the SAME write: entering/leaving a rest was two persisted writes of the whole
   * store (sessionsHistory included, ~0.2 MB each on the founder's account).
   */
  setRestState: (rest: {
    restEndsAt: number | null;
    restInitialSec: number;
    pendingAdvance: boolean;
    phase?: WorkoutPhase;
  }) => void;
  logSet: (exIdx: number, entry: ExerciseHistoryEntry) => void;
  // Bug 4 — optional explicit target slot. No arg keeps the raw exIdx+1 advance;
  // callers pass nextActiveIdx so the cursor skips dropped / already-completed
  // slots and never lands a spurious rest before finish.
  /** `keepRest`: a running rest goes on, now for the exercise at `toIdx`. */
  advanceExercise: (toIdx?: number, keepRest?: boolean) => void;
  markPRHit: (data?: PRData) => void;
  setLastRating: (rating: 'usoara' | 'normala' | 'grea') => void;
  setLiveRec: (rec: Exclude<WorkoutState['liveRec'], undefined>) => void;
  // U-03 (HIGH) — set session intensity/pain context (WorkoutPreview.handleStart).
  setSessionContext: (ctx: SessionContext | null) => void;
  setSessionPlanOptions: (opts: SessionPlanOptions | null) => void;
  // Pre-workout reframe (Daniel UX LOCK 2026-06-08) — record the energy
  // self-report on EnergyCheck so it survives the round-trip back to
  // the hub before Start. null clears it. WorkoutPreview reads sessionEnergy
  // store-first (location.state fallback for legacy override entry points).
  setSessionEnergy: (energy: SessionEnergy | null) => void;
  // Pre-session TIME budget — set on EnergyCheck ("How much time today?"). null
  // clears the limit (back to persona-derived cap). composePlannedWorkoutToday
  // reads it to SHRINK the effective time cap (never extends it).
  setSessionTimeBudgetMin: (min: number | null) => void;
  setSessionBodyweightOnly: (on: boolean) => void;
  setSessionTrainWith: (uids: string[]) => void;
  setLiveSession: (live: WorkoutState['liveSession']) => void;
  /** A friend's order mark was followed; `keepMs` = how long a mark can still be read. */
  addFollowedMark: (key: string, at: number, keepMs: number) => void;
  // U-05 (HIGH) — day-boundary streak. `now` injectabil (default Date.now())
  // pentru determinism test. Aceeasi zi = no-op, ziua urmatoare = +1, gap > 1
  // zi (sau primul streak) = reset la 1.
  incrementStreak: (now?: number) => void;
  /**
   * Add a session the training partner logged (partner.ts acceptPartnerSession).
   * Same durable writes as finishSession (per-set logs + history + streak) WITHOUT
   * touching an in-progress session. No-op when that ts is already in history or
   * was deleted (tombstone).
   */
  importSession: (summary: LastSessionSummary) => void;
  resetStreak: () => void;
  /**
   * Swap the exercise at `exIdx` for an alternative (moat substitution — WP-5
   * in-session "Aparat ocupat" / "Nu vreau"). The exercise LIST itself lives in
   * the Workout screen's local state (sourced from getTodayWorkout); this action
   * owns only the store-side integrity: it CLEARS any sets logged so far for
   * `exIdx` (they belonged to the original, now-replaced exercise — meaningless
   * for the alternative) and, when the swap targets the CURRENT exercise, resets
   * `setIdx`/`phase` so logging restarts at set 1 of the new movement.
   *
   * RISK (§8.5) safety contract — surgical, no corruption:
   *   - NEVER touches `sessionStart`, `streak`, `lastSession`, `sessionsHistory`,
   *     `prHit`/`prData`, or any OTHER exercise's history.
   *   - Only `history[exIdx]` is dropped (the partial sets of the swapped-out
   *     movement). Sets already logged for prior exercises are invariant.
   *   - If `exIdx` is the current exercise and we are mid-rest/transition, phase
   *     returns to 'logging' at setIdx 0 (the new exercise starts fresh).
   * A swap on a NOT-yet-started exercise (no sets logged) is a no-op on history.
   */
  swapExercise: (
    exIdx: number,
    performed?: { id: string; name: string; engineName?: string },
    /** Back to a lift this slot already had: the sets done on it come back with it. */
    resume?: boolean,
    /** What `performed` stands in for, kept for the way back. */
    origin?: SwapOrigin,
  ) => void;
  /**
   * EDIT-LOG (founder 2026-07-15) — correct a mis-logged set's kg/reps.
   *
   * `editSessionSet` fixes a set logged EARLIER IN THE LIVE SESSION
   * (history[exIdx][setIdx]; rating/timestamp kept, kg/reps replaced). The
   * durable logs row does not exist yet (persisted at finish), so the store
   * mutation is the whole fix. Invalid target/edit → safe no-op.
   *
   * `editHistorySet` fixes a set in a FINISHED session: rewrites the summary in
   * `sessionsHistory` (+ `lastSession` when it is the same session) with
   * recomputed exercise aggregates, AND the matching durable DB('logs') row
   * (matched by the set's own timestamp; ts kept → sync-safe, local-wins).
   * The edited set drops its isPR flag when values changed. Invalid target →
   * safe no-op.
   */
  editSessionSet: (exIdx: number, setIdx: number, edit: { kg: number; reps: number; rating?: ExerciseHistoryEntry['rating'] }) => void;
  editHistorySet: (
    sessionTs: number,
    exerciseId: string,
    setIdx: number,
    edit: { kg: number; reps: number; rating?: 'usor' | 'potrivit' | 'greu' },
  ) => void;
  /**
   * Delete ONE logged set. `deleteSessionSet`: a set of the live session (the sets after it
   * move up). `deleteHistorySet`: a set of a FINISHED session — summary, totals, durable row
   * (tombstoned by the set's timestamp, so no sync brings it back) and records; the only set
   * of a session goes through `deleteSession`. Invalid target → safe no-op.
   */
  deleteSessionSet: (exIdx: number, setIdx: number) => void;
  deleteHistorySet: (sessionTs: number, exerciseId: string, setIdx: number) => void;
  /**
   * Delete a logged session from `sessionsHistory` by its `ts` (mislogged
   * workout — per-entry remove from Istoric). Records a tombstone
   * (`deletedSessionTs`) so the cloud sync cannot resurrect it on hydrate (the
   * union merge re-applies tombstones — see storeSync workout.apply). Idempotent
   * — deleting an absent/already-deleted ts is a safe no-op.
   *
   * Derived counters: `streak`/`lastStreakDate` are NOT recomputed here. Streak
   * is a forward-only day-boundary counter (incrementStreak), not a function of
   * sessionsHistory — silently rewinding it on an arbitrary mid-history delete
   * would be guesswork and could corrupt a legitimately-earned streak. We delete
   * only the session record the user pointed at; the streak stays as earned.
   * `lastSession` (the post-summary surface) is cleared only when it IS the
   * deleted session, so the "finished" surface doesn't keep showing a workout
   * the user just removed.
   */
  deleteSession: (ts: number) => void;
  /**
   * Daniel smoke 2026-05-28 (#2 + #6) — append an engine name to the per-exIdx
   * refusal-tried set so subsequent "Nu vreau" taps on the same slot skip names
   * already proposed (no ping-pong, no repeats until pool exhausted). Idempotent
   * — calling with an already-tried name is a no-op. Pure on store side; the
   * pool query lives in src/engine/alternativeFinder.js findRefusalPool.
   */
  markRefusalTried: (exIdx: number, engineName: string) => void;

  /**
   * Founder swap redesign 2026-06-05 — DROP the exercise at `exIdx` from today's
   * session (pick-list "I don't want to do this" row). Index-stable: marks the
   * slot dropped (droppedExercises[exIdx] = identity) and CLEARS history[exIdx]
   * (any partial sets are abandoned), but never splices the exercises array — so
   * every other slot's history/performedExercises key is invariant. The Workout
   * screen's advance loop skips dropped slots; the user can bring one back with
   * {@link restoreExercise}. Idempotent on an already-dropped slot.
   */
  dropExercise: (exIdx: number, identity: { id: string; name: string; engineName?: string }) => void;

  /**
   * Founder swap redesign 2026-06-05 — RESTORE a previously-dropped exercise
   * (the machine freed up). Clears droppedExercises[exIdx] and jumps the session
   * to that slot (exIdx set, setIdx 0, phase logging) so the user resumes it
   * fresh. No-op when the slot was not dropped.
   */
  restoreExercise: (exIdx: number) => void;

  /**
   * Founder Busy/Missing redesign 2026-06-12 — DEFER the exercise at `fromIdx` to
   * a LATER slot `toIdx` (in-session "Ocupat"). STORE-side half of the screen's
   * local exercises-array reorder: remaps EVERY index-keyed map (history /
   * performedExercises / refusalTriedByEx / droppedExercises) under the forward
   * rotation [fromIdx..toIdx] so no slot's state desyncs from its new position
   * (the index-keyed invariant). `exIdx`/`setIdx` are LEFT unchanged — the cursor
   * stays at fromIdx, which now holds the formerly-next pending exercise, so it
   * becomes current immediately. No-op unless `toIdx > fromIdx >= 0`.
   */
  deferExercise: (fromIdx: number, toIdx: number, identity?: { name: string; engineName?: string }) => void;
  /** Bring a later slot FORWARD to `toIdx` (reverse of deferExercise; clears its deferred marker). */
  bringExerciseForward: (fromIdx: number, toIdx: number) => void;
  /** Remember the session's exercise list as the screen runs it (see sessionExercises). */
  setSessionExercises: (sessionStart: number, list: readonly PlannedExercise[], load?: SessionLoadState) => void;

  /**
   * Resets ACTIVE-session runtime state only — NOT cumulative history.
   *
   * Cleared: `exIdx`, `setIdx`, `phase`, `prHit`, `prData`, `history`,
   * `sessionStart`, `lastRating`, `pausedSnapshot`.
   *
   * Preserved: `sessionsHistory`, `streak`, `lastSession` (cumulative
   * per-user data persisted across sessions via `partialize`).
   *
   * Differs from {@link discardSession} only by also clearing `lastRating`
   * (semantic: `reset` is a full active-session wipe, `discardSession`
   * is mid-session abandon — pre-session rating context preserved).
   *
   * For full-wipe semantics (Tier 0 erasure) see
   * `ResetDataConfirm` / `DeleteAccountConfirm`: they pair `reset()` with
   * `resetStreak()` + raw `setState({ lastSession: null, sessionsHistory: [] })`.
   */
  reset: () => void;
}
