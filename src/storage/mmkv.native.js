// ══ Shared Tier-0 synchronous KV store (React Native) ════════════════════════
//
// Persistent synchronous KV backed by `@op-engineering/op-sqlite` (JSI sync
// `execute()`), replacing the ephemeral in-memory Map from commit 0c85cb74.
// Shared by:
//   - kv.native.js            (Zustand persist + scheduleAdapter + localStorage shim)
//   - dbset.native.js         (throwing setter behind DB.set)
//
// Falls back to an in-memory Map ONLY if op-sqlite fails to open, so a native
// storage hiccup never white-screens boot.
import { open } from '@op-engineering/op-sqlite';

function makeMemoryStore() {
  const m = new Map();
  return {
    getString: (k) => (m.has(k) ? m.get(k) : undefined),
    set: (k, v) => { m.set(k, String(v)); },
    delete: (k) => { m.delete(k); },
    contains: (k) => m.has(k),
    getAllKeys: () => Array.from(m.keys()),
    clearAll: () => { m.clear(); },
  };
}

function makeSqliteStore() {
  const db = open({ name: 'andura_tier0_kv.db' });
  const exec = (sql, params) =>
    typeof db.executeSync === 'function' ? db.executeSync(sql, params) : db.execute(sql, params);
  // WAL + synchronous=NORMAL: a commit no longer fsyncs the journal and the db file
  // (the SQLite default, ~10-30 ms per write on the A13's eMMC, paid by every DB.set
  // and every Zustand persist). Still crash-safe for the app; only an OS crash/power
  // loss can drop the last commits. Best effort: a refused PRAGMA keeps the defaults.
  try { exec('PRAGMA journal_mode = WAL'); exec('PRAGMA synchronous = NORMAL'); } catch { /* defaults */ }
  exec('CREATE TABLE IF NOT EXISTS kv (id TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  // Bulk preload the entire Tier-0 keyspace in ONE SQLite query at startup and
  // keep an exact in-memory mirror + cached key list. Engine hot paths
  // (`isEnabled` -> `_devFlags` 88k+/boot, `planFingerprint` -> `localStorage.length`
  // + `localStorage.key(i)` O(N^2)) previously issued hundreds of full-table
  // `SELECT id FROM kv` queries per screen, freezing Galaxy A13 for 16-25s.
  // Because this singleton is the sole writer to `andura_tier0_kv.db`, `data`
  // and `keysCache` remain 100% coherent; failed SQLite writes throw before
  // mutating RAM.
  const data = new Map();
  const initial = exec('SELECT id, doc FROM kv');
  for (const row of initial?.rows ?? []) {
    if (row && row.id !== undefined && row.doc !== undefined) {
      data.set(String(row.id), String(row.doc));
    }
  }
  let keysCache = null;

  const getString = (k) => data.get(String(k));
  return {
    getString,
    set: (k, v) => {
      const key = String(k);
      const val = String(v);
      // The exact value is already committed (the mirror is exact): no SQLite write,
      // as Web Storage's setItem returns early on an unchanged value. A boot pull
      // rewrote ~1.2 MB of unchanged keys this way (logs, debug-recent, stores).
      if (data.get(key) === val) return;
      try {
        exec('INSERT OR REPLACE INTO kv (id, doc) VALUES (?, ?)', [key, val]);
      } catch (err) {
        // Phone storage full (SQLITE_FULL): raise it under the Web Storage name, the one
        // the soft-fail paths (DB.set, the workout store) recover from.
        if (err instanceof Error && /disk is full/i.test(err.message)) err.name = 'QuotaExceededError';
        throw err;
      }
      const had = data.has(key);
      data.set(key, val);
      if (!had) keysCache = null;
    },
    delete: (k) => {
      const key = String(k);
      exec('DELETE FROM kv WHERE id = ?', [key]);
      if (data.delete(key)) keysCache = null;
    },
    contains: (k) => data.has(String(k)),
    getAllKeys: () => {
      if (keysCache === null) {
        keysCache = Array.from(data.keys());
      }
      return keysCache.slice();
    },
    clearAll: () => {
      exec('DELETE FROM kv');
      data.clear();
      keysCache = [];
    },
  };
}

export let storageBackend = 'memory';
export let storageInitError = null;

function initStorage() {
  try {
    const s = makeSqliteStore();
    storageBackend = 'sqlite';
    return s;
  } catch (err) {
    storageBackend = 'memory';
    storageInitError = err instanceof Error ? err.message : String(err);
    return makeMemoryStore();
  }
}

export const storage = initStorage();
