// ══ BEHAVIOR LOG — durable interaction-log capture (DECISIONS §D107) ═════════
// A PERMANENT feature (NOT a throwaway beta tool): a durable, per-UID record of
// what the user did (taps + semantic events), the state they SAW, and what the
// engine RECOMMENDED, so a later phase can mine it for self-evaluation /
// dp.js calibration, and the founder can export it (deterministic bug repro).
//
// DURABILITY (D107 §2): the legacy 500-event localStorage ring was wiped on
// reinstall/cache-clear and could overflow inside a single long session. This
// module now persists to the per-UID Dexie tier (`behavior_tier1`,
// src/storage/db.js) — orders of magnitude more room, already per-UID, already
// never cloud-synced — with a rolling days-window retention (RETENTION_DAYS).
//
// TWO GATES (D107 §3):
//   - COLLECT_KEY (`andura-behavior-collect`) — the durable engine-grade signal
//     (rec/log/adjust/swap/skip). DEFAULT-ON (Daniel decision 2026-06-07, commit
//     bfd96267): absent/unset = enabled; only an explicit 'false' disables. The
//     user opts OUT via Settings; capture is otherwise always-on across reloads/
//     PWA-updates (the key is plain localStorage, never reset by a SW update).
//   - FLAG_KEY (`andura-debug`) — the founder's noisy `tap` capture (universal
//     click listener). Default-OFF: taps are debug-grade noise, opt-in only. The
//     engine-grade semantic events above do NOT depend on this flag.
//
// PRIVACY: the archive itself stays on the device (the IDB tier). Its last 3 workouts
// are ALSO copied into the account, as the synced 'debug-recent' key (below); turning
// the switch off stops that and deletes the copy, for every device of the account. No
// PII / free text is captured (only the numeric kg/reps + coarse rating already present).
//
// Safety: EVERY public method is wrapped so it NEVER throws — capture must not
// be able to break the app. The IDB write is async + best-effort (fire-and-forget
// from the sync `event()` boundary) so render is never blocked. jsdom/SSR-safe.

// The durable behavior store (storage/db.js → Dexie) loads on the first write/read, not
// with this module (2026-11-16 perf pass: a static import put Dexie on every cold start).
// Extensionless on purpose: the native bundler picks behaviorStore.native.js (op-sqlite),
// the web picks behaviorStore.js (Dexie) — the Dexie table API does not exist natively.
const idb = (): Promise<typeof import('../../storage/behaviorStore')> => import('../../storage/behaviorStore');
import { DB } from '../../db.js';
import { isEnabled } from '../../util/featureFlags.js';
import { COLLECT_KEY, activityLogOn } from '../../util/activityLog.js';
import { useSettingsStore } from '../stores/settingsStore';

// Cross-device RECENT slice (flag debug_recent_sync_v1). The durable IDB archive
// is per-device local-only (a PC you never train on has an empty log), so the
// last-3-session slice is ALSO mirrored to a flat SYNC_KEY ('debug-recent') as an
// object KEYED BY EVENT ID — the flat sync's object-merge (Object.assign) then
// UNIONS ids across devices, so a device that didn't run the workout still shows
// the recent debug events. Array sync would break (it dedups on `ts`; events carry
// `t`), hence the id-keyed object. Bounded to the last 3 sessions on write.
const RECENT_SYNC_KEY = 'debug-recent';
const MIRROR_DEBOUNCE_MS = 8000;
let _mirrorTimer: ReturnType<typeof setTimeout> | null = null;
// While a workout is under way the mirror waits and runs once when it ends: on the APK
// each set used to re-read 45 days of events, rewrite this ~0.7 MB key and so re-upload
// every synced key (~1 MB) about 8 s after the set (2026-12-19). Events still land in
// the durable local store per set; only their cross-device copy moves to session end.
let _mirrorGate: (() => boolean) | null = null;
let _mirrorPending = false;

export const FLAG_KEY = 'andura-debug';
// D107 collection gate — durable semantic-event capture. Distinct from the
// founder's debug verbosity (FLAG_KEY) so we can collect engine-grade signal
// without the noisy universal-tap capture.
export { COLLECT_KEY };

// Rolling retention window (D107 §2 / P-2): keep the last N days on-device.
// 180 → 45 (Daniel 2026-06-11, disk hygiene): the engine consumers are safe with
// a 45-day raw window — behaviorDistill is PURE over the rows' own `t` (no fixed
// horizon) and every dp half-life is ≤ 28 days, so distilled signal never depends
// on raw rows older than the window. Readability of the founder export is solved
// by SCOPE SLICING (exportJson scope), not by retention.
export const RETENTION_DAYS = 45;
const PRUNE_MIN_MS = 60_000;
// App crashes kept in the synced slice beyond the last-3-session window.
export const CRASH_KEEP = 20;
const DAY_MS = 86_400_000;

/**
 * Cheaply-available state the user SAW at capture time, read imperatively from
 * the zustand stores (getState — NOT hooks; capture runs outside React render).
 * Every field is OPTIONAL: a missing/unreadable field is simply omitted, never
 * a thrown error.
 */
export interface DebugSnapshot {
  route?: string;
  exercise?: string;
  setIdx?: number;
  shownKg?: number;
  shownReps?: number;
  phase?: string;
  focusPreset?: string;
}

/** Discrete things worth recording. `tap` = universal click capture (debug-grade,
 *  gated by FLAG_KEY); the rest are engine-grade semantic events (gated by
 *  COLLECT_KEY). `adjust` = the engine's post-input re-recommendation. */
export type DebugEventKind = 'tap' | 'rec' | 'log' | 'adjust' | 'swap' | 'skip' | 'crash';

/**
 * BehaviorEvent — the durable row shape (D107 §4), a superset of the legacy
 * DebugEvent so existing export/clear keep working. The future dp.js-calibration
 * engine consumes these; `exEngine` (EN canonical engineName) + `deloadBand`
 * (the engine's prescriptive intensity band — NOT user readiness) are the
 * "collect it right now" fields so we never have to re-instrument.
 */
export interface BehaviorEvent {
  /** unique row id (epoch ms + counter) — Dexie primary key. */
  id: string;
  /** epoch ms */
  t: number;
  kind: DebugEventKind;
  /** sessionGroupStart — ties rows to ONE workout. Optional (taps lack it). */
  session?: number;
  /** EN canonical engineName — THE engine key (NOT the RO display name). */
  exEngine?: string;
  /** event-specific fields (testid, exercise, kg, reps, rating, from/to, …). */
  payload?: Record<string, unknown>;
  /** state snapshot the user saw at capture time. */
  snap?: DebugSnapshot;
}

// Back-compat alias — older callers / tests refer to DebugEvent.
export type DebugEvent = BehaviorEvent;

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

/** Founder debug verbosity (tap capture + export visibility). Default OFF. */
export function isDebugEnabled(): boolean {
  try {
    if (!hasLocalStorage()) return false;
    return localStorage.getItem(FLAG_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Persist / clear the debug-verbosity flag (Settings toggle). */
export function setDebugEnabled(on: boolean): void {
  try {
    if (!hasLocalStorage()) return;
    if (on) localStorage.setItem(FLAG_KEY, 'true');
    else localStorage.removeItem(FLAG_KEY);
  } catch {
    /* never throw from capture controls */
  }
}

/**
 * Durable semantic-event collection gate. DEFAULT-ON (Daniel decision 2026-06-07,
 * D107 P-1): the user opts OUT via Settings. Absent/
 * unset = enabled; only an explicit 'false' disables — so setCollectEnabled(false)
 * PERSISTS 'false' (does NOT clear the key, else it would revert to the ON default).
 */
export function isCollectEnabled(): boolean {
  return activityLogOn();
}

/** The switch on THIS device. Explicit 'true'/'false' both ways so the stored value is
 *  unambiguous regardless of the default. Off also drops the copy waiting to be synced. */
function applyCollect(on: boolean): void {
  try {
    if (!hasLocalStorage()) return;
    localStorage.setItem(COLLECT_KEY, on ? 'true' : 'false');
    if (on) return;
    if (_mirrorTimer) clearTimeout(_mirrorTimer);
    _mirrorTimer = null;
    _mirrorPending = false;
    localStorage.removeItem(RECENT_SYNC_KEY);
  } catch {
    /* never throw from capture controls */
  }
}

/** The Settings switch: this device now, the account's other devices with the synced
 *  preference. Off also deletes the copy already in the account; a delete that does not
 *  land is repeated by the next pull (firebase.js). */
export function setCollectEnabled(on: boolean): void {
  applyCollect(on);
  useSettingsStore.getState().setActivityLog(on);
  if (!on) void deleteCloudCopy();
}

async function deleteCloudCopy(): Promise<void> {
  try {
    const { clearFirebaseKeys, writesSettled } = await import('../../firebase.js');
    await writesSettled(); // a push already on its way still carries the log
    await clearFirebaseKeys([RECENT_SYNC_KEY]);
  } catch {
    /* offline: the next pull deletes it */
  }
}

/** Crash reporting turned off: the crash rows leave the synced copy too. */
function dropSyncedCrashes(): void {
  try {
    const all = readSyncedRecent();
    const kept = all.filter((e) => e.kind !== 'crash');
    if (kept.length === all.length) return;
    if (kept.length > 0) {
      DB.set(RECENT_SYNC_KEY, Object.fromEntries(kept.map((e) => [e.id, e])));
    } else {
      localStorage.removeItem(RECENT_SYNC_KEY);
      void deleteCloudCopy();
    }
  } catch {
    /* never throw from capture controls */
  }
}

// A switch flipped on another device arrives with the synced preferences.
useSettingsStore.subscribe((s, prev) => {
  if (s.activityLog !== prev.activityLog && s.activityLog !== null && s.activityLog !== activityLogOn()) applyCollect(s.activityLog);
  if (prev.telemetryOptIn && !s.telemetryOptIn) dropSyncedCrashes();
});

// ── Durable IDB backend (best-effort, never blocks render) ───────────────────

let _idSeq = 0;
function nextId(t: number): string {
  _idSeq = (_idSeq + 1) % 1_000_000;
  return `${t}-${_idSeq}`;
}

let _lastPruneAt = 0;

/** Test-only: reset the prune throttle so a prune fires on the next write. */
export function __resetPruneThrottleForTest(): void {
  _lastPruneAt = 0;
}

/** Throttled days-window prune. Deletes rows older than RETENTION_DAYS. */
async function pruneOld(): Promise<void> {
  const now = Date.now();
  if (now - _lastPruneAt < PRUNE_MIN_MS) return;
  _lastPruneAt = now;
  try {
    const { deleteBefore } = await idb();
    await deleteBefore(now - RETENTION_DAYS * DAY_MS);
  } catch {
    /* prune failure is non-fatal — the window is a soft bound */
  }
}

// The rows a set taken back removes again (takeBack): the newest ones in memory, and the
// writes still on their way to the store.
const TAIL = 20;
// A set's rows are written within a moment of the set itself.
const MOVED_ROW_MS = 2000;
let _tail: BehaviorEvent[] = [];
let _writes: Promise<void> = Promise.resolve();

/** Append one durable row to the behavior store + throttled prune. Best-effort. */
async function appendDurable(e: BehaviorEvent): Promise<void> {
  try {
    const { putEvent } = await idb();
    await putEvent(e);
    await pruneOld();
  } catch {
    /* IDB unavailable (jsdom) / quota / serialization — drop silently */
  }
}

/**
 * Record one event. Gating (D107 §3): `tap` → FLAG_KEY (founder debug);
 * every other (engine-grade) kind → COLLECT_KEY. When the relevant gate is OFF
 * this is a cheap early-return no-op. The durable IDB write is fired-and-forgotten
 * (never awaited at the caller boundary) so render is never blocked. Wrapped
 * end-to-end: a malformed payload or storage failure can never throw.
 *
 * @param session  sessionGroupStart — ties the row to one workout (optional).
 * @param exEngine EN canonical engineName (THE engine key — optional).
 */
function event(
  kind: DebugEventKind,
  payload?: Record<string, unknown>,
  snap?: DebugSnapshot,
  session?: number,
  exEngine?: string,
): void {
  try {
    const allowed = kind === 'tap' ? isDebugEnabled() : isCollectEnabled();
    if (!allowed) return;
    const t = Date.now();
    const e: BehaviorEvent = { id: nextId(t), t, kind };
    if (typeof session === 'number') e.session = session;
    if (typeof exEngine === 'string' && exEngine.length > 0) e.exEngine = exEngine;
    if (payload && Object.keys(payload).length > 0) e.payload = payload;
    if (snap && Object.keys(snap).length > 0) e.snap = snap;
    // Fire-and-forget — never block the caller's render/handler on IDB.
    store(e);
    // Mirror the recent slice cross-device (debounced) — semantic rows only; a
    // navigation `tap` never changes the last-3-session slice (taps are excluded).
    if (kind !== 'tap') scheduleMirror();
  } catch {
    /* capture must never break the app */
  }
}

function store(e: BehaviorEvent): void {
  if (e.kind !== 'tap') _tail = [..._tail, e].slice(-TAIL);
  const write = appendDurable(e);
  _writes = Promise.all([_writes, write]).then(() => undefined);
}

/** The newest row now: what comes after it belongs to the set about to be logged. */
function mark(): string | null {
  return _tail.at(-1)?.id ?? null;
}

/** A logged set was taken back: its rows (recommended / logged / adjusted) leave the store,
 *  or the coach would still learn from them. Returns them for putBack. */
function takeBack(after: string | null, session: number | null): BehaviorEvent[] {
  try {
    const at = _tail.findIndex((e) => e.id === after);
    if (after !== null && at < 0) return [];
    const from = at + 1;
    const gone = _tail.slice(from).filter((e) => e.session === session && (e.kind === 'rec' || e.kind === 'log' || e.kind === 'adjust'));
    if (gone.length === 0) return [];
    const ids = gone.map((e) => e.id);
    _tail = _tail.filter((e) => !ids.includes(e.id));
    _writes = _writes
      .then(async () => (await idb()).deleteEvents(ids))
      .catch(() => { /* store unavailable: nothing was kept there either */ });
    return gone;
  } catch {
    return [];
  }
}

/** A set moved to another lift: its row says so too, and what the coach answered on the wrong
 *  one is gone. Matched by time: the app may have been closed since the set was logged. */
function moveLog(
  session: number | null,
  setTs: number,
  from: string,
  to: { engineName: string; name: string; setIdx: number; kg: number; recKg: number | undefined; recReps: number | undefined },
): void {
  _writes = _writes
    .then(async () => {
      const { allEvents, putEvent, deleteEvents } = await idb();
      const near = ((await allEvents()) as unknown as BehaviorEvent[]).filter((e) => e.session === session && e.exEngine === from
        && Math.abs(Number(e.payload?.setTs ?? e.t) - setTs) < MOVED_ROW_MS);
      const row = near.find((e) => e.kind === 'log');
      if (row) {
        const moved: BehaviorEvent = {
          ...row,
          exEngine: to.engineName,
          payload: {
            ...row.payload, exercise: to.name, setIdx: to.setIdx, enteredKg: to.kg, kg: to.kg,
            prescribedKg: to.recKg, recKg: to.recKg, prescribedReps: to.recReps, recReps: to.recReps,
          },
          snap: { ...row.snap, exercise: to.name, setIdx: to.setIdx },
        };
        await putEvent(moved);
      }
      const answers = near.filter((e) => e.kind === 'adjust').map((e) => e.id);
      if (answers.length > 0) await deleteEvents(answers);
    })
    .catch(() => { /* store unavailable: nothing was kept there either */ });
}

function putBack(rows: readonly BehaviorEvent[]): void {
  for (const e of rows) store(e);
}

/** Store one app-crash row (native app, mobile/lib/crashLog.ts) at the time it
 *  happened and wait for the write, so the caller can mirror right after. Needs the
 *  "Crash reporting" switch and, as part of this log, the collection gate. False when
 *  not stored. */
async function recordCrash(
  t: number,
  payload: Record<string, unknown>,
  snap?: DebugSnapshot,
): Promise<boolean> {
  try {
    if (!isCollectEnabled() || !useSettingsStore.getState().telemetryOptIn) return false;
    const e: BehaviorEvent = { id: `${nextId(t)}-crash`, t, kind: 'crash', payload };
    if (snap && Object.keys(snap).length > 0) e.snap = snap;
    await appendDurable(e);
    return true;
  } catch {
    return false;
  }
}

/** THIS device's durable rows oldest → newest (raw IDB, no cross-device merge).
 *  The mirror reads THIS (never the merged snapshot) so it never re-writes another
 *  device's events back. Empty array on any failure. Async (IDB). */
async function localSnapshot(): Promise<BehaviorEvent[]> {
  try {
    const { allEvents } = await idb();
    const rows = (await allEvents()) as BehaviorEvent[];
    return rows.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  } catch {
    return [];
  }
}

/** Read the synced cross-device recent slice (object keyed by event id). */
function readSyncedRecent(): BehaviorEvent[] {
  try {
    const raw = DB.get(RECENT_SYNC_KEY);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    return Object.values(raw as Record<string, BehaviorEvent>).filter(
      (e): e is BehaviorEvent => !!e && typeof e.id === 'string' && typeof e.t === 'number',
    );
  } catch {
    return [];
  }
}

/** All durable rows oldest → newest — this device's IDB UNIONED with the synced
 *  cross-device recent slice (dedup by id, local IDB wins). Async (IDB). Flag OFF
 *  → local only (byte-identical to the legacy behavior). */
async function snapshot(): Promise<BehaviorEvent[]> {
  const rows = await localSnapshot();
  if (!isEnabled('debug_recent_sync_v1')) return rows;
  const synced = readSyncedRecent();
  if (synced.length === 0) return rows;
  const seen = new Set(rows.map((r) => r.id));
  const merged = rows.slice();
  for (const e of synced) {
    if (!seen.has(e.id)) {
      merged.push(e);
      seen.add(e.id);
    }
  }
  return merged.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
}

/** The last-N-session NON-TAP slice + the session ids kept. Pure over the rows.
 *  Shared by the export envelope and the cross-device mirror. */
function sliceRecent(all: BehaviorEvent[], n: number): { events: BehaviorEvent[]; sessions: number[] } {
  const ids = [
    ...new Set(all.map((e) => e.session).filter((s): s is number => typeof s === 'number')),
  ].sort((a, b) => b - a);
  const sessions = ids.slice(0, n).sort((a, b) => a - b);
  const oldestKept = sessions[0];
  let events: BehaviorEvent[];
  if (oldestKept !== undefined) {
    events = all.filter((e) => e.kind !== 'tap' && e.t >= oldestKept - 60_000);
  } else {
    events = all.filter((e) => e.kind !== 'tap');
  }
  // Never a silently-empty slice over a non-empty log (2026-06-12 fix).
  if (events.length === 0) {
    const semantic = all.filter((e) => e.kind !== 'tap');
    if (semantic.length > 0) events = semantic;
  }
  // App crashes (native app only) carry no session: keep the last CRASH_KEEP of them
  // even when they fall before the kept workouts, so the founder still sees them.
  const kept = new Set(events.map((e) => e.id));
  const older = all.filter((e) => e.kind === 'crash' && !kept.has(e.id)).slice(-CRASH_KEEP);
  if (older.length > 0) events = [...older, ...events].sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  return { events, sessions };
}

/** Mirror THIS device's last-3-session slice to the debug-recent SYNC_KEY (object
 *  keyed by event id → the flat object-merge unions it across devices). Best-effort;
 *  reads LOCAL IDB only. Exported for tests (the app path is the debounced hook). */
export async function mirrorRecent(): Promise<void> {
  try {
    if (!isEnabled('debug_recent_sync_v1')) return;
    const rows = await localSnapshot();
    if (!isCollectEnabled()) return; // switched off, also while the store was being read
    const crashes = useSettingsStore.getState().telemetryOptIn;
    const { events } = sliceRecent(crashes ? rows : rows.filter((e) => e.kind !== 'crash'), 3);
    // Never clobber the shared slice with an empty write: a device with no local
    // debug (e.g. a PC you never train on) must NOT overwrite the phone's synced
    // slice — it only READS it. Contribute only when this device has its own slice.
    if (events.length === 0) return;
    const obj: Record<string, BehaviorEvent> = {};
    for (const e of events) obj[e.id] = e;
    DB.set(RECENT_SYNC_KEY, obj);
  } catch {
    /* mirror is best-effort — never break capture */
  }
}

/** Debounced mirror — coalesces a burst of in-session events into one write ~8s
 *  after the last event (≈ end of a set/session), so we snapshot once, not per tap. */
function scheduleMirror(): void {
  if (typeof setTimeout === 'undefined') return;
  if (_mirrorGate?.()) {
    _mirrorPending = true;
    return;
  }
  if (_mirrorTimer) clearTimeout(_mirrorTimer);
  _mirrorTimer = setTimeout(() => {
    _mirrorTimer = null;
    void mirrorRecent();
  }, MIRROR_DEBOUNCE_MS);
}

/** The boot installs "a session is under way" here; while it is true the mirror waits. */
function setMirrorGate(gate: (() => boolean) | null): void {
  _mirrorGate = gate;
}

/** The session ended (saved, paused or discarded): run the mirror it held back. */
function releaseMirror(): void {
  if (!_mirrorPending) return;
  _mirrorPending = false;
  scheduleMirror();
}

/** Test-only: cancel any pending debounced mirror so a real 8s timer never fires
 *  after a suite's jsdom teardown (mirrorRecent is fully guarded, but this keeps
 *  the timer from dangling across files — the swUpdate flake lesson). */
export function __resetMirrorForTest(): void {
  if (_mirrorTimer) {
    clearTimeout(_mirrorTimer);
    _mirrorTimer = null;
  }
  _mirrorGate = null;
  _mirrorPending = false;
}

/** Export scope (Daniel 2026-06-11 "sa nu citesc 100 antrenamente pana la bug"):
 *  'last' = the most recent WORKOUT only (default — the readable debug slice),
 *  'last3' = the 3 most recent workouts, 'all' = the full raw dump (on demand). */
export type ExportScope = 'last' | 'last3' | 'all';

/** Pretty-printed JSON of the durable log wrapped with light metadata — the
 *  string copied to the clipboard by the Settings export button. Async (IDB).
 *  Envelope `v:2` (durable IDB era; v:1 was the localStorage ring).
 *
 *  SCOPE SLICING: workouts are identified by the `session` field (the
 *  sessionGroupStart stamp every engine-grade row carries). A sliced export
 *  keeps every NON-TAP event from the chosen sessions' time window — `swap`
 *  rows lack `session` but live inside the window, so the window (oldest kept
 *  session start − 60s) is the membership test, not the field. Navigation
 *  `tap` noise (~70% of a raw dump) is excluded from slices; 'all' keeps it. */
async function exportJson(scope: ExportScope = 'last'): Promise<string> {
  try {
    const all = await snapshot();
    let events = all;
    let sessions: number[] = [];
    if (scope !== 'all') {
      // Slice to the last 1 ('last') or 3 ('last3') sessions — the readable debug
      // window, over the cross-device-merged snapshot (so a PC export shows the
      // phone's recent events). Shared with the mirror via sliceRecent.
      const sliced = sliceRecent(all, scope === 'last' ? 1 : 3);
      events = sliced.events;
      sessions = sliced.sessions;
    }
    return JSON.stringify(
      { v: 2, scope, exportedAt: Date.now(), count: events.length, sessions, events },
      null,
      2,
    );
  } catch {
    return '{"v":2,"events":[]}';
  }
}

/** Wipe the durable behavior store (keeps the flags). Async (IDB). */
async function clear(): Promise<void> {
  try {
    const { clearEvents } = await idb();
    await clearEvents();
  } catch {
    /* never throw */
  }
}

export const debugLog = {
  event,
  mark,
  takeBack,
  putBack,
  moveLog,
  recordCrash,
  snapshot,
  exportJson,
  mirrorRecent,
  setMirrorGate,
  releaseMirror,
  clear,
  isEnabled: isDebugEnabled,
  setEnabled: setDebugEnabled,
  isCollectEnabled,
  setCollectEnabled,
};
