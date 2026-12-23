// ══ WORKOUT STORE — Zustand State Machine V2 ══════════════════════════════
// Per DECISIONS.md §D015 §D016 + mockup wv2 object port React.
// Pure-function actions per ADR 026 §9, side-effects la I/O boundary
// (persist middleware Zustand pentru localStorage sync).
//
// Cross-refs:
//   - DECISIONS.md §D015 STRAT PIVOT React Andura Clasic
//   - DECISIONS.md §D-LEGACY-013 Auto-Aggression Detection (force-typing ELIMINATED)
//   - mockup andura-clasic.html wv2 object reference

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { todTs } from '../../db.js';
import { captureException } from '../../util/sentry.js';

// F1 fix (audit 2026-06-07, MED-HIGH) — quota-safe persist storage.
// zustand's createJSONStorage(() => localStorage) calls localStorage.setItem
// UNGUARDED inside the persist-wrapped `set`, so a QuotaExceededError on the
// `wv2-workout-store` write propagates straight out of finishSession → aborts
// PostRpe.handleSubmit before incrementStreak/navigate → the just-completed
// session is silently lost. Mirror the src/db.js DB.set soft-fail: try/catch
// the disk write, Sentry-capture + swallow QuotaExceededError so the in-memory
// state update + navigate still complete. Other errors bubble per contract.
const quotaSafeLocalStorage: Storage = {
  get length() { return localStorage.length; },
  clear: () => localStorage.clear(),
  key: (i) => localStorage.key(i),
  getItem: (k) => localStorage.getItem(k),
  removeItem: (k) => localStorage.removeItem(k),
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch (err) {
      if (err && (err as { name?: string }).name === 'QuotaExceededError') {
        try { captureException(err, { tags: { component: 'workoutStore.persist', key: k } }); } catch { /* swallow Sentry failure */ }
        return; // soft-fail: in-memory state stays correct; finish completes
      }
      throw err;
    }
  },
};

// ── Hygiene split (zero behavior change) ─────────────────────────────────────
// Pure types + the WorkoutMode FSM selector live in workoutStore.types.ts; pure
// computation helpers + their constants (energy map, logs writeback, overflow
// archive, streak math) live in workoutStore.logic.ts. They are re-exported
// here verbatim so every external importer of '../stores/workoutStore' resolves
// the SAME named symbols — consumers untouched. The store itself (single
// create(...) below) keeps its byte-identical public API + persist shape.
export type {
  WorkoutPhase,
  SessionIntensityMod,
  EnergyLight,
  EnergyLevelSelfReport,
  SessionEnergy,
  SessionPainContext,
  SessionContext,
  SessionPlanOptions,
  LivePlan,
  ExerciseHistoryEntry,
  PRData,
  PausedSession,
  SessionExerciseBreakdown,
  LastSessionSummary,
  LogEntry,
  WorkoutState,
  WorkoutMode,
  WorkoutModeView,
  WorkoutModeInputs,
  WorkoutActions,
} from './workoutStore.types';
export { getCurrentMode } from './workoutStore.types';
export {
  PAUSED_SESSION_UNTITLED,
  energyLightForIntensityMod,
  LOGS_MAX,
  SESSIONS_HISTORY_MAX,
  buildLogEntriesFromSummary,
  persistSessionLogs,
  archiveOverflowSessions,
  purgeDeletedSessionLogs,
  diffCalendarDays,
  nextStreak,
  scheduledTrainingDaysMissed,
  resolveStreakActiveWeek,
} from './workoutStore.logic';

import type {
  WorkoutPhase,
  WorkoutState,
  WorkoutActions,
  LogEntry,
} from './workoutStore.types';
import {
  PAUSED_SESSION_UNTITLED,
  SESSIONS_HISTORY_MAX,
  buildLogEntriesFromSummary,
  persistSessionLogs,
  archiveOverflowSessions,
  purgeDeletedSessionLogs,
  cameTooSoon,
  diffCalendarDays,
  nextStreak,
  resolveStreakActiveWeek,
  applySetEditToSummary,
  applySetEditToLogs,
  applySetDeleteToSummary,
  purgeDeletedSetLog,
  logKeyOfExercise,
  restampPRFlags,
  stampSet,
} from './workoutStore.logic';
import { DB } from '../../db.js';
import { isEnabled } from '../../util/featureFlags.js';
import { closeIgnored } from '../../engine/liftProposalStorage.js';
import { saveBusy } from '../../engine/crowdedStations.js';
import { stampAfter } from '../lib/storeMerge';
import { refreshPRRecordsFromLogs } from '../lib/prRecordsWriteback';
import { correctionMark } from '../../util/correctedRow.js';
import type { ExerciseHistoryEntry } from './workoutStore.types';

// dp_keep_swapped_sets_v1 (Codex audit 12-15, session #2) — sets already logged on a
// slot that is then swapped ("Ocupat" / "Lipsa") or dropped ("Nu vreau") were DELETED
// with the slot: never in the summary, never in `logs`, the engine never saw them.
// They move to an archive slot past the plan (no defer / bring-forward remap ever
// reaches it) and are saved like any other — each set carries its own lift name.
export const RETIRED_SLOT_BASE = 1000;
function retireSlotSets(
  history: Record<number, ExerciseHistoryEntry[]>,
  exIdx: number,
): Record<number, ExerciseHistoryEntry[]> {
  const { [exIdx]: retired, ...rest } = history;
  if (!retired?.length || !isEnabled('dp_keep_swapped_sets_v1')) return rest;
  let slot = RETIRED_SLOT_BASE;
  while (rest[slot]) slot++;
  return { ...rest, [slot]: retired };
}

const retiredOf = (history: Record<number, ExerciseHistoryEntry[]>, name: string | undefined) =>
  Object.entries(history).filter(([k, sets]) => Number(k) >= RETIRED_SLOT_BASE && name !== undefined && sets[0]?.engineName === name);

/** Sets done on `name` before its slot was given to another lift. */
export const retiredSetsOf = (history: Record<number, ExerciseHistoryEntry[]>, name: string | undefined): number =>
  retiredOf(history, name).reduce((n, [, sets]) => n + sets.length, 0);

/** The other way: the sets done on `name` before its slot was given away are back in it. */
function resumeSlotSets(
  history: Record<number, ExerciseHistoryEntry[]>,
  exIdx: number,
  name: string | undefined,
): Record<number, ExerciseHistoryEntry[]> {
  if (!name || !isEnabled('swap_remaining_sets_v1')) return history;
  const mine = retiredOf(history, name);
  if (mine.length === 0) return history;
  const rest = Object.fromEntries(Object.entries(history).filter((e) => !mine.some(([k]) => k === e[0])));
  return { ...rest, [exIdx]: mine.flatMap(([, sets]) => sets).sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0)) };
}

// The kept session list (Workout re-mount source) with slot `fromIdx` moved to
// `toIdx` — the same move the screen makes on its local list. Left as-is when
// it belongs to another session or the indices fall outside it.
function moveKeptSlot(s: WorkoutState, fromIdx: number, toIdx: number): WorkoutState['sessionExercises'] {
  const kept = s.sessionExercises;
  if (!kept || kept.sessionStart !== s.sessionStart || Math.max(fromIdx, toIdx) >= kept.list.length) return kept;
  const list = kept.list.slice();
  const [moved] = list.splice(fromIdx, 1);
  list.splice(toIdx, 0, moved!);
  return { ...kept, list };
}

// APP-LIFECYCLE-01 — max age of a persisted in-progress live session before it
// is treated as stale on rehydrate. 08.063 persists the in-progress session
// (sessionStart + exIdx/setIdx/phase/history/prHit/prData) so an accidental
// reload resumes it; but a session abandoned hours ago (closed tab overnight,
// PWA OS-killed mid-set) rehydrates a ghost "live session" pill that getCurrentMode
// reads as 'active'. Discard the in-progress fields (KEEP sessionsHistory/streak/
// lastSession) when the rehydrated session's last set is older than this window.
const MAX_LIVE_SESSION_MS = 6 * 60 * 60 * 1000; // 6h

// The same window for an app the OS kept in memory: rehydrate never runs there, so a
// session left open on Monday was still "live" on Wednesday. Counted from the last set,
// so a long session still being logged is never cut.
function isStale({ sessionStart, history }: Pick<WorkoutState, 'sessionStart' | 'history'>, now: number): boolean {
  if (sessionStart === null) return false;
  const last = Math.max(sessionStart, ...Object.values(history ?? {}).flat().map((s) => s.timestamp ?? 0));
  return now - last > MAX_LIVE_SESSION_MS;
}
export function isLiveSessionStale(now: number = Date.now()): boolean {
  return isStale(useWorkoutStore.getState(), now);
}

/** The session ran on deload loads. "Mai greu azi" replaces them, unless pain lightened it again. */
function ranAsDeload(s: Pick<WorkoutState, 'sessionExercises' | 'sessionContext'>, start: number | null): boolean {
  const load = s.sessionExercises?.sessionStart === start ? s.sessionExercises?.load : undefined;
  if (load?.intensityMod !== 'minus' || !((load.deloadPctDecrement ?? 0) > 0)) return false;
  return s.sessionContext?.userIntensity !== 'plus' || s.sessionContext.painContext != null;
}

export const useWorkoutStore = create<WorkoutState & WorkoutActions>()(
  persist(
    (set, get) => ({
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
      lastSession: null,
      sessionsHistory: [],
      streak: 0,
      lastStreakDate: null,
      sessionContext: null,
      sessionPlanOptions: null,
      sessionEnergy: null,
      sessionTimeBudgetMin: null,
      sessionBodyweightOnly: false,
      sessionTrainWith: [],
      liveSession: null,
      refusalTriedByEx: {},
      performedExercises: {},
      sessionExercises: null,
      followedMarks: {},
      droppedExercises: {},
      deferredExercises: {},
      deletedSessionTs: [],
      abandonedSession: null,

      startSession: (sessionStart) =>
        set((s) => ({
          // Sets logged before that pause are real training: boot's rescue saves them on
          // their own day. Throwing a pause away is what "discard" is for.
          ...(s.pausedSnapshot && Object.values(s.pausedSnapshot.history).some((sets) => sets.length > 0)
            ? { abandonedSession: { sessionStart: s.pausedSnapshot.sessionStart, history: s.pausedSnapshot.history, ...(ranAsDeload(s, s.pausedSnapshot.sessionStart) ? { deload: true as const } : {}) } }
            : {}),
          sessionStart,
          phase: 'logging',
          exIdx: 0,
          setIdx: 0,
          prHit: false,
          prData: null,
          history: {},
          // Fresh start — no rest carried from any prior/abandoned session.
          restEndsAt: null,
          restInitialSec: 0,
          pendingAdvance: false,
          // A fresh start SUPERSEDES any abandoned pause — the user tapped Start
          // for a NEW workout, so the lingering pausedSnapshot (which would make
          // getCurrentMode report 'paused' and dead-end the Workout mount) is
          // dropped. Without this clear, a paused-but-not-resumed/discarded user
          // could never train again (BLOCKER 2026-06-13).
          pausedSnapshot: null,
          // Daniel smoke 2026-05-28 (#2 + #6) — fresh refusal slate per session.
          refusalTriedByEx: {},
          performedExercises: {},
          sessionExercises: null,
          followedMarks: {},
          // Codex fix-review 12-16 ww #5 — the in-session rec belongs to that session only.
          liveRec: null,
      droppedExercises: {},
      deferredExercises: {},
        })),

      // HIGH-CODE-05 fix: title preserved from caller (real workout name)
      // NU hardcoded 'Push' lie. Empty/whitespace title → non-localized marker
      // PAUSED_SESSION_UNTITLED (Bugatti truth — NU silent fallback la 'Push';
      // ResumeSessionCard resolves it to locale-aware copy via t()).
      // Caller (Workout.tsx) reads getTodayWorkout().workoutTitle.
      pauseSession: (title) =>
        set((s) => {
          const safeTitle = title.trim() === '' ? PAUSED_SESSION_UNTITLED : title;
          return {
            pausedSnapshot: s.sessionStart
              ? {
                  title: safeTitle,
                  meta: `ex ${s.exIdx + 1}`,
                  exIdx: s.exIdx,
                  setIdx: s.setIdx,
                  phase: s.phase,
                  history: s.history,
                  sessionStart: s.sessionStart,
                  // Carry the live rest timer into the snapshot so resume mid-rest
                  // rehydrates it (instead of resolving instantly + skipping the
                  // exercise advance). Absolute restEndsAt survives the pause gap.
                  restEndsAt: s.restEndsAt,
                  restInitialSec: s.restInitialSec,
                  pendingAdvance: s.pendingAdvance,
                }
              : null,
            phase: 'idle',
            sessionStart: null,
            // Live rest fields go idle alongside the live session (they live on
            // the snapshot now; resumeSession restores them).
            restEndsAt: null,
            restInitialSec: 0,
            pendingAdvance: false,
          };
        }),

      resumeSession: () =>
        set((s) =>
          s.pausedSnapshot
            ? {
                exIdx: s.pausedSnapshot.exIdx,
                setIdx: s.pausedSnapshot.setIdx,
                phase: s.pausedSnapshot.phase,
                history: s.pausedSnapshot.history,
                sessionStart: s.pausedSnapshot.sessionStart,
                // Rehydrate the rest timer captured at pause (legacy snapshots
                // lacking these fields → no rest, idle defaults).
                restEndsAt: s.pausedSnapshot.restEndsAt ?? null,
                restInitialSec: s.pausedSnapshot.restInitialSec ?? 0,
                pendingAdvance: s.pausedSnapshot.pendingAdvance ?? false,
                pausedSnapshot: null,
              }
            : {}
        ),

      discardSession: () =>
        set({
          phase: 'idle',
          exIdx: 0,
          setIdx: 0,
          history: {},
          sessionStart: null,
          restEndsAt: null,
          restInitialSec: 0,
          pendingAdvance: false,
          prHit: false,
          prData: null,
          pausedSnapshot: null,
          sessionContext: null,
          sessionPlanOptions: null,
          sessionEnergy: null,
          sessionTimeBudgetMin: null,
          sessionBodyweightOnly: false,
          sessionTrainWith: [],
          liveSession: null,
          refusalTriedByEx: {},
          performedExercises: {},
          sessionExercises: null,
          followedMarks: {},
          // Codex fix-review 12-16 ww #5 — the in-session rec belongs to that session only.
          liveRec: null,
      droppedExercises: {},
      deferredExercises: {},
        }),

      finishSession: (finished) =>
        set((s) => {
          closeIgnored(); // a lift proposal he started past without answering
          saveBusy(); // the machines he found busy today
          const summary = {
            ...finished,
            ...(ranAsDeload(s, s.sessionStart) ? { deload: true as const } : {}),
            // Trained with a friend: picked before the start, or his plan joined (regularLifts.js).
            ...((s.sessionTrainWith?.length ?? 0) > 0 || s.sessionPlanOptions?.livePlan || s.liveSession ? { withFriends: true as const } : {}),
          };
          // CRIT #2 shape-check audit chat 5 — persist per-set logs to DB so
          // engine adapters (readiness/fatigue/adherence/MMI/stagnationDetector)
          // receive real session history from React production path. Pure
          // side-effect at action boundary per ADR 026 §9 (engines read DB
          // synchronously; localStorage write is sync). Soft-fail inside
          // persistSessionLogs preserves zero-throw render contract.
          // Safety net (Daniel P0 2026-06-05): persistSessionLogs early-returns
          // when sessionStart is null. The 'finished' mount-gate bug left
          // sessionStart null for every returning user → engine logs NEVER
          // written. Fall back to the summary's own timestamp so the per-set
          // logs the engine reads are written no matter the session lifecycle.
          const sessionGroupStart = s.sessionStart ?? summary.ts ?? Date.now();
          persistSessionLogs(summary, sessionGroupStart);
          // U-11 (MED): rolling cap SESSIONS_HISTORY_MAX — slice ultimele N
          // (newest-tail) ca persist sa nu depaseasca quota localStorage.
          // 08.040: archiveaza overflow-ul (sesiunile vechi care ar cadea afara)
          // in Tier-1 IDB INAINTE de slice — zero pierdere silentioasa.
          const nextHistory = [...s.sessionsHistory, summary];
          archiveOverflowSessions(nextHistory);
          return {
            phase: 'idle' as WorkoutPhase,
            sessionStart: null,
            restEndsAt: null,
            restInitialSec: 0,
            pendingAdvance: false,
            lastSession: summary,
            // Phase 4 task_21: append la sessionsHistory cumulative list
            // pentru Istoric tab. Newest tail (reverse-chrono UI iter pe display).
            sessionsHistory: nextHistory.slice(-SESSIONS_HISTORY_MAX),
            exIdx: 0,
            setIdx: 0,
            history: {},
            sessionContext: null,
            sessionPlanOptions: null,
            sessionEnergy: null,
            sessionTimeBudgetMin: null,
            sessionBodyweightOnly: false,
            sessionTrainWith: [],
            liveSession: null,
            refusalTriedByEx: {},
            performedExercises: {},
            sessionExercises: null,
            followedMarks: {},
            // Codex fix-review 12-16 ww #5 — the in-session rec belongs to that session only.
            liveRec: null,
      droppedExercises: {},
      deferredExercises: {},
          };
        }),

      setPhase: (phase) => set({ phase }),

      // Persist the live rest-countdown so a mid-rest re-mount rehydrates it
      // (cycle-7 fix). Workout.tsx calls this on every rest enter/extend/exit.
      setRestState: ({ restEndsAt, restInitialSec, pendingAdvance, phase }) =>
        set(phase ? { restEndsAt, restInitialSec, pendingAdvance, phase } : { restEndsAt, restInitialSec, pendingAdvance }),

      logSet: (exIdx, entry) =>
        set((s) => ({
          history: {
            ...s.history,
            // Phase 4 task_14: auto-stamp timestamp dacă nu provided pentru
            // aaFrictionDetect fast_sets interval calculation. Backward compat
            // existing test call sites care nu specifica timestamp.
            [exIdx]: [
              ...(s.history[exIdx] || []),
              {
                ...entry,
                timestamp: entry.timestamp ?? Date.now(),
                ...(cameTooSoon(s, exIdx, entry) ? { shortRest: true as const } : {}),
              },
            ],
          },
        })),

      // Bug 4 — optional explicit target slot. Default (no arg / negative) keeps
      // the raw exIdx+1 advance, byte-identical to before; callers pass
      // nextActiveIdx so the cursor skips dropped / already-completed slots and
      // never lands a spurious rest before finish.
      advanceExercise: (toIdx, keepRest = false) =>
        set((s) => ({
          exIdx: typeof toIdx === 'number' && toIdx >= 0 ? toIdx : s.exIdx + 1,
          setIdx: 0,
          // The lift he was resting for was skipped: the rest is the same one.
          ...(keepRest && s.phase === 'rest' ? { pendingAdvance: false } : {
          phase: 'logging' as WorkoutPhase,
          // A rest left behind kept the partner's strip on "rest mm:ss" while training
          // the next exercise (audit 12-21).
          restEndsAt: null,
          restInitialSec: 0,
          pendingAdvance: false,
          }),
        })),

      // WP-5 moat substitution — swap exercise at exIdx for an alternative. The
      // list lives in Workout screen local state; here we own only store-side
      // integrity. Drop history[exIdx] (partial sets belonged to the original);
      // when swapping the CURRENT exercise, reset setIdx/phase so the new
      // movement starts fresh at set 1. Never touches sessionStart/streak/
      // lastSession/sessionsHistory/other-index history (safety contract §8.5).
      swapExercise: (exIdx, performed, resume = false, origin) =>
        set((s) => {
          const isCurrent = s.exIdx === exIdx;
          const retired = retireSlotSets(s.history, exIdx);
          return {
            history: resume ? resumeSlotSets(retired, exIdx, performed?.engineName) : retired,
            // Record the substitute actually performed at this slot so the saved
            // session (PostRpe) reflects what was DONE, not the original plan
            // (history-records-recommendation bug 2026-06-03).
            performedExercises: performed
              ? { ...s.performedExercises, [exIdx]: performed }
              : s.performedExercises,
            ...(origin && performed ? { swapOrigins: {
              sessionStart: s.sessionStart,
              byId: { ...(s.swapOrigins?.sessionStart === s.sessionStart ? s.swapOrigins.byId : {}), [performed.id]: origin },
            } } : {}),
            ...(isCurrent
              ? { setIdx: 0, phase: 'logging' as WorkoutPhase, prHit: false, prData: null }
              : {}),
          };
        }),

      // EDIT-LOG (founder 2026-07-15) — correct a mis-logged set IN the live
      // session. Pure history mutation: kg/reps replaced, rating/timestamp kept
      // (the durable logs row does not exist until finish). Invalid target/edit
      // → no-op. The next set's autoregulation reads the corrected history.
      editSessionSet: (exIdx, setIdx, edit) =>
        set((s) => {
          const sets = s.history[exIdx];
          const target = sets?.[setIdx];
          if (
            !target || target.durationSec ||
            !Number.isFinite(edit.kg) || edit.kg < 0 ||
            !Number.isFinite(edit.reps) || !Number.isInteger(edit.reps) || edit.reps <= 0
          ) return {};
          const newSets = sets!.map((h, i) => (i === setIdx ? { ...h, kg: edit.kg, reps: edit.reps, ...(edit.rating ? { rating: edit.rating } : {}) } : h));
          // The set that raised the record banner was wrong: the banner goes with it.
          const pr = s.prData;
          const raisedBanner = s.prHit && pr?.exercise === target.exerciseName && pr?.kg === target.kg
            && (edit.kg !== target.kg || edit.reps !== target.reps);
          return { history: { ...s.history, [exIdx]: newSets }, ...(raisedBanner ? { prHit: false, prData: null } : {}) };
        }),

      // A set logged by mistake leaves the live session; the ones after it move up.
      deleteSessionSet: (exIdx, setIdx) =>
        set((s) => {
          const sets = s.history[exIdx];
          const target = sets?.[setIdx];
          if (!sets || !target) return {};
          const left = sets.filter((_, i) => i !== setIdx);
          const { [exIdx]: _emptied, ...others } = s.history;
          // The record banner goes with the set that raised it, unless a twin still holds it.
          const pr = s.prData;
          const raisedBanner = s.prHit && pr?.exercise === target.exerciseName && pr?.kg === target.kg
            && !left.some((h) => h.kg === target.kg && h.reps >= target.reps);
          return {
            history: left.length > 0 ? { ...s.history, [exIdx]: left } : others,
            // It was computed for the set after the ones just counted.
            ...(s.liveRec?.exIdx === exIdx ? { liveRec: null } : {}),
            ...(raisedBanner ? { prHit: false, prData: null } : {}),
          };
        }),

      // EDIT-LOG — correct a mis-logged set in a FINISHED session: summary
      // (sessionsHistory + lastSession) via applySetEditToSummary + the durable
      // DB('logs') row via applySetEditToLogs (matched by the set's timestamp;
      // ts kept → sync-safe local-wins). Invalid target → safe no-op.
      editHistorySet: (sessionTs, exerciseId, setIdx, edit) =>
        set((s) => {
          const pos = s.sessionsHistory.findIndex((sess) => sess.ts === sessionTs);
          if (pos === -1) return {};
          const edited = applySetEditToSummary(s.sessionsHistory[pos]!, exerciseId, setIdx, edit);
          if (edited === null || edited === s.sessionsHistory[pos]) return {};
          // The correction carries its own time, so the other device and the cloud take it
          // over their older copy of the same session (Codex audit 12-15, sync #8).
          const editedAt = stampAfter(s.sessionsHistory[pos]!.editedAt);
          // Durable engine row — matched by the edited set's own timestamp.
          const setTs = edited.exercises
            ?.find((e) => e.exerciseId === exerciseId)?.sets[setIdx]?.timestamp;
          if (Number.isFinite(setTs)) {
            try {
              const logs = (DB.get('logs') as LogEntry[] | null) ?? [];
              const newLogs = applySetEditToLogs(logs, setTs as number, edit);
              if (newLogs) {
                DB.set('logs', newLogs.map((r, i) => (r.ts === setTs ? { ...r, ...correctionMark(logs[i]!, editedAt), editedAt } : r)));
                // The record a typo set goes with it; a set corrected upwards counts at once.
                refreshPRRecordsFromLogs({ older: () => s.sessionsHistory.flatMap((x) => (x.ts === sessionTs ? [] : buildLogEntriesFromSummary(x, x.ts))) });
              }
            } catch { /* logs write must never block the summary fix */ }
          }
          // The record banner raised by the corrected set goes with it, as in the live edit
          // above (audit 12-21: a typo PR corrected in Istoric kept the banner up).
          const exBefore = s.sessionsHistory[pos]!.exercises?.find((e) => e.exerciseId === exerciseId);
          const before = exBefore?.sets[setIdx];
          const pr = s.prData;
          const raisedBanner = s.prHit && s.lastSession?.ts === sessionTs && before != null
            && pr?.exercise === exBefore?.exerciseName && pr?.kg === before.kg
            && (edit.kg !== before.kg || edit.reps !== before.reps);
          const history = s.sessionsHistory.map((sess, i) => (i === pos ? { ...stampSet(edited, exerciseId, setIdx, editedAt), editedAt } : sess));
          // The PR flags of that lift follow a load correction, in this and the later sessions
          // (a rating-only fix changes no record).
          const editedEx = edited.exercises?.find((e) => e.exerciseId === exerciseId);
          const loadChanged = before != null && (edit.kg !== before.kg || edit.reps !== before.reps);
          const restamped = editedEx && loadChanged ? restampPRFlags(history, [logKeyOfExercise(editedEx)], sessionTs) : null;
          const nextHistory = restamped ?? history;
          const lastTs = s.lastSession?.ts;
          const last = nextHistory.find((x) => x.ts === lastTs);
          return {
            sessionsHistory: nextHistory,
            ...(last && (lastTs === sessionTs || last !== history.find((x) => x.ts === lastTs)) ? { lastSession: last } : {}),
            ...(raisedBanner ? { prHit: false, prData: null } : {}),
          };
        }),

      deleteHistorySet: (sessionTs, exerciseId, setIdx) => {
        const target = get().sessionsHistory.find((sess) => sess.ts === sessionTs);
        const edited = target && applySetDeleteToSummary(target, exerciseId, setIdx);
        if (!target || !edited) return;
        if (!edited.exercises?.length) {
          get().deleteSession(sessionTs);
          return;
        }
        set((s) => {
          const ex = target.exercises!.find((e) => e.exerciseId === exerciseId)!;
          const gone = ex.sets[setIdx]!;
          // Its own time, so the other device and the cloud take it over their older copy.
          const editedAt = stampAfter(target.editedAt);
          const history = s.sessionsHistory.map((sess) => (sess === target ? { ...edited, editedAt } : sess));
          purgeDeletedSetLog(ex, setIdx, edited, history);
          const nextHistory = restampPRFlags(history, [logKeyOfExercise(ex)], sessionTs) ?? history;
          const pr = s.prData;
          const raisedBanner = s.prHit && s.lastSession?.ts === sessionTs
            && pr?.exercise === ex.exerciseName && pr?.kg === gone.kg
            && !ex.sets.some((x, i) => i !== setIdx && x.kg === gone.kg && x.reps >= gone.reps);
          const lastTs = s.lastSession?.ts;
          const last = nextHistory.find((x) => x.ts === lastTs);
          return {
            sessionsHistory: nextHistory,
            ...(last && last !== s.sessionsHistory.find((x) => x.ts === lastTs) ? { lastSession: last } : {}),
            ...(raisedBanner ? { prHit: false, prData: null } : {}),
          };
        });
      },

      // Delete a logged session (mislogged workout) by its ts. Removes it from
      // sessionsHistory + records a tombstone so cloud sync can't resurrect it.
      // lastSession cleared only when it IS the deleted one (no stale post-summary
      // surface). streak intentionally NOT rewound (see WorkoutActions.deleteSession
      // doc — forward-only day-boundary counter, not derived from history).
      deleteSession: (ts) =>
        set((s) => {
          if (!Number.isFinite(ts)) return {};
          const deleted = s.sessionsHistory.find((sess) => sess.ts === ts);
          if (!deleted) return {};
          // Cycle-5 audit (LOW): also remove the deleted session's per-set log rows
          // from DB('logs') + recompute pr-records from the SURVIVING logs, so a PR
          // from a mislogged (now-deleted) session doesn't linger on the PR Wall +
          // inflate the Records count. Side-effect at the action boundary (same
          // pattern as finishSession→persistSessionLogs); soft-fail inside.
          const remaining = s.sessionsHistory.filter((sess) => sess.ts !== ts);
          purgeDeletedSessionLogs(deleted, ts, remaining);
          // The later sets of the deleted lifts may hold or lose a PR now (flags re-stamped).
          const restamped = restampPRFlags(remaining, (deleted.exercises ?? []).map(logKeyOfExercise), ts);
          const nextHistory = restamped ?? remaining;
          const lastTs = s.lastSession?.ts;
          const last = restamped && lastTs !== ts ? restamped.find((x) => x.ts === lastTs) : undefined;
          return {
            sessionsHistory: nextHistory,
            ...(last && last !== remaining.find((x) => x.ts === lastTs) ? { lastSession: last } : {}),
            deletedSessionTs: s.deletedSessionTs.includes(ts)
              ? s.deletedSessionTs
              : [...s.deletedSessionTs, ts],
            // When the deleted session IS the last one, clear the post-summary
            // surface — incl. the Home "PR last session" banner (prHit/prData),
            // otherwise deleting the PR-earning session leaves a stale PR banner.
            ...(s.lastSession?.ts === ts
              ? { lastSession: null, prHit: false, prData: null }
              : {}),
          };
        }),

      // Daniel smoke 2026-05-28 (#2 + #6) — exhaustive "Nu vreau" pool tracking.
      // Idempotent append per-exIdx (Set + spread to drop dupes, ordered preserved
      // first-seen-first so the candidates pool ordering stays predictable).
      markRefusalTried: (exIdx, engineName) =>
        set((s) => {
          if (typeof engineName !== 'string' || engineName.length === 0) return {};
          const prior = s.refusalTriedByEx[exIdx] ?? [];
          if (prior.includes(engineName)) return {};
          return {
            refusalTriedByEx: {
              ...s.refusalTriedByEx,
              [exIdx]: [...prior, engineName],
            },
          };
        }),

      // Founder swap redesign 2026-06-05 — DROP the exercise at exIdx (pick-list
      // "I don't want to do this"). Index-stable: mark the slot dropped + clear
      // its partial history; never splice the array (would shift every other
      // index-keyed map). Idempotent. The screen's advance loop skips dropped
      // slots; restoreExercise brings one back.
      dropExercise: (exIdx, identity) =>
        set((s) => {
          if (s.droppedExercises[exIdx]) return {};
          return {
            history: retireSlotSets(s.history, exIdx),
            droppedExercises: { ...s.droppedExercises, [exIdx]: identity },
          };
        }),

      // Founder swap redesign 2026-06-05 — RESTORE a dropped slot (machine freed
      // up). Clear its drop marker + jump the session to it fresh (setIdx 0,
      // logging). No-op when the slot was not dropped.
      restoreExercise: (exIdx) =>
        set((s) => {
          if (!s.droppedExercises[exIdx]) return {};
          const { [exIdx]: restored, ...rest } = s.droppedExercises;
          return {
            history: resumeSlotSets(s.history, exIdx, restored?.engineName),
            droppedExercises: rest,
            exIdx,
            setIdx: 0,
            phase: 'logging' as WorkoutPhase,
          };
        }),

      // Founder Busy/Missing redesign 2026-06-12 — DEFER the exercise at `fromIdx`
      // to a LATER slot `toIdx` (in-session "Ocupat": the machine is busy, move it
      // back and surface it again later — maybe it freed up). This is the STORE-side
      // half of an array reorder the Workout screen performs on its local exercises
      // list; here we keep every index-keyed map (history / performedExercises /
      // refusalTriedByEx / droppedExercises) ALIGNED to the new positions so no
      // slot's logged sets / tried-set / drop marker desync (the central invariant —
      // see workoutStore.types WorkoutState doc). The move is a forward rotation of
      // [fromIdx..toIdx]: element fromIdx → toIdx, every index in (fromIdx, toIdx]
      // shifts DOWN by one. `exIdx`/`setIdx` are LEFT untouched — the cursor stays at
      // fromIdx, which now holds what used to be the next pending exercise, so it
      // becomes current immediately with its own progress intact. No-op when the
      // indices are out of order / equal (defer must move strictly forward). Pure
      // index arithmetic; never touches sessionStart/streak/history of unaffected
      // slots. The screen only ever defers a NOT-yet-started current exercise behind
      // PENDING ones, so in practice the shifted range carries empty history — but the
      // remap is total so a refusal-tried / partially-logged slot would survive too.
      deferExercise: (fromIdx, toIdx, identity) =>
        set((s) => {
          if (
            !Number.isInteger(fromIdx) ||
            !Number.isInteger(toIdx) ||
            toIdx <= fromIdx ||
            fromIdx < 0
          ) {
            return {};
          }
          // Remap one index-keyed map under the forward rotation [fromIdx..toIdx].
          const remap = <V,>(m: Record<number, V>): Record<number, V> => {
            const next: Record<number, V> = {};
            for (const [k, v] of Object.entries(m)) {
              const i = Number(k);
              let ni = i;
              if (i === fromIdx) ni = toIdx; // the moved slot lands at toIdx
              else if (i > fromIdx && i <= toIdx) ni = i - 1; // leapfrogged slots shift down
              next[ni] = v;
            }
            return next;
          };
          return {
            history: remap(s.history),
            performedExercises: remap(s.performedExercises),
            refusalTriedByEx: remap(s.refusalTriedByEx),
            droppedExercises: remap(s.droppedExercises),
            // The deferred lift is marked at its new slot so the screen can offer
            // "Fa-l acum" when the machine frees up (founder 2026-11-02).
            deferredExercises: identity
              ? { ...remap(s.deferredExercises), [toIdx]: identity }
              : remap(s.deferredExercises),
            // The kept list rotates in the SAME write as the maps above — a kill
            // between two writes must never persist new indices on the old order.
            sessionExercises: moveKeptSlot(s, fromIdx, toIdx),
          };
        }),

      setSessionExercises: (sessionStart, list, load) =>
        set({ sessionExercises: { sessionStart, list: [...list], ...(load ? { load } : {}) } }),

      // Founder 2026-11-02 ("cumsa sa am optiunea sa ma duc inapoi la exercitiu" —
      // his busy Machine Shoulder Press was deferred to the end, the machine freed
      // up right away, and he did it off the app). The reverse rotation of
      // deferExercise: the slot at `fromIdx` comes FORWARD to `toIdx` (< fromIdx)
      // and every slot in [toIdx, fromIdx) shifts UP by one, all index-keyed maps
      // with them. The cursor stays put, so with toIdx = exIdx the brought-forward
      // exercise is current at once (the one it displaced is next). Its deferred
      // marker is cleared. No-op when the indices are out of order.
      bringExerciseForward: (fromIdx, toIdx) =>
        set((s) => {
          if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx) || toIdx >= fromIdx || toIdx < 0) {
            return {};
          }
          const remap = <V,>(m: Record<number, V>): Record<number, V> => {
            const next: Record<number, V> = {};
            for (const [k, v] of Object.entries(m)) {
              const i = Number(k);
              next[i === fromIdx ? toIdx : i >= toIdx && i < fromIdx ? i + 1 : i] = v;
            }
            return next;
          };
          const { [fromIdx]: _brought, ...deferred } = s.deferredExercises;
          return {
            history: remap(s.history),
            performedExercises: remap(s.performedExercises),
            refusalTriedByEx: remap(s.refusalTriedByEx),
            droppedExercises: remap(s.droppedExercises),
            deferredExercises: remap(deferred),
            sessionExercises: moveKeptSlot(s, fromIdx, toIdx),
          };
        }),

      markPRHit: (data) => set({ prHit: true, prData: data ?? null }),

      setLastRating: (rating) => set({ lastRating: rating }),

      setLiveRec: (rec) => set({ liveRec: rec }),

      // U-03 (HIGH) — WorkoutPreview.handleStart seteaza context inainte de
      // navigate workout. startSession (mount Workout idle) NU il sterge (e
      // setat fix inainte); cleared la session teardown (finish/discard/reset)
      // ca sa NU se scurga la sesiunea urmatoare (intrare directa Antrenor).
      setSessionContext: (ctx) => set({ sessionContext: ctx }),
      setSessionPlanOptions: (opts) => set({ sessionPlanOptions: opts }),

      // Pre-workout reframe (Daniel UX LOCK 2026-06-08) — record the energy
      // self-report (energyLevel + intensityMod) on EnergyCheck. The flow now returns to the hub before Start, so this store
      // slice (NOT location.state) carries the self-report through to
      // WorkoutPreview. Cleared on session teardown so it never leaks to the next.
      setSessionEnergy: (energy) => set({ sessionEnergy: energy }),

      // Pre-session TIME budget — EnergyCheck "How much time today?" choice.
      // composePlannedWorkoutToday reads it to SHRINK the persona-derived cap.
      // Cleared (null) on session teardown so it never leaks to the next session.
      setSessionTimeBudgetMin: (min) => set({ sessionTimeBudgetMin: min, sessionTimeBudgetAt: min === null ? null : Date.now() }),

      // Vacation / no-gym pick (TimeBudget step, founder 2026-10-23 "de sunt in
      // concediu... light session de bodyweight"): today's session uses only what
      // needs nothing — floor, wall, a chair. Same lifecycle as the time budget.
      setSessionBodyweightOnly: (on) => set({ sessionBodyweightOnly: on }),

      // "Cu cine te antrenezi azi?" (TimeBudget step, founder 2026-11-07 "today we
      // train together"): the friends this session goes to when it is saved.
      setSessionTrainWith: (uids) => set({ sessionTrainWith: uids }),
      setLiveSession: (live) => set({ liveSession: live }),
      addFollowedMark: (key, at, keepMs) =>
        set((s) => ({
          followedMarks: {
            ...Object.fromEntries(Object.entries(s.followedMarks).filter(([, t]) => !(Date.now() - t >= keepMs))),
            [key]: at,
          },
        })),

      // U-05 (HIGH) — day-boundary streak. Aceeasi zi calendaristica = no-op
      // (2 sesiuni/zi NU = 2 zile), ziua urmatoare = +1, gap > 1 zi = reset 1.
      // `now` injectabil pentru test determinism. lastStreakDate persistat.
      incrementStreak: (now = Date.now()) =>
        set((s) => {
          const todayIso = todTs(now);
          // Schedule-aware: a rest-day gap on the user's calendar (e.g. freq3
          // Mon/Wed/Fri) is UNBROKEN — only a missed scheduled session resets.
          const activeWeek = resolveStreakActiveWeek();
          const updated = nextStreak(s.streak, s.lastStreakDate, todayIso, activeWeek);
          const dayBack = s.lastStreakDate !== null && diffCalendarDays(s.lastStreakDate, todayIso) === -1;
          return { streak: updated, lastStreakDate: dayBack ? s.lastStreakDate : todayIso };
        }),

      // Training-partner import (founder 2026-10-23: he and his friend train
      // together). Never touches the in-progress fields, so a session the partner
      // sent mid-workout can't wipe the one being logged. The streak moves only
      // forward: a back-dated import never rewinds lastStreakDate.
      importSession: (summary) =>
        set((s) => {
          if (s.sessionsHistory.some((x) => x.ts === summary.ts) || s.deletedSessionTs.includes(summary.ts)) return {};
          const firstSet = Math.min(...(summary.exercises ?? []).flatMap((e) => e.sets.map((x) => x.timestamp)));
          persistSessionLogs(summary, Number.isFinite(firstSet) ? firstSet : summary.ts);
          const nextHistory = [...s.sessionsHistory, summary].sort((a, b) => a.ts - b.ts);
          archiveOverflowSessions(nextHistory);
          const day = todTs(summary.ts);
          const forward = s.lastStreakDate === null || day > s.lastStreakDate;
          return {
            sessionsHistory: nextHistory.slice(-SESSIONS_HISTORY_MAX),
            ...(s.lastSession === null || summary.ts >= s.lastSession.ts ? { lastSession: summary } : {}),
            ...(forward
              ? { streak: nextStreak(s.streak, s.lastStreakDate, day, resolveStreakActiveWeek()), lastStreakDate: day }
              : {}),
          };
        }),

      resetStreak: () => set({ streak: 0, lastStreakDate: null }),

      reset: () =>
        set({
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
          sessionContext: null,
          sessionPlanOptions: null,
          sessionEnergy: null,
          sessionTimeBudgetMin: null,
          sessionBodyweightOnly: false,
          sessionTrainWith: [],
          liveSession: null,
          refusalTriedByEx: {},
          performedExercises: {},
          sessionExercises: null,
          followedMarks: {},
          // Codex fix-review 12-16 ww #5 — the in-session rec belongs to that session only.
          liveRec: null,
          droppedExercises: {},
          deferredExercises: {},
        }),
    }),
    {
      name: 'wv2-workout-store',
      // F1 fix — quota-safe storage adapter (see quotaSafeLocalStorage above):
      // a localStorage quota error on the persist write must NOT throw into
      // finishSession (would abort PostRpe before streak/navigate → lost session).
      storage: createJSONStorage(() => quotaSafeLocalStorage),
      // Persist selective: pausedSnapshot + lastSession + sessionsHistory +
      // streak + lastStreakDate (NU refusalTriedByEx/sessionEnergy runtime-only).
      // Phase 4 task_21 adds history pentru Istoric tab persistent browse.
      // U-05: lastStreakDate persistat ca day-boundary sa supravietuiasca reload.
      //
      // 08.063 fix — IN-PROGRESS LIVE SESSION persisted (sessionStart + exIdx +
      // setIdx + phase + history + prHit + prData). Pre-fix doar pausedSnapshot
      // supravietuia reload; o sesiune ACTIVA (user logand seturi live) pierdea
      // TACIT toate seturile + pozitia la un reload accidental (swipe-refresh
      // mobil, crash tab, OS kill PWA). Acum reload-ul REIA sesiunea: la mount
      // Workout.tsx vede getCurrentMode === 'active' (sessionStart != null) si NU
      // re-porneste — continua exact de unde a ramas cu seturile logate intacte.
      // refusalTriedByEx/sessionEnergy raman runtime-only (hint-uri, pierderea lor
      // la reload nu schimba planul sau greutatile). Alegerile care le schimba
      // (sessionContext / sessionTimeBudgetMin / sessionPlanOptions) se persista.
      partialize: (state) => ({
        pausedSnapshot: state.pausedSnapshot,
        lastSession: state.lastSession,
        sessionsHistory: state.sessionsHistory,
        streak: state.streak,
        lastStreakDate: state.lastStreakDate,
        // Tombstones for deleted sessions — must persist so a deleted workout
        // stays gone across reload + cloud hydrate (storeSync re-applies them).
        deletedSessionTs: state.deletedSessionTs,
        abandonedSession: state.abandonedSession,
        // In-progress live session — resume on reload (no silent set loss).
        sessionStart: state.sessionStart,
        exIdx: state.exIdx,
        setIdx: state.setIdx,
        phase: state.phase,
        history: state.history,
        prHit: state.prHit,
        prData: state.prData,
        // In-session STRUCTURAL decisions — index-keyed maps aligned with the
        // persisted history/exIdx, so they restore consistently on resume. Without
        // them a mid-session reload (1) resurrects a DROPPED exercise as pending
        // (the advance skip-loop no longer skips it) and (2) reverts a SWAPPED slot
        // to the original plan while the substitute's sets live under that slot —
        // mixing engine keys on continued logging. refusalTriedByEx stays
        // runtime-only (an adaptation hint, not a user decision).
        droppedExercises: state.droppedExercises,
        deferredExercises: state.deferredExercises,
        performedExercises: state.performedExercises,
        // The exercise list in the order the screen runs it — the index-keyed maps
        // above are only meaningful against it (a reload must not re-derive it).
        sessionExercises: state.sessionExercises,
        // Live rest countdown — persisted so a reload / re-mount mid-rest
        // rehydrates the timer instead of resolving rest instantly (which would
        // skip/reset the exercise advance). restEndsAt is absolute epoch ms so
        // the remaining time is correct no matter how long the reload took.
        restEndsAt: state.restEndsAt,
        restInitialSec: state.restInitialSec,
        pendingAdvance: state.pendingAdvance,
        liveRec: state.liveRec,
        nextRecs: state.nextRecs,
        swapOrigins: state.swapOrigins,
        // The plan the in-progress (or paused) session was composed with, and the
        // user's picks that shape it (time budget) or its loads (intensity / pain).
        sessionPlanOptions: state.sessionPlanOptions,
        sessionTimeBudgetMin: state.sessionTimeBudgetMin,
        sessionTimeBudgetAt: state.sessionTimeBudgetAt,
        sessionBodyweightOnly: state.sessionBodyweightOnly,
        sessionTrainWith: state.sessionTrainWith,
        liveSession: state.liveSession,
        followedMarks: state.followedMarks,
        sessionContext: state.sessionContext,
      }) as Partial<WorkoutState & WorkoutActions>,
      // APP-LIFECYCLE-01 — discard a STALE in-progress session on rehydrate so a
      // workout abandoned hours ago doesn't resurrect a ghost "live session" pill.
      // The 08.063 persist resumes an in-progress session across reload; that is
      // correct for an accidental refresh, but a session whose last set is
      // older than MAX_LIVE_SESSION_MS (tab closed overnight, PWA OS-killed) must
      // reset to idle. Only the in-progress fields are cleared — sessionsHistory /
      // streak / lastStreakDate / lastSession / pausedSnapshot / deletedSessionTs
      // survive untouched (idle defaults match the create(...) initial state).
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<WorkoutState>) };
        if (merged.sessionStart !== null && isStale(merged, Date.now())) {
          // The sets already logged are real training — keep them for boot to
          // save on their own day instead of dropping them with the ghost.
          if (Object.values(merged.history ?? {}).some((sets) => sets.length > 0)) {
            merged.abandonedSession = { sessionStart: merged.sessionStart, history: merged.history, ...(ranAsDeload(merged, merged.sessionStart) ? { deload: true as const } : {}) };
          }
          merged.sessionStart = null;
          merged.exIdx = 0;
          merged.setIdx = 0;
          merged.phase = 'idle';
          merged.history = {};
          merged.prHit = false;
          merged.prData = null;
          merged.restEndsAt = null;
          merged.restInitialSec = 0;
          merged.pendingAdvance = false;
          // The in-session structural-decision maps belong to the discarded
          // session — clear them to the idle defaults too (they are meaningless
          // once the in-progress fields above reset).
          merged.droppedExercises = {};
          merged.deferredExercises = {};
          merged.performedExercises = {};
        }
        // The session picks belong to a session in flight or paused — with neither
        // they are leftovers (a pause still resumes on the plan it was started on).
        if (merged.sessionStart === null && merged.pausedSnapshot === null) {
          merged.sessionPlanOptions = null;
          merged.sessionTimeBudgetMin = null;
          merged.sessionBodyweightOnly = false;
          merged.sessionTrainWith = [];
          merged.liveSession = null;
          merged.sessionContext = null;
        }
        return merged;
      },
    }
  )
);
