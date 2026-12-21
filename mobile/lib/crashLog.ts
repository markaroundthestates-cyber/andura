// ══ App crash log (native) — JS errors into the synced debug log ═══════════════
// The APK had no crash reporting: Sentry only starts on the web, so a JS error on
// the phone left no trace. This records each one as a 'crash' row of the durable
// debug log (src/react/lib/debugLog.ts), which already syncs as `debug-recent`.
//
//   - capture: global JS handler (fatal + non-fatal), unhandled promise rejections
//     (release builds; the dev build keeps React Native's own warning) and render
//     errors caught by ErrorBoundary.
//   - persist: a synchronous write to the device key-value store BEFORE the previous
//     handler runs, so a fatal error that kills the process still leaves the row.
//   - flush: after each cloud sync (signed in, per-user store ready) the pending rows
//     move into the debug log and the synced slice is rewritten.
// Same crash = one row with a count; at most CRASH_CAP pending rows. Only the error
// text (scrubbed, cut to 300 chars), 8 stack lines, the screen path and the version.

import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { debugLog } from '../../src/react/lib/debugLog';
import { useSettingsStore } from '../../src/react/stores/settingsStore';

export const PENDING_KEY = 'andura-crash-pending';
export const CRASH_CAP = 20;
const STACK_LINES = 8;
const MSG_MAX = 300;

export type CrashType = 'fatal' | 'error' | 'rejection' | 'render';

export interface PendingCrash {
  t: number;
  lastT: number;
  count: number;
  type: CrashType;
  msg: string;
  stack: string[];
  route?: string;
  ver?: string;
}

let _route: string | undefined;
let _ready = false;
let _installed = false;
let _flushing: Promise<number> | null = null;

/** The screen on show, kept by the root layout (no hooks at crash time). */
export function setCrashRoute(path: string | undefined): void {
  _route = path ? path.split('?')[0] : undefined;
}

/** Tokens, account ids and emails never leave the phone in a crash row. */
export function scrub(s: string): string {
  return s
    .replace(/([?&](?:auth|oobCode|access_token|id_token)=)[^&\s"'<]+/gi, '$1[REDACTED]')
    .replace(/\/users\/[A-Za-z0-9_-]{20,}/g, '/users/<UID>')
    .replace(/\b(uid|userId|user_id)["':=\s/]+[A-Za-z0-9_-]{20,}/gi, '$1=<UID>')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [REDACTED]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<EMAIL>');
}

/** Error text without values: an Error's message, a string as is, else only its type. */
function describe(err: unknown): { msg: string; stack: string[] } {
  let msg: string;
  let stack: string[] = [];
  if (err instanceof Error) {
    msg = `${err.name}: ${err.message}`;
    if (typeof err.stack === 'string') {
      const lines = err.stack.split('\n').map((l) => l.trim()).filter(Boolean);
      const frames = lines.filter((l) => l.startsWith('at '));
      stack = (frames.length > 0 ? frames : lines.slice(1)).slice(0, STACK_LINES).map((l) => scrub(l).slice(0, 200));
    }
  } else if (typeof err === 'string') {
    msg = err;
  } else {
    const ctor = (err as { constructor?: { name?: string } } | null)?.constructor?.name;
    msg = `non-Error rejection (${err === null ? 'null' : typeof err}${ctor ? ` ${ctor}` : ''})`;
  }
  return { msg: scrub(msg).slice(0, MSG_MAX), stack };
}

function appVersion(): string | undefined {
  try {
    const v = Constants.expoConfig?.version;
    const ota = Updates.updateId ? Updates.updateId.slice(0, 8) : null;
    const out = [v, ota].filter(Boolean).join('+');
    return out || undefined;
  } catch {
    return undefined;
  }
}

export function readPending(): PendingCrash[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? (list as PendingCrash[]) : [];
  } catch {
    return [];
  }
}

function writePending(list: PendingCrash[]): void {
  try {
    if (list.length === 0) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    /* storage full or gone: nothing more to do */
  }
}

/** Record one error, unless "Crash reporting" is off. Synchronous write first; never throws. */
export function recordCrash(err: unknown, type: CrashType): void {
  try {
    if (!useSettingsStore.getState().telemetryOptIn) return;
    const { msg, stack } = describe(err);
    const now = Date.now();
    const list = readPending();
    const same = list.find((c) => c.type === type && c.msg === msg && c.stack[0] === stack[0]);
    if (same) {
      same.count += 1;
      same.lastT = now;
      if (_route) same.route = _route;
    } else {
      const row: PendingCrash = { t: now, lastT: now, count: 1, type, msg, stack };
      if (_route) row.route = _route;
      const ver = appVersion();
      if (ver) row.ver = ver;
      list.push(row);
      if (list.length > CRASH_CAP) list.splice(0, list.length - CRASH_CAP);
    }
    writePending(list);
    if (_ready && type !== 'fatal') void flushCrashes();
  } catch {
    /* the crash log must never become the crash */
  }
}

/** Move pending rows into the debug log, then rewrite the synced slice. Returns the
 *  number stored. A call during a flush runs again once that one is done, so rows
 *  that arrived meanwhile are not left waiting for the next sync. */
export function flushCrashes(): Promise<number> {
  if (_flushing) return _flushing.then(() => flushCrashes());
  _flushing = (async () => {
    const list = readPending();
    if (list.length === 0) return 0;
    let stored = 0;
    for (const c of list) {
      const { t, route, ...payload } = c;
      if (await debugLog.recordCrash(t, { ...payload }, route ? { route } : undefined)) stored += 1;
    }
    // Drop exactly the rows handled (stored, or refused by the collection opt-out).
    const handled = new Set(list.map((c) => `${c.t}|${c.msg}`));
    writePending(readPending().filter((c) => !handled.has(`${c.t}|${c.msg}`)));
    if (stored > 0) await debugLog.mirrorRecent();
    return stored;
  })()
    .catch(() => 0)
    .finally(() => {
      _flushing = null;
    });
  return _flushing;
}

/** Unhandled promise rejection (Hermes tracker, release builds). */
export function handleRejection(_id: number, rejection: unknown): void {
  recordCrash(rejection, 'rejection');
}

interface ErrorUtilsLike {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

/** Wire the handlers once, as early as possible (mobile/index.js). */
export function installCrashLog(): void {
  if (_installed) return;
  _installed = true;
  const g = globalThis as {
    ErrorUtils?: ErrorUtilsLike;
    HermesInternal?: { enablePromiseRejectionTracker?: (o: object) => void };
    __DEV__?: boolean;
  };
  try {
    const eu = g.ErrorUtils;
    if (eu) {
      const prev = eu.getGlobalHandler();
      eu.setGlobalHandler((error, isFatal) => {
        recordCrash(error, isFatal ? 'fatal' : 'error');
        prev?.(error, isFatal);
      });
    }
  } catch {
    /* no global handler on this runtime */
  }
  try {
    // React Native only tracks rejections in dev builds (LogBox); release has none.
    if (!g.__DEV__) {
      g.HermesInternal?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: handleRejection, onHandled: () => {} });
    }
  } catch {
    /* not Hermes */
  }
  try {
    window.addEventListener('andura:synced', () => {
      _ready = true;
      void flushCrashes();
    });
    window.addEventListener('andura:signedout', () => {
      _ready = false;
    });
  } catch {
    /* no event shim */
  }
}

/** Test-only: forget the install + ready state. */
export function __resetCrashLogForTest(): void {
  _installed = false;
  _ready = false;
  _route = undefined;
  _flushing = null;
}
