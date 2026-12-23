// ══ STORE SYNC — wv2 Zustand stores ↔ Firebase RTDB (08.050/051) ════════════
// CRITICAL data-loss fix. Pre-fix only the flat Tier-0 SYNC_KEYS (firebase.js)
// reached Firebase; the entire wv2-* Zustand layer (weight history, session
// history, onboarding profile, goals, nutrition) was localStorage-only → a
// logged-in user lost everything on reinstall / cache-clear / new device.
//
// This module wires each user-DATA store both ways, WITHOUT touching the flat
// SYNC_KEYS path (Tier-0 contract unchanged — it still runs via DB.set hook):
//
//   PUSH    — debounced subscription per store → PATCH RTDB at
//             `users/{uid}/wv2/<store>` with `{ data, updatedAt }`.
//   HYDRATE — on login + cold boot, GET the remote node → MERGE into local
//             via the pure no-clobber rules in storeMerge.ts (never lose data,
//             ANDURA never-delete invariant). Local entries absent from remote
//             are NEVER dropped; remote-only entries are always pulled down.
//
// Only user DATA syncs — NOT ephemeral UI / coach-stub state (wv2-coach-store
// schedContext/persona, wv2-app-store isSkipAuth). settingsStore preferences
// sync via last-write-wins (losing theme/notification prefs on a new device is
// a real, if lesser, loss).
//
// Cross-refs:
//   - firebase.js fbGetUserChild / fbPatchUserChild (auth-aware GET/PATCH)
//   - reactBoot.ts runPostAuthSync (calls hydrateStoresFromCloud on login/boot)

import { fbGetUserChild, fbPatchUserChild, flatCopyRead, forgetStaleRead, getUserPath, syncEpoch, syncLine } from '../../firebase.js';
import { mergeHealthDays } from './healthInbox';
import { DB } from '../../db.js';
import { isEnabled } from '../../util/featureFlags.js';
import { adoptUnsent, markUnsent, ownUnsentNodes, settleUnsent, takeUnsent, unsentNodes } from '../../util/unsent.js';
import {
  listOf,
  mergeArrayUnion,
  mergeArrayNewest,
  mergeStreakPair,
  mergeLastWriteWins,
  mergeObjectUnion,
  mergeDailyFields,
} from './storeMerge';
import { useWorkoutStore } from '../stores/workoutStore';
import { agreeWithLogs, badgesOntoLogs, buildLogEntriesFromSummary, logKeyOfExercise, restampPRFlags, streakOfBoth, trainedDay, withoutDeletedSets } from '../stores/workoutStore.logic';
import type { LastSessionSummary, LogEntry } from '../stores/workoutStore';
import { refreshPRRecordsFromLogs } from './prRecordsWriteback';
import { useProgresStore } from '../stores/progresStore';
import { useOnboardingStore } from '../stores/onboardingStore';
import { keptMetabolicEvents, useNutritionStore } from '../stores/nutritionStore';
import { useScheduleStore } from '../stores/scheduleStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useAerobicStore } from '../stores/aerobicStore';
import { useMetabolicStore } from '../stores/metabolicStore';

// Debounce window for the push subscription. Matches firebase.js DB.set 3s
// coalesce so a burst of edits (logging a workout set-by-set) produces one PATCH.
const PUSH_DEBOUNCE_MS = 3000;

interface RemoteEnvelope {
  data?: unknown;
  updatedAt?: number;
}

// ── Cross-channel tombstone reconciliation (F0 dedup #4a, additive) ───────────
// The flat `logs` array (Channel A, firebase.js SYNC_KEYS — what dp.js reads via
// DP.getLogs) has NO tombstone path; deletions live only in the wv2 channel's
// deletedSessionTs (Channel B). So a session deleted on another device leaves
// GHOST `logs` rows on a device that only learns of the deletion via the wv2
// tombstone on hydrate — dp.js then prescribes off a workout the user removed.
//
// Repair, additive + subtractive only: for every tombstoned session still
// present in the just-merged history, prune the `logs` rows that belong to it.
// The robust join is the per-set TIMESTAMP: each logs row carries `ts` =
// set.timestamp (buildLogEntriesFromSummary), identical to the session's
// exercises[*].sets[*].timestamp. (logs[].session is the session START ts, which
// differs from the tombstone = session FINISH ts, so a session-id match would be
// wrong — match on set timestamps instead.) Never resurrects, never throws.
interface MinimalSession {
  ts?: number;
  exercises?: Array<{ sets?: Array<{ timestamp?: number }> }>;
}

function reconcileTombstonedLogs(
  mergedSessions: readonly MinimalSession[],
  deletedSet: ReadonlySet<number | undefined>,
): void {
  try {
    // Collect the set timestamps of every tombstoned session in the merged list.
    const deletedSetTimestamps = new Set<number>();
    for (const sess of mergedSessions) {
      if (!deletedSet.has(sess?.ts)) continue;
      const exercises = Array.isArray(sess?.exercises) ? sess.exercises : [];
      for (const ex of exercises) {
        const sets = Array.isArray(ex?.sets) ? ex.sets : [];
        for (const set of sets) {
          if (typeof set?.timestamp === 'number') deletedSetTimestamps.add(set.timestamp);
        }
      }
    }
    if (deletedSetTimestamps.size === 0) return;
    const logs = DB.get<Array<{ ts?: number }>>('logs');
    if (!Array.isArray(logs) || logs.length === 0) return;
    const pruned = logs.filter((row) => !deletedSetTimestamps.has(row?.ts as number));
    if (pruned.length !== logs.length) DB.set('logs', pruned);
  } catch {
    // Best-effort — a reconciliation failure must never abort hydrate or break
    // the engine's logs read (dp.js tolerates stale/missing logs gracefully).
  }
}

/**
 * A synced store descriptor. `select` extracts the persisted data slice from
 * the store state; `apply` merges a remote envelope into local and returns the
 * partial state to write back (or null when nothing changes). `node` is the
 * child path under `users/{uid}/wv2/`.
 */
interface SyncedStore {
  node: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  store: { getState: () => any; getInitialState: () => any; setState: (partial: any) => void; subscribe: (fn: (s: any) => void) => () => void };
  select: (state: unknown) => unknown;
  /** Does this device hold something the cloud lacks (hydrate then schedules its push)?
   *  `true` / `false` = decided here; nothing returned = hydrate compares the merge with the cloud. */
  apply: (remote: RemoteEnvelope) => void | boolean;
}

// ── Pull without echo (audit 12-20 sync-4) ───────────────────────────────────
// Every pull wrote the merged result back to the stores, the push subscription saw a
// "change" and sent all seven nodes back: two open devices re-sent the whole history to
// each other every 45 s, forever. A pull now writes only what differs, never triggers the
// subscription, and pushes only when the merge holds something the cloud does not.
let _adopting = false;

// Lifts whose sets or badges differ between this device and the cloud, from which session on.
const _doubted = new Map<string, number>();
let _doubtedCloud = '';

function _doubtBadges(mine: readonly LastSessionSummary[], theirs: readonly LastSessionSummary[]): void {
  const cloud = JSON.stringify(theirs);
  if (cloud === _doubtedCloud) return; // judged already: an older client may keep its badges for good
  _doubtedCloud = cloud;
  const lifts = (s: LastSessionSummary): Map<string, string> => {
    const by = new Map<string, string>();
    for (const e of listOf(s.exercises)) {
      const key = logKeyOfExercise(e);
      by.set(key, `${by.get(key) ?? ''}|${listOf(e.sets).map((x) => `${x.timestamp}:${x.kg}x${x.reps}${x.isPR ? x.prType ?? 'pr' : ''}`).join()}`);
    }
    return by;
  };
  const here = new Map(mine.map((s) => [s?.ts, s]));
  for (const r of theirs) {
    const l = here.get(r?.ts);
    if (!l) continue;
    const [a, b] = [lifts(l), lifts(r)];
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      if (a.get(key) !== b.get(key)) _doubted.set(key, Math.min(_doubted.get(key) ?? Infinity, r.ts));
    }
  }
}

/** Write a merge result into a store: nothing when equal, and never as a user edit. */
function adopt(store: { getState: () => unknown; setState: (p: never) => void }, next: object): void {
  const cur = store.getState() as Record<string, unknown>;
  const changed = Object.entries(next).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(cur[k]));
  if (!changed) return;
  _adopting = true;
  try { store.setState(next as never); } finally { _adopting = false; }
}

/** Order-free text of a value as RTDB keeps it (null / {} / [] vanish; record lists have no order). */
// PR badges are left out: each device works them out from the sets, and an older client keeps its
// own. The last session is told by its ts: its sets are those of the history.
const DERIVED = new Set(['isPR', 'prType']);
function _cloudText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) {
    const items = v.map(_cloudText).filter((x) => x !== '');
    if (v.some((x) => typeof x === 'object' || typeof x === 'number')) items.sort();
    return items.length > 0 ? `[${items.join()}]` : '';
  }
  if (typeof v === 'object') {
    const items = Object.entries(v).map(([k, x]) => [k, DERIVED.has(k) ? '' : _cloudText(k === 'lastSession' ? (x as { ts?: number } | null)?.ts : x)]).filter(([, x]) => x !== '').map(([k, x]) => `${k}:${x}`);
    return items.length > 0 ? `{${items.sort().join()}}` : '';
  }
  return JSON.stringify(v);
}

// The (mine, cloud) pair each node last pushed for. Seeing the same pair again means the
// other device keeps a different value for the same record (data from before the stamps):
// pushing every time would only start the loop again. Not never, though: an older client (or a
// late retry) can put the same cloud state back over a session it had not seen, and that
// session then stayed on this device only. So the same pair is answered again after a while.
const ANSWER_AGAIN_MS = 5 * 60_000;
const _answered = new Map<string, { pair: string; at: number }>();
// The last pair compared, as plain JSON: an idle pull (every 45 s) skips the costly text above.
const _compared = new Map<string, string>();

function _cloudBehind(s: SyncedStore, cloud: unknown): boolean {
  const local = s.select(s.store.getState());
  const raw = `${JSON.stringify(local)}|${JSON.stringify(cloud)}`;
  const last = _answered.get(s.node);
  const due = last !== undefined && Math.abs(Date.now() - last.at) >= ANSWER_AGAIN_MS;
  if (_compared.get(s.node) === raw && !due) return false;
  _compared.set(s.node, raw);
  const mine = _cloudText(local);
  const theirs = _cloudText(cloud);
  if (mine === theirs) { _answered.delete(s.node); return false; }
  const pair = `${mine}|${theirs}`;
  if (last?.pair === pair && !due) return false;
  _answered.set(s.node, { pair, at: Date.now() });
  return true;
}

// ── Per-store registry (data only — no ephemeral UI/coach state) ─────────────

const SYNCED: SyncedStore[] = [
  // ── workoutStore: sessionsHistory (array, id=ts), streak (max), lastStreakDate
  //    (max ISO), lastSession (LWW by ts). pausedSnapshot NOT synced (in-flight
  //    device-local resume state — see workoutStore live-set fix 08.063).
  {
    node: 'workout',
    store: useWorkoutStore as unknown as SyncedStore['store'],
    select: (s) => {
      const st = s as ReturnType<typeof useWorkoutStore.getState>;
      return {
        sessionsHistory: st.sessionsHistory,
        streak: st.streak,
        lastStreakDate: st.lastStreakDate,
        lastSession: st.lastSession,
        deletedSessionTs: st.deletedSessionTs,
      };
    },
    apply: (remote) => {
      const d = (remote?.data ?? {}) as Partial<ReturnType<typeof useWorkoutStore.getState>>;
      if (d == null || typeof d !== 'object') return;
      const local = useWorkoutStore.getState();
      // Tombstones union both sides (a deletion on EITHER device must win — never
      // resurrect a session the user removed elsewhere). Applied to the merged
      // history below so a deleted session stays gone post-hydrate.
      const localDeleted = listOf(local.deletedSessionTs);
      const remoteDeleted = listOf(d.deletedSessionTs);
      // Coerce ts non-finit (record cloud malformat / schema veche / cross-device)
      // la 0 INAINTE de merge: pastreaza inregistrarea (zero pierdere date) dar
      // evita NaN sa otraveasca sortarea reverse-chrono din Istoric (b.ts - a.ts)
      // + UI formatDate degradeaza la em-dash in loc de cheia i18n literala.
      // Union BEFORE the tombstone filter — the reconciliation needs the deleted
      // sessions' set timestamps (they are filtered out of mergedSessions below).
      _doubtBadges(local.sessionsHistory, listOf(d.sessionsHistory));
      // A session corrected on another device (editedAt) replaces the older copy here.
      const newest = mergeArrayNewest(local.sessionsHistory, d.sessionsHistory, 'ts', (s) => s?.editedAt);
      // Stamped right after the copy that still held a deleted set, so that device takes it too.
      const unionSessions = withoutDeletedSets(newest).map((s, i) => (s === newest[i] ? s : { ...s, editedAt: (Number(s.editedAt) || 0) + 1 }));
      // Its last sets deleted one on each device: the session itself is deleted.
      const emptied = unionSessions.filter((s, i) => s !== newest[i] && !s.exercises?.length).map((s) => s.ts);
      const deletedSessionTs = Array.from(new Set([...localDeleted, ...remoteDeleted, ...emptied]));
      const deletedSet = new Set(deletedSessionTs);
      const mergedSessions = unionSessions.filter((s) => !deletedSet.has(s?.ts));
      // Oldest first, as finishSession appends and every reader expects (the engines read the
      // tail as the latest, the 500 cap archives the head): the union put cloud-only sessions
      // at the end whatever their date. Stable, so equal ts keep their order.
      const sessionsHistory = mergedSessions
        .map((s) => (Number.isFinite(s?.ts) ? s : { ...s, ts: 0 }))
        .sort((a, b) => a.ts - b.ts);
      // Streak + its day-key are a COUPLED pair (count means "N days, last earned
      // on date") — merging them INDEPENDENTLY (max count + max date) could graft
      // an old high count onto a newer date → an inflated streak the user never
      // earned. mergeStreakPair takes the freshest day's count wholesale (same-day
      // race keeps the higher count).
      const kept = mergeStreakPair(
        { streak: local.streak, date: local.lastStreakDate },
        { streak: d.streak, date: d.lastStreakDate },
      );
      const older = [{ streak: local.streak, date: local.lastStreakDate }, { streak: Number(d.streak) || 0, date: d.lastStreakDate ?? null }]
        .find((p) => p.date !== null && p.date !== kept.date) ?? null;
      const unaware = (seen: readonly LastSessionSummary[] | undefined, date: string | null | undefined): boolean => {
        if (!date) return false;
        const known = new Set(listOf(seen).map((s) => s?.ts));
        return sessionsHistory.some((s) => s.ts > 0 && !known.has(s.ts) && trainedDay(s) < date);
      };
      const missed = unaware(local.sessionsHistory, local.lastStreakDate) || unaware(d.sessionsHistory, d.lastStreakDate);
      const streak = older || missed ? streakOfBoth(kept, older, sessionsHistory, missed) : kept.streak;
      const lastStreakDate = kept.date;
      // lastSession LWW by its own ts (the finish timestamp) — but never restore a
      // tombstoned session as the post-summary surface.
      const mergedLastSession = mergeLastWriteWins(
        local.lastSession,
        d.lastSession,
        local.lastSession?.ts,
        d.lastSession?.ts,
      );
      const lastPick =
        mergedLastSession && deletedSet.has(mergedLastSession.ts) ? null : mergedLastSession;
      // The same session corrected elsewhere: the summary shows the copy of the history.
      const lastSession = lastPick ? (sessionsHistory.find((s) => s.ts === lastPick.ts) ?? lastPick) : null;
      // Cross-channel repair: drop ghost flat-`logs` rows (Channel A, dp.js read
      // path) for any session tombstoned via the wv2 channel (Channel B). Uses
      // unionSessions (pre-tombstone-filter) so the deleted session's set
      // timestamps are still visible to join against logs[].ts. Additive guard.
      reconcileTombstonedLogs(unionSessions, deletedSet);
      adopt(useWorkoutStore, { sessionsHistory, streak, lastStreakDate, lastSession, deletedSessionTs });
    },
  },
  // ── progresStore: weightLog (array, id=date/ts), bodyData (array, id=ts),
  //    targetObiectiv (goals — LWW by the store's updatedAt envelope).
  {
    node: 'progres',
    store: useProgresStore as unknown as SyncedStore['store'],
    select: (s) => {
      const st = s as ReturnType<typeof useProgresStore.getState>;
      return {
        weightLog: st.weightLog,
        bodyData: st.bodyData,
        targetObiectiv: st.targetObiectiv,
        // cyc23-rest-01 — push the goal's real write timestamp so the cross-device
        // LWW below can compare it against the remote device's stamp.
        targetObiectivUpdatedAt: st.targetObiectivUpdatedAt,
      };
    },
    apply: (remote) => {
      const d = (remote?.data ?? {}) as Partial<ReturnType<typeof useProgresStore.getState>>;
      if (d == null || typeof d !== 'object') return;
      const local = useProgresStore.getState();
      // weightLog dedupes by date (one canonical entry per calendar day — the
      // store's own addWeightEntry upserts by date). bodyData appends multiple
      // distinct measurements so keys on ts.
      // An imported row's ts is its day; editedAt says when it was written (Codex fix-review 12-16 sync #3).
      const weightLog = mergeArrayNewest(local.weightLog, d.weightLog, 'date', (e) => e?.editedAt ?? e?.ts);
      const bodyData = mergeArrayUnion(local.bodyData, d.bodyData, 'ts');
      // Goals = last-write-wins by a REAL per-write timestamp (cyc23-rest-01).
      // The pre-fix synthetic `Date.now() - 1` for the local side meant local
      // ALWAYS won the LWW, so a goal set on device B never converged to device
      // A. Now each device stamps targetObiectivUpdatedAt when the goal is set
      // (progresStore.setTargetObiectiv) and we compare those stamps directly —
      // whichever device actually set the goal most recently wins. Legacy data
      // with no stamp is treated as oldest (0) so a real remote stamp wins.
      const localTargetAt = typeof local.targetObiectivUpdatedAt === 'number' ? local.targetObiectivUpdatedAt : 0;
      // Legacy migration: a goal written by a PRE-FIX device has no per-write
      // stamp — fall back to the envelope updatedAt (best proxy for when that
      // remote node was last written) so a real remote goal still wins a new
      // device that never set one (local stamp 0). A local goal with no stamp
      // stays 0 (oldest) so a real remote stamp can win it.
      const remoteTargetAt =
        typeof d.targetObiectivUpdatedAt === 'number'
          ? d.targetObiectivUpdatedAt
          : (typeof remote?.updatedAt === 'number' ? remote.updatedAt : 0);
      const targetObiectiv = mergeLastWriteWins(
        local.targetObiectiv,
        // RTDB drops null: a cleared goal arrives as absent, its stamp says it was cleared.
        d.targetObiectiv || typeof d.targetObiectivUpdatedAt === 'number'
          ? { weightKg: null, month: null, ...d.targetObiectiv }
          : undefined,
        localTargetAt,
        remoteTargetAt,
      );
      const targetObiectivUpdatedAt = Math.max(localTargetAt, remoteTargetAt);
      adopt(useProgresStore, { weightLog, bodyData, targetObiectiv, targetObiectivUpdatedAt });
    },
  },
  // ── onboardingStore: profile data + completed flag (LWW by envelope updatedAt).
  //    A new device with an empty profile must accept the remote profile; a
  //    device that already completed onboarding must NOT be reset by an older
  //    remote. completed is sticky-true (once true never flips false on restore).
  {
    node: 'onboarding',
    store: useOnboardingStore as unknown as SyncedStore['store'],
    select: (s) => {
      const st = s as ReturnType<typeof useOnboardingStore.getState>;
      return { data: st.data, completed: st.completed, completedAt: st.completedAt, fieldTs: st.fieldTs ?? {} };
    },
    apply: (remote) => {
      const d = (remote?.data ?? {}) as Partial<ReturnType<typeof useOnboardingStore.getState>>;
      if (d == null || typeof d !== 'object') return;
      const local = useOnboardingStore.getState();
      // Local "has profile" when it has already completed onboarding. If local is
      // NOT completed but remote IS, take the remote profile wholesale (new-device
      // recovery). Otherwise LWW by completedAt (newer profile edit wins).
      const localAt = local.completed ? (local.completedAt ?? Date.now()) : 0;
      const remoteAt = d.completed ? (d.completedAt ?? remote?.updatedAt ?? 0) : 0;
      let data = mergeLastWriteWins(local.data, d.data, localAt, remoteAt);
      // Onboarding done again on a phone that could not read the account (audit 12-22): what it
      // does not ask (focus, refusals, equipment) was never answered here, the account's stays.
      if (data === local.data && d.completed && d.data && !Object.keys(local.fieldTs ?? {}).length && !_read.has(`${getUserPath()}/onboarding`)) {
        const asked = Object.entries(local.data).filter(([, v]) => v !== null && v !== undefined);
        data = { ...d.data, ...Object.fromEntries(asked) };
        if (local.data.focusPreset === 'balanced' && d.data.focusPreset) {
          data.focusPreset = d.data.focusPreset;
          data.focusPresetPickedAt = d.data.focusPresetPickedAt ?? null;
        }
      }
      // Field by field where both sides stamped their edits (sync_onboarding_fields_v1, audit
      // 12-21): the newer profile whole dropped the other device's newer field (goal on the
      // phone, weight on the PC). Unstamped fields keep the newer profile's value.
      const localTs = (local.fieldTs ?? {}) as Record<string, number>;
      const remoteTs = (d.fieldTs && typeof d.fieldTs === 'object' ? d.fieldTs : {}) as Record<string, number>;
      const fieldTs: Record<string, number> = { ...localTs };
      for (const [k, v] of Object.entries(remoteTs)) if (typeof v === 'number' && v > (fieldTs[k] ?? 0)) fieldTs[k] = v;
      if (isEnabled('sync_onboarding_fields_v1') && local.completed && d.completed && local.data && d.data) {
        const out = { ...data } as Record<string, unknown>;
        const ld = local.data as unknown as Record<string, unknown>;
        const rd = d.data as unknown as Record<string, unknown>;
        for (const k of Object.keys(fieldTs)) {
          const l = localTs[k] ?? 0;
          const r = typeof remoteTs[k] === 'number' ? remoteTs[k] : 0;
          const src = l > r ? ld : r > l ? rd : null;
          if (!src) continue;
          if (!(k in src)) {
            // RTDB drops [] and null: a field the other device stamped later but sent without
            // was cleared there, not left out (sync_onboarding_cleared_fields_v1, 2026-12-21 —
            // a cleared refusal list came back from this device's older copy).
            if (src !== rd || ld[k] === undefined || !isEnabled('sync_onboarding_cleared_fields_v1')) continue;
            out[k] = Array.isArray(ld[k]) ? [] : null;
            continue;
          }
          out[k] = src[k];
          if (k === 'focusPreset') out.focusPresetPickedAt = src.focusPresetPickedAt ?? null; // the pair never drifts
        }
        data = out as unknown as typeof data;
      }
      // completed is monotonic — true wins (never un-complete a user on restore).
      const completed = local.completed || d.completed === true;
      const completedAt = completed
        ? (remoteAt > localAt ? (d.completedAt ?? local.completedAt) : (local.completedAt ?? d.completedAt ?? null))
        : null;
      adopt(useOnboardingStore, { data, completed, completedAt: completedAt ?? null, fieldTs });
    },
  },
  // ── nutritionStore: dailyLog (array, id=dateISO) + private metabolicEvents (id, soft-delete LWW).
  {
    node: 'nutrition',
    store: useNutritionStore as unknown as SyncedStore['store'],
    select: (s) => {
      const st = s as ReturnType<typeof useNutritionStore.getState>;
      return { dailyLog: st.dailyLog, metabolicEvents: st.metabolicEvents ?? [] };
    },
    apply: (remote) => {
      const d = (remote?.data ?? {}) as Partial<ReturnType<typeof useNutritionStore.getState>>;
      if (d == null || typeof d !== 'object') return;
      const local = useNutritionStore.getState();
      const dailyLog = mergeDailyFields(local.dailyLog, d.dailyLog);
      const metabolicEvents = keptMetabolicEvents(mergeArrayNewest(
        local.metabolicEvents,
        d.metabolicEvents,
        'id',
        (e) => e?.deletedAt ?? e?.ts,
      ));
      adopt(useNutritionStore, { dailyLog, metabolicEvents });
    },
  },
  // ── metabolicStore: the forecast ledger. Append-only on both sides; the FIRST write of an
  //    id wins, on every device: a forecast made later may already know the outcome.
  {
    node: 'metabolic',
    store: useMetabolicStore as unknown as SyncedStore['store'],
    select: (s) => {
      const st = s as ReturnType<typeof useMetabolicStore.getState>;
      return { forecasts: st.forecasts, scores: st.scores };
    },
    apply: (remote) => {
      const d = (remote?.data ?? {}) as Partial<ReturnType<typeof useMetabolicStore.getState>>;
      if (d == null || typeof d !== 'object') return;
      const local = useMetabolicStore.getState();
      const earliest = (e: { createdAt: number }): number => -e.createdAt;
      adopt(useMetabolicStore, {
        forecasts: mergeArrayNewest(local.forecasts, d.forecasts, 'id', earliest),
        scores: mergeArrayNewest(local.scores, d.scores, 'id', earliest),
      });
    },
  },
  // ── aerobicStore: sessions (array, id=ts — never drop a logged class),
  //    lastDuration (scalar, LWW by envelope updatedAt), subjectiveByDate (keyed
  //    object-map per local-ISO date, object-union LWW by envelope updatedAt).
  //    Aerobic-only users (the explicit persona) lost ALL data on reinstall
  //    before this — same wv2 data-loss the sync layer was built to prevent.
  {
    node: 'aerobic',
    store: useAerobicStore as unknown as SyncedStore['store'],
    select: (s) => {
      const st = s as ReturnType<typeof useAerobicStore.getState>;
      return {
        sessions: st.sessions,
        lastDuration: st.lastDuration,
        subjectiveByDate: st.subjectiveByDate,
        lastDurationAt: st.lastDurationAt ?? 0,
        subjectiveAt: st.subjectiveAt ?? {},
        deletedTs: st.deletedTs,
      };
    },
    apply: (remote) => {
      const d = (remote?.data ?? {}) as Partial<ReturnType<typeof useAerobicStore.getState>>;
      if (d == null || typeof d !== 'object') return;
      const local = useAerobicStore.getState();
      // Tombstones union both sides (a deletion on EITHER device must win — never
      // resurrect a class the user removed on another device). Filter the merged
      // sessions through it so a deleted class stays gone post-hydrate.
      const localDeleted = listOf(local.deletedTs);
      const remoteDeleted = listOf(d.deletedTs);
      const deletedTs = Array.from(new Set([...localDeleted, ...remoteDeleted]));
      const deletedSet = new Set(deletedTs);
      // sessions union by ts — every logged class kept (no double-count drop), the
      // last edit of a class wins — then tombstoned ts removed.
      const sessions = mergeArrayNewest(local.sessions, d.sessions, 'ts', (c) => c.editedAt ?? c.ts).filter(
        (sess) => !deletedSet.has(sess?.ts),
      );
      // lastDuration + each day's readiness: the later write wins, by its own stamp. Local
      // used to count as "now", so two devices that disagreed never agreed again
      // (audit 12-20 sync-3). Unstamped on both sides → local stays.
      // A client older than the stamps sends none: its value beats a default nobody chose here.
      const untouched = !local.lastDurationAt && local.lastDuration === useAerobicStore.getInitialState().lastDuration;
      const lastDuration = untouched && d.lastDurationAt === undefined && typeof d.lastDuration === 'number'
        ? d.lastDuration
        : mergeLastWriteWins(local.lastDuration, d.lastDuration, local.lastDurationAt, d.lastDurationAt);
      const lastDurationAt = Math.max(local.lastDurationAt ?? 0, d.lastDurationAt ?? 0);
      const subjectiveByDate = mergeObjectUnion(local.subjectiveByDate, d.subjectiveByDate, 1, 0);
      const subjectiveAt = { ...local.subjectiveAt };
      for (const [day, at] of Object.entries(d.subjectiveAt ?? {})) {
        const value = d.subjectiveByDate?.[day];
        if (value === undefined || typeof at !== 'number' || at <= (subjectiveAt[day] ?? 0)) continue;
        subjectiveByDate[day] = value;
        subjectiveAt[day] = at;
      }
      adopt(useAerobicStore, { sessions, lastDuration, lastDurationAt, subjectiveByDate, subjectiveAt, deletedTs });
    },
  },
  // ── scheduleStore: current-week training/rest days (LWW by envelope updatedAt;
  //    the days array is a fixed 7-tuple, not a history — newest edit wins).
  {
    node: 'schedule',
    store: useScheduleStore as unknown as SyncedStore['store'],
    select: (s) => {
      const st = s as ReturnType<typeof useScheduleStore.getState>;
      // The edit's own time travels with the days; 0 = never edited on that device.
      return { weekStartISO: st.weekStartISO, days: st.days, editedAt: st.editedAt ?? 0 };
    },
    apply: (remote) => {
      const d = (remote?.data ?? {}) as Partial<ReturnType<typeof useScheduleStore.getState>>;
      if (d == null || typeof d !== 'object' || !Array.isArray(d.days)) return false;
      const local = useScheduleStore.getState();
      // When the cloud's days were EDITED; a payload from an older client has only its push time.
      const remoteEditedAt =
        typeof d.editedAt === 'number' ? d.editedAt : (typeof remote?.updatedAt === 'number' ? remote.updatedAt : 0);
      // Only adopt remote week-config when it is for the SAME week start (a stale
      // remote week must not overwrite the current local week's plan).
      if (d.weekStartISO && d.weekStartISO === local.weekStartISO) {
        // A toggle not yet pushed (debounce running, offline, or the app killed before
        // the push) is newer than the cloud's edit: keep it and send it. Against the
        // push time, any device's re-push after its pull reverted it (Codex fix-review
        // 12-16 sync #2).
        if ((local.editedAt ?? 0) > remoteEditedAt) return true;
        adopt(useScheduleStore, { days: d.days, editedAt: remoteEditedAt });
      } else if (d.weekStartISO && d.weekStartISO > local.weekStartISO) {
        // Remote is a later week → adopt it wholesale (newer planning horizon).
        adopt(useScheduleStore, { weekStartISO: d.weekStartISO, days: d.days, editedAt: remoteEditedAt });
      }
      return false;
    },
  },
  // ── settingsStore: user preferences (LWW by envelope updatedAt — losing
  //    theme/notification prefs on a new device is a real, lesser loss).
  {
    node: 'settings',
    store: useSettingsStore as unknown as SyncedStore['store'],
    select: (s) => {
      // Persist the full preferences slice (mirror the store partialize).
      const st = s as ReturnType<typeof useSettingsStore.getState>;
      const {
        // strip actions — only data fields
        setTheme: _a, setAccent: _b, toggleNotifications: _c, setNotificationFrequency: _d,
        toggleNotificationDay: _e, setNotificationTime: _f, setUnitSystem: _g, setWeekStart: _h,
        setTelemetryOptIn: _i, setDataExportConsent: _j, setBottomNavStyle: _k, acceptDisclaimer: _l,
        setAvatar: _n, setTutorialSeen: _o, setActivityLog: _p, reset: _m, ...data
      } = st;
      return data;
    },
    apply: (remote) => {
      const d = (remote?.data ?? null) as Record<string, unknown> | null;
      if (d == null || typeof d !== 'object') return;
      // Per preference: the later user change wins. Equal stamps (neither side changed it
      // since the stamps exist, or an older client wrote it) fall back to the envelope:
      // remote wins only when pushed after this device's last push.
      const local = useSettingsStore.getState() as unknown as Record<string, unknown>;
      const localTs = (local.fieldTs ?? {}) as Record<string, number>;
      const remoteTs = (d.fieldTs && typeof d.fieldTs === 'object' ? d.fieldTs : {}) as Record<string, number>;
      const envelopeNewer = typeof remote?.updatedAt === 'number' && remote.updatedAt > _localPrefsUpdatedAt;
      const next: Record<string, unknown> = { fieldTs: { ...localTs, ...remoteTs } };
      for (const k of new Set([...Object.keys(d), ...Object.keys(remoteTs)])) {
        if (k === 'fieldTs') continue;
        const l = localTs[k] ?? 0;
        const r = typeof remoteTs[k] === 'number' ? remoteTs[k]! : 0;
        if (r > l) next[k] = d[k] ?? null; // RTDB drops null: a cleared avatar arrives as absent
        else if (l > r) (next.fieldTs as Record<string, number>)[k] = l;
        else if (envelopeNewer && k in d) next[k] = d[k];
      }
      adopt(useSettingsStore, next);
    },
  },
];

// Canonical list of the wv2 child nodes under `users/{uid}/wv2/` — the single
// source of truth for which store-sync subtrees exist. Derived from the SYNCED
// registry so a new synced store automatically flows into every consumer (e.g.
// the RESET cloud-clear path in dataReset.js, which DELETEs each wv2 node so a
// logged-in reset truly clears cloud state and `hydrateStoresFromCloud` cannot
// resurrect it on the next boot). Kept as `wv2/<node>` relative paths to match
// the PATCH/GET callers above + clearFirebaseKeys' `users/{uid}/<key>` contract.
export const SYNCED_WV2_NODES: readonly string[] = ['wv2/healthConnect', ...SYNCED.map((s) => `wv2/${s.node}`)];

// settingsStore has no per-field updatedAt; track the last local write time so
// hydrate can LWW. 0 on cold boot (default prefs) → remote envelope wins.
let _localPrefsUpdatedAt = 0;

// Nodes (full path) whose cloud copy was read since this account opened here. A push replaces
// the whole node, so an unread one waits: on a new phone whose first read failed, one weigh-in
// replaced the whole weight history (sync-review 12-20). Signing out without a reload (the
// APK) starts over: the wiped stores are nobody's data, and the prefs clock restarts so the
// restore adopts the account's settings.
const _read = new Set<string>();
// Read once, but out of date: a later read failed or the device went offline, so another
// device may have written since. Such a node is read again right before it is replaced.
const _stale = new Set<string>();
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('andura:signedout', () => {
    _read.clear();
    _stale.clear();
    _localPrefsUpdatedAt = 0;
  });
  window.addEventListener('offline', () => { for (const k of _read) _stale.add(k); });
}

/** True when the cloud copy of all these nodes was read for this account and is not out of date. */
export function cloudCopyRead(nodes: readonly string[]): boolean {
  const path = getUserPath();
  return !!path && nodes.every((n) => _read.has(`${path}/${n}`) && !_stale.has(`${path}/${n}`));
}

// ── Hydrate (login + cold boot) ──────────────────────────────────────────────

/** `line` = the connection the read was asked on; an answer from before a drop stays stale. */
function _markRead(key: string, line: number): void {
  _read.add(key);
  if (line === syncLine()) _stale.delete(key);
  else _stale.add(key);
}

// What the last agreement below was made on: an idle pull has nothing to do.
let _agreedLogs: string | null | undefined;
let _agreedHistory: unknown;

/** The two channels carry the same workouts: once both were read, Istoric and the log rows are
 *  made to agree (agreeWithLogs), and the PR badges of the lifts that moved are worked out again. */
function _agreeWorkout(): void {
  try {
    if (!flatCopyRead()) return;
    const st = useWorkoutStore.getState();
    const raw = localStorage.getItem('logs');
    if (raw === _agreedLogs && st.sessionsHistory === _agreedHistory && _doubted.size === 0) return;
    const met = agreeWithLogs(st.sessionsHistory, listOf(DB.get<LogEntry[]>('logs')));
    if (met?.logs) DB.set('logs', met.logs);
    for (const key of met?.lifts ?? []) _doubted.set(key, Math.min(_doubted.get(key) ?? Infinity, met!.fromTs));
    let sessionsHistory = met?.sessions ?? st.sessionsHistory;
    if (_doubted.size > 0) sessionsHistory = restampPRFlags(sessionsHistory, [..._doubted.keys()], Math.min(..._doubted.values())) ?? sessionsHistory;
    _doubted.clear();
    if (sessionsHistory !== st.sessionsHistory) {
      const last = sessionsHistory.find((x: LastSessionSummary) => x.ts === st.lastSession?.ts);
      adopt(useWorkoutStore, { sessionsHistory, ...(last ? { lastSession: last } : {}) });
    }
    const badged = badgesOntoLogs(sessionsHistory, listOf(DB.get<LogEntry[]>('logs')));
    if (badged) DB.set('logs', badged);
    const s = met && SYNCED.find((x) => x.node === 'workout');
    if (s) _schedulePush(s);
    // The rows moved: a record whose set was corrected elsewhere is worked out again here too.
    // Left as it was, one device sent it and the other dropped it, every 45 s.
    if (localStorage.getItem('logs') !== _agreedLogs) refreshPRRecordsFromLogs({ older: () => sessionsHistory.flatMap((x) => buildLogEntriesFromSummary(x, x.ts)) });
    _agreedLogs = localStorage.getItem('logs');
    _agreedHistory = useWorkoutStore.getState().sessionsHistory;
  } catch {
    // Best-effort: both sides stay as they were merged.
  }
}

/**
 * Pull every synced store's remote node and MERGE into local (no clobber). Runs
 * each store independently — one failed GET never aborts the others. Safe to
 * call repeatedly (merge is idempotent: union/max/LWW converge). No-op when
 * unauthenticated (fbGetUserChild returns null for a null user path).
 */
export async function hydrateStoresFromCloud(): Promise<void> {
  const path = getUserPath();
  const epoch = syncEpoch();
  const line = syncLine();
  const ready = new Set<string>();
  const inbox = path ? fbGetUserChild('wv2/healthConnect', false).catch(() => null) : null;
  await Promise.allSettled(
    SYNCED.map(async (s) => {
      try {
        const remote = await fbGetUserChild(`wv2/${s.node}`, false);
        // Signed out (or into another account) while the GET was in flight: the
        // answer belongs to the old account and must not land in this one.
        if (getUserPath() !== path || epoch !== syncEpoch()) return;
        const firstRead = !_read.has(`${path}/${s.node}`);
        const key = `${path}/${s.node}`;
        if (remote === false) _stale.add(key);
        else if (remote === null || typeof remote !== 'object') _markRead(key, line);
        // No such node in the cloud yet (read OK, node absent) while this device holds data:
        // its first push was lost (offline + app killed). Send it now (Codex fix-review 12-16
        // sync combo a). Only on the first read: a node that disappears later was deleted with
        // the account on another device. A FAILED read (false) never pushes.
        if (remote === null && firstRead && _cloudText(s.select(s.store.getState())) !== _cloudText(s.select(s.store.getInitialState()))) {
          _schedulePush(s);
          return;
        }
        if (remote === null) ready.add(s.node);
        if (remote == null || typeof remote !== 'object') return;
        const owes = s.apply(remote as RemoteEnvelope);
        _markRead(key, line); // after the merge: one that threw must not open the node to a replace
        if (owes === true || (owes === undefined && _cloudBehind(s, (remote as RemoteEnvelope).data))) _schedulePush(s);
        ready.add(s.node);
      } catch {
        // Per-store graceful — a transient GET failure leaves local untouched.
      }
    }),
  );
  if (path && getUserPath() === path && epoch === syncEpoch() && ready.has('workout')) _agreeWorkout();
  const incoming = await inbox;
  if (!path || getUserPath() !== path || epoch !== syncEpoch() || !incoming || typeof incoming !== 'object' || !('days' in incoming)) return;
  const weights = useProgresStore.getState().weightLog;
  const meals = useNutritionStore.getState().dailyLog;
  const merged = mergeHealthDays(incoming.days, weights, meals);
  for (const s of SYNCED) {
    if (!ready.has(s.node) || getUserPath() !== path) continue;
    if (s.node === 'progres' && merged.weightLog !== weights) {
      useProgresStore.setState({ weightLog: merged.weightLog });
      _schedulePush(s);
    }
    if (s.node === 'nutrition' && merged.dailyLog !== meals) {
      useNutritionStore.setState({ dailyLog: merged.dailyLog });
      _schedulePush(s);
    }
  }
}

// ── Push (debounced subscription per store) ──────────────────────────────────

let _unsubscribers: Array<() => void> = [];
const _timers = new Map<string, ReturnType<typeof setTimeout>>();
// sync_push_retry_v1 — nodes whose last debounced PATCH did not land (failed or not
// yet answered); liveSync re-pushes them on resume / reconnect / the foreground tick.
const _pendingNodes = new Set<string>();
// Bumped per change: an answer settles only the change it carried, not a later one that failed.
const _version = new Map<string, number>();
adoptUnsent(getUserPath()); // the stores above were just loaded with that data
const _versionOf = (s: SyncedStore): number => _version.get(s.node) ?? 0;

function _settle(s: SyncedStore, path: string, version: number, receipts: string[]): void {
  settleUnsent(path, receipts);
  if (_versionOf(s) === version) _pendingNodes.delete(s.node);
}

// One push per node at a time: an older copy must never land over a newer one. Pushes asked
// for meanwhile share the one that follows, which reads the store when its turn comes.
const _busy = new Map<string, Promise<boolean>>();
const _next = new Map<string, Promise<boolean>>();

function _inTurn(node: string, send: () => Promise<boolean>): Promise<boolean> {
  const waiting = _next.get(node);
  if (waiting) return waiting;
  const busy = _busy.get(node);
  if (busy) {
    const next = busy.then(() => { _next.delete(node); return _inTurn(node, send); });
    _next.set(node, next);
    return next;
  }
  const run = send().catch(() => false).finally(() => { _busy.delete(node); });
  _busy.set(node, run);
  return run;
}

interface WorkoutPushData {
  sessionsHistory?: Array<{ ts?: number }>;
  lastSession?: { ts?: number } | null | undefined;
  deletedSessionTs?: number[];
}

// The PATCH replaces the whole workout `data`: a device that has not pulled yet dropped
// the cloud's deletion list and sent the deleted session back (Codex fix-review 12-16
// sync #8). Union the cloud's deletions first; null = they could not be read, so wait.
async function _withCloudDeletions(data: WorkoutPushData): Promise<WorkoutPushData | null> {
  const cloud = await fbGetUserChild('wv2/workout/data/deletedSessionTs', false);
  if (cloud === false) return null;
  const cloudGone = listOf(cloud as number[] | null);
  if (cloudGone.length === 0) return data;
  const deletedSessionTs = Array.from(new Set([...(data.deletedSessionTs ?? []), ...cloudGone]));
  const gone = new Set<number | undefined>(deletedSessionTs);
  return {
    ...data,
    deletedSessionTs,
    sessionsHistory: (data.sessionsHistory ?? []).filter((x) => !gone.has(x?.ts)),
    lastSession: data.lastSession && gone.has(data.lastSession.ts) ? null : data.lastSession,
  };
}

/** `leaving`: the app is about to be frozen, so do not queue behind a slow push. That older copy
 *  may still land after this one: nothing is settled, and the next flush confirms. */
function _push(s: SyncedStore, leaving = false): Promise<boolean> {
  // No account: nothing is owed to anyone (the logout wipe's resets land here) — never
  // keep it to send to whoever signs in next, and never stamp the prefs clock.
  const path = getUserPath();
  if (!path) { _pendingNodes.delete(s.node); return Promise.resolve(false); }
  _pendingNodes.add(s.node);
  const turn = `${path}/${s.node}`;
  if (leaving && _busy.has(turn)) return _send(s, path, true);
  return _inTurn(turn, () => _send(s, path));
}

async function _send(s: SyncedStore, path: string, overlapping = false): Promise<boolean> {
  if (getUserPath() !== path) return false;
  const epoch = syncEpoch();
  const key = `${path}/${s.node}`;
  if (!_read.has(key)) return false; // sent after the next pull reads it
  if (_stale.has(key)) {
    const line = syncLine();
    const remote = await fbGetUserChild(`wv2/${s.node}`, false);
    if (remote === false || getUserPath() !== path || epoch !== syncEpoch()) return false;
    if (remote !== null && typeof remote === 'object') s.apply(remote as RemoteEnvelope);
    _markRead(key, line);
    if (line !== syncLine()) return false;
  }
  const version = _versionOf(s);
  const receipts = takeUnsent(path, s.node);
  let data = s.select(s.store.getState());
  if (s.node === 'workout') data = await _withCloudDeletions(data as WorkoutPushData);
  // Another account signed in during that read: this data is not theirs.
  if (data === null || getUserPath() !== path || epoch !== syncEpoch()) return false;
  const updatedAt = Date.now();
  if (s.node === 'settings') _localPrefsUpdatedAt = updatedAt;
  // PATCH child node only — never clobbers SYNC_KEYS / sibling nodes.
  const ok = await fbPatchUserChild(`wv2/${s.node}`, { data, updatedAt });
  if (ok && !overlapping) _settle(s, path, version, receipts);
  else if (!ok) _stale.add(key); // no signal: others may write before the retry
  return ok;
}

/** Stores owed from before a restart. */
function _unsentStores(): SyncedStore[] {
  const nodes = ownUnsentNodes(getUserPath());
  return SYNCED.filter((s) => nodes.includes(s.node));
}

/** True while a store change has not reached the cloud (debouncing or failed). */
export function hasPendingStorePushes(): boolean {
  return _timers.size > 0 || _pendingNodes.size > 0
    || unsentNodes(getUserPath()).some((n) => SYNCED.some((s) => s.node === n));
}

/**
 * Re-push every store whose last push did not land. `now` also sends the ones still
 * waiting out their debounce (the app is going to the background: a frozen timer
 * would hold a finished session on the phone). Resolves true when all landed.
 */
export async function flushPendingStorePushes(now = false, leaving = false): Promise<boolean> {
  const owed = _unsentStores();
  const nodes = SYNCED.filter((s) => _pendingNodes.has(s.node) || (_timers.has(s.node) ? now : owed.includes(s)));
  for (const s of nodes) {
    const t = _timers.get(s.node);
    if (t) { clearTimeout(t); _timers.delete(s.node); }
  }
  const res = await Promise.all(nodes.map((s) => _push(s, leaving).catch(() => false)));
  return res.every(Boolean);
}

function _schedulePush(s: SyncedStore): void {
  _version.set(s.node, _versionOf(s) + 1);
  markUnsent(getUserPath(), s.node);
  const existing = _timers.get(s.node);
  if (existing) clearTimeout(existing);
  _timers.set(
    s.node,
    setTimeout(() => {
      _timers.delete(s.node);
      void _push(s);
    }, PUSH_DEBOUNCE_MS),
  );
}

/**
 * Flush ONE store's push to the cloud SYNCHRONOUSLY, bypassing the 3s debounce.
 * Used by destructive/reset flows (Redo onboarding) where the local state change
 * MUST reach the cloud before any subsequent hydrate — otherwise the debounced
 * push has not landed yet and a hydrate resurrects the OLD remote node, undoing
 * the reset (e.g. onboarding completed flips back to true mid-flow). Cancels any
 * pending debounced push for that node, then issues the PATCH immediately with a
 * fresh `updatedAt` (so its LWW timestamp wins). Returns the PATCH promise (the
 * caller may await it). No-op for an unknown node. Auth-gated via fbPatchUserChild.
 * Only the onboarding reset may replace a node this device has not read.
 */
export function pushStoreNow(node: string): Promise<boolean> {
  const s = SYNCED.find((x) => x.node === node);
  if (!s) return Promise.resolve(false);
  const existing = _timers.get(s.node);
  if (existing) { clearTimeout(existing); _timers.delete(s.node); }
  const path = getUserPath();
  if (!path) return Promise.resolve(false);
  // Owed until it lands, also across a restart: the night import has no store subscriptions
  // to mark it, and Android may end the process right after a failed send.
  if (node !== 'onboarding') { markUnsent(path, node); return _push(s); }
  _pendingNodes.add(node);
  markUnsent(path, node);
  return _inTurn(`${path}/${node}`, async () => {
    if (getUserPath() !== path) return false;
    const version = _versionOf(s);
    const receipts = takeUnsent(path, node);
    const ok = await fbPatchUserChild(`wv2/${node}`, { data: s.select(s.store.getState()), updatedAt: Date.now() });
    if (ok) _settle(s, path, version, receipts);
    return ok;
  });
}

/**
 * Subscribe each synced store → debounced PATCH on change. Idempotent: a second
 * call tears down the prior subscriptions first (e.g. account switch). Returns a
 * teardown fn. The subscriptions only PATCH when authenticated (fbPatchUserChild
 * short-circuits on a null user path), so it is safe to start at boot even before
 * login — anonymous edits simply no-op the network call.
 */
export function startStoreSyncSubscriptions(): () => void {
  stopStoreSyncSubscriptions();
  adoptUnsent(getUserPath());
  _unsubscribers = SYNCED.map((s) => s.store.subscribe(() => { if (!_adopting) _schedulePush(s); }));
  return stopStoreSyncSubscriptions;
}

/** Tear down all push subscriptions + pending debounce timers (test cleanup +
 *  account switch). */
export function stopStoreSyncSubscriptions(): void {
  for (const unsub of _unsubscribers) {
    try { unsub(); } catch { /* ignore */ }
  }
  _unsubscribers = [];
  for (const t of _timers.values()) clearTimeout(t);
  _timers.clear();
}

/** The user wiped the data: never merge the old cloud copy back in before a push. */
export function forgetStaleReads(): void { _stale.clear(); forgetStaleRead(); }

/** Account switch: forget pushes owed by the previous account (never re-sent to the new one). */
export function clearPendingStorePushes(): void {
  _pendingNodes.clear();
  _read.clear();
  _stale.clear();
  _answered.clear();
  _compared.clear();
  _doubted.clear();
  // The old account's push time would make the new one's unstamped preferences look older.
  _localPrefsUpdatedAt = 0;
}

/** Test-only reset of module state. */
export function __resetStoreSyncForTest(): void {
  stopStoreSyncSubscriptions();
  _localPrefsUpdatedAt = 0;
  _read.clear();
  _stale.clear();
  _version.clear();
  _busy.clear();
  _next.clear();
  _pendingNodes.clear();
  _answered.clear();
  _compared.clear();
}
