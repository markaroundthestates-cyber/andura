// ══ PLAN CACHE — the composed plan is reused while nothing it reads has changed ══
// Founder 2026-10-10 ("verifica andura pe unde gandeste la pagini... cache"; "da tre sa
// faci si un mecanism de refresh in cazul in care riscam dupa o modificare sa arate
// date eronate"). Every surface that shows the plan (Coach card, week preview, the
// "Alta grupa" list, Workout, PostRpe, SessionPill, coach director) recomposed it:
// ~1.5 s each on his 870-set account, several at once on the Coach tab.
//
// Refresh is not a timer guess. A plan is a function of the STORED state (every
// localStorage key: logs, learned engine state, every persisted store, settings, sync
// writes from another device), the two runtime hints compose reads (session time
// budget, last rating), the day and the clock. The cache keys each entry on a
// fingerprint of ALL of it: any write anywhere → the next read recomposes. On top: a
// new day or 15 minutes (recovery windows move with the clock) also recompose.
// Concurrent callers share one compose; each caller gets its own copy. A compose still
// running when the state it read changed is superseded: it stops at its next step
// (composeSteps) and its callers get the newer compose's plan.

import { isEnabled } from '../../util/featureFlags.js';
import { useWorkoutStore } from '../stores/workoutStore';
import { newComposeRun, ComposeSuperseded } from '../../engine/composeSteps.js';
import type { ComposeRun } from '../../engine/composeSteps.js';

export const PLAN_CACHE_TTL_MS = 15 * 60_000;

// run/settled/next: the in-flight compose, so a newer one can supersede it (next = the
// newer entry's value, which the superseded compose's callers get instead).
type Entry = {
  fp: string; day: string; at: number; value: Promise<unknown>;
  run: ComposeRun; settled: boolean; next: Promise<unknown> | null;
};
const _cache = new Map<string, Entry>();

function _hash(s: string, h: number): number {
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
}

// murmur3 fmix32: spreads each key's term so the summed terms do not cancel structurally.
function _mix(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 0;
}

// The persisted workout store also holds the LIVE session (sessionStart, phase, rest
// timer, warm-up, exercise cursor), which churns on every tap. The plan reads only
// sessionsHistory + the hints listed in the fingerprint below, so that key is
// represented by its history instead of its raw JSON: starting a session no longer
// throws away the plan the preview just composed (5-10 s on a low-end phone).
const WORKOUT_STORE_KEY = 'wv2-workout-store';

// Keys no plan reads that churn on their own (auth refresh, sync guard, debug mirror
// ~8 s after every set, plan OUTPUTS written back as snapshots/feeds). Hashing them
// recomposed the plan mid-workout for nothing.
const NON_PLAN_KEYS: ReadonlySet<string> = new Set([
  'firebase-id-token',
  'firebase-id-token-expiry',
  'firebase-refresh-token',
  '__suppressFirebaseSyncUntil',
  'debug-recent',
  'wv2-rn-coach-snapshot-v1',
  'andura-desktop-feed',
  'andura-desktop-feed-metabolic',
  'wv2-metabolic-store',
  // Cold-boot churn: the desktop-feed launch throttle stamp, the unsent-push receipt
  // (written then cleared on almost every boot), pending native crash rows. Read only
  // by desktopFeed / storeSync / crashLog.
  'andura-desktop-feed-launch-ts',
  'andura-unsent',
  'andura-crash-pending',
  // The debug engine trace: written BY compose (one per composed session), never read
  // by it, so it made every compose miss the next cold boot (A13 2026-12-21).
  'andura-engine-signal',
  // The user's machine settings ("scaun 4"), written mid-workout: shown, never planned on.
  'dp-machine-notes',
  // "Ocupat" pressed in the workout under way: read only when it ends (crowdedStations.js).
  'dp-busy-pending',
]);

// Per-key value hash, reused while the stored string is unchanged.
const _keyHash = new Map<string, { raw: string; h: number }>();
let _histRaw: string | null = null;
let _histHash = 0;

/** Fingerprint of everything a plan reads. Null when storage is unreadable (never reuse). */
export function planFingerprint(): string | null {
  // Order-independent (one mixed term per key, summed): the native store lists keys in
  // SQLite rowid order after a restart (INSERT OR REPLACE moves a rewritten key to the
  // end) but in first-insert order within a process, so a chained hash never matched
  // across a restart and the Coach's persisted snapshot was always thrown away.
  let h = 0;
  let count = 0;
  try {
    const n = localStorage.length;
    for (let i = 0; i < n; i++) {
      const k = localStorage.key(i);
      if (k == null || NON_PLAN_KEYS.has(k)) continue;
      let vh = 0;
      if (k !== WORKOUT_STORE_KEY) {
        const raw = localStorage.getItem(k) ?? '';
        let e = _keyHash.get(k);
        if (!e || e.raw !== raw) {
          e = { raw, h: _hash(raw, 5381) };
          _keyHash.set(k, e);
        }
        vh = e.h;
      }
      h = (h + _mix(_hash(k, 5381) ^ Math.imul(vh, 0x9e3779b1))) | 0;
      count++;
    }
  } catch {
    return null;
  }
  const w = useWorkoutStore.getState();
  const histRaw = JSON.stringify(w.sessionsHistory ?? null);
  if (histRaw !== _histRaw) {
    _histRaw = histRaw;
    _histHash = _hash(histRaw, 5381);
  }
  // The same minutes picked on another day are another plan: that day's pick is over.
  const picked = w.sessionTimeBudgetMin === null ? '' : `${w.sessionTimeBudgetMin}@${w.sessionTimeBudgetAt ? _localDay(new Date(w.sessionTimeBudgetAt)) : ''}`;
  return `${h >>> 0}.${count}|${_histHash >>> 0}|${picked}|${w.lastSession?.rating ?? w.lastRating ?? ''}|${w.sessionBodyweightOnly ? 'bw' : ''}`;
}

function _localDay(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// Hermes (native) has no structuredClone: without this fallback every caller got the
// SAME cached object and one screen's edit leaked into the next reader's plan.
function _deepCopy(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Date) return new Date(v.getTime());
  if (Array.isArray(v)) return v.map(_deepCopy);
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) out[k] = _deepCopy((v as Record<string, unknown>)[k]);
  return out;
}

function _copy<T>(v: T): T {
  if (v == null) return v;
  if (typeof structuredClone === 'function') {
    try { return structuredClone(v); } catch { /* non-cloneable member → manual copy */ }
  }
  return _deepCopy(v) as T;
}

/**
 * The plan for `key` (target day + options), recomposed only when the stored state,
 * the runtime hints, the day or the 15-minute window changed. Flag plan_cache_v1 off
 * → always recompose.
 */
export function cachedPlan<T>(key: string, compute: (run: ComposeRun) => Promise<T>): Promise<T> {
  if (!isEnabled('plan_cache_v1')) return compute(newComposeRun());
  const fp = planFingerprint();
  if (fp === null) return compute(newComposeRun());
  const now = new Date();
  const day = _localDay(now);
  const hit = _cache.get(key);
  if (hit && hit.fp === fp && hit.day === day && now.getTime() - hit.at < PLAN_CACHE_TTL_MS) {
    return (hit.value as Promise<T>).then(_copy);
  }
  // The computing caller gets the plan itself; the cache keeps its own copy.
  const entry: Entry = { fp, day, at: now.getTime(), value: Promise.resolve(null), run: newComposeRun(), settled: false, next: null };
  const fresh = compute(entry.run).then(
    (v) => { entry.settled = true; return v; },
    (e: unknown) => {
      entry.settled = true;
      if (e instanceof ComposeSuperseded && entry.next) return entry.next.then(_copy) as Promise<T>;
      throw e;
    },
  );
  const value = fresh.then(_copy);
  entry.value = value;
  // The same plan still composing from older state: stop it, its callers get this one.
  if (hit && !hit.settled) {
    hit.next = value;
    hit.run.superseded = true;
  }
  _cache.set(key, entry);
  value.catch(() => { if (_cache.get(key)?.value === value) _cache.delete(key); });
  return fresh;
}

/** Drop every cached plan (explicit refresh; test isolation). */
export function invalidatePlanCache(): void {
  _cache.clear();
}

// Test isolation without importing this module (and its store) into the global setup:
// setup.ts calls the hook in beforeEach when the module was loaded by the test.
(globalThis as { __anduraResetPlanCache?: () => void }).__anduraResetPlanCache = invalidatePlanCache;
