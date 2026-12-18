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
export const DB = {
  get: k => { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } },
  set: (k, v) => {
    try {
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
