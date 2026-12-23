// ══ DATABASE + UTILS ════════════════════════════════════════

import { captureException } from './util/sentry.js';

/**
 * Tier 0 localStorage wrapper.
 *
 * `set` returns `{ok: true}` on success or `{ok: false, error: 'quota_exceeded', key}`
 * when `QuotaExceededError` is thrown by `localStorage.setItem` (Safari/iOS PWA 5MB
 * cap, Maria 65 long-session edge). Unknown errors bubble per existing contract.
 * Existing callers ignore the return value (fire-and-forget) — non-breaking.
 *
 * MED-CODE-22 (code review v2 chat 5) — prior version silently crashed the React
 * tree on quota exhaustion. Sentry capture wired pentru production observability.
 */
// Parsed values for READ-ONLY hot readers (DB.getShared), keyed on the exact stored
// string: any write stores a new string, so the next read re-parses.
const _shared = new Map();

// Synchronous READ SCOPE (perf 2026-12-19, A13). Native storage (MMKV) hands back a
// fresh copy of the value on every getItem: one cold plan read the ~0.25 MB log 2955
// times (~670 MB of string copies) and checked the dev flags 62k times, because every
// memo re-validates against storage on each call. Inside DB.readScope(fn) each key is
// fetched once and the same string is served to every later read in the scope; a write
// through DB.set drops the key, so the next read sees the new value. The scope closes
// when fn returns, so it never outlives the synchronous call: wrap only synchronous
// engine work that writes (if at all) through DB.set — a direct localStorage write
// inside a scope would be invisible to later reads of that key in the same scope.
/** @type {Map<string, string|null>|null} */
let _scope = null;
// Snapshot identity (DB.scopeGen): moves when a scope opens and on every DB.set inside one.
let _scopeGen = 0;
// Inside DB.rehearse a write stays in the scope and never reaches storage.
let _dry = false;

/** localStorage.getItem, served from the active read scope when there is one. */
function _readItem(/** @type {string} */ k) {
  if (_scope === null) return localStorage.getItem(k);
  if (_scope.has(k)) return /** @type {string|null} */ (_scope.get(k));
  const v = localStorage.getItem(k);
  _scope.set(k, v);
  return v;
}

export const DB = {
  get: k => { try { return JSON.parse(_readItem(k) || 'null') } catch { return null } },
  /**
   * Like get, but the parsed value is SHARED and reused while the stored string is
   * unchanged. READ-ONLY: never mutate the result or pass it to code that might.
   * Perf (2026-12-18, A13): one plan re-parsed the ~0.5 MB log 7x per day composed.
   */
  getShared: k => {
    try {
      const raw = _readItem(k);
      if (!raw) return null;
      const hit = _shared.get(k);
      if (hit && hit.raw === raw) { hit.raw = raw; return hit.val; } // newest reference: next check is a pointer compare
      const val = JSON.parse(raw);
      _shared.set(k, { raw, val });
      return val;
    } catch { return null }
  },
  /** localStorage.getItem through the active read scope (throws like getItem). */
  readItem: k => _readItem(k),
  /**
   * Run SYNCHRONOUS `fn` with storage reads served once per key (see _scope above).
   * Nested calls join the outer scope. Returns fn's result.
   * With `seed` ([key, stored string] pairs) fn reads those values instead of storage, in a
   * scope of its own; the outer one then reads storage afresh.
   */
  readScope: (fn, seed) => {
    if (_scope !== null && !seed) return fn();
    const outer = _scope;
    _scope = new Map(seed);
    _scopeGen++;
    try { return fn(); } finally { outer?.clear(); _scope = outer; _scopeGen++; }
  },
  /** Run synchronous engine work on storage (with `seed` over it) and keep nothing it writes. */
  rehearse: (fn, seed = []) => {
    const was = _dry;
    _dry = true;
    try { return DB.readScope(fn, seed); } finally { _dry = was; }
  },
  /**
   * Identity of the current read-scope snapshot: 0 outside a scope, else a number that
   * changes when a scope opens and on every DB.set inside it. A value derived only from
   * scoped reads (and static data) is still valid while this is unchanged.
   */
  scopeGen: () => (_scope === null ? 0 : _scopeGen),
  set: (k, v) => {
    try {
      if (_dry && _scope !== null) { _scope.set(k, JSON.stringify(v)); _scopeGen++; return { ok: true }; }
      if (_scope !== null) { _scope.delete(k); _scopeGen++; }
      localStorage.setItem(k, JSON.stringify(v));
      return { ok: true };
    } catch (err) {
      if (err && err.name === 'QuotaExceededError') {
        try { captureException(err, { tags: { component: 'DB.set', key: k } }); } catch { /* swallow Sentry failure */ }
        return { ok: false, error: 'quota_exceeded', key: k };
      }
      throw err;
    }
  }
};

export const $ = id => (typeof document !== 'undefined' ? document.getElementById(id) : null);
// ── Date helpers — LOCAL timezone (ICU-independent for Android Hermes parity) ─
// Pure local YYYY-MM-DD builder: avoids Date.prototype.toLocaleDateString('sv'),
// which falls back to MM/DD/YYYY on Android Hermes small-ICU builds.
function _fmtLocalIso(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Current local date as YYYY-MM-DD */
export const tod = () => _fmtLocalIso(new Date());

/** Convert timestamp to local date YYYY-MM-DD */
export const todTs = (ts) => _fmtLocalIso(new Date(ts));

/** Local date for arbitrary Date object */
export const todDate = (d) => _fmtLocalIso(d);
export const fmt = s => new Date(s).toLocaleDateString('ro-RO', { day: '2-digit', month: 'short' });
export const cleanEx = n => n.replace(/\s*[-–]\s*(wide|neutral|rope|cable|drop|pump).*$/i, '').trim();
