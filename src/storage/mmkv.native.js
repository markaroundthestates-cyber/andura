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
  exec('CREATE TABLE IF NOT EXISTS kv (id TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  // Read-through cache (hits AND misses). On web localStorage.getItem is nearly
  // free; here every read is a SQLite query, and engine hot loops read the same
  // keys tens of thousands of times per plan (isEnabled -> `_devFlags`), which
  // froze the JS thread ~20 s on cold start (A13, 2026-12-18). This object is the
  // only writer of the keyspace, so the cache stays coherent; a failed write
  // throws before the cache is touched.
  const cache = new Map();
  const getString = (k) => {
    const key = String(k);
    if (cache.has(key)) return cache.get(key);
    const { rows } = exec('SELECT doc FROM kv WHERE id = ?', [key]);
    const v = rows && rows.length > 0 ? String(rows[0].doc) : undefined;
    cache.set(key, v);
    return v;
  };
  return {
    getString,
    set: (k, v) => {
      exec('INSERT OR REPLACE INTO kv (id, doc) VALUES (?, ?)', [String(k), String(v)]);
      cache.set(String(k), String(v));
    },
    delete: (k) => {
      exec('DELETE FROM kv WHERE id = ?', [String(k)]);
      cache.set(String(k), undefined);
    },
    contains: (k) => getString(k) !== undefined,
    getAllKeys: () => {
      const { rows } = exec('SELECT id FROM kv');
      return (rows ?? []).map((r) => String(r.id));
    },
    clearAll: () => {
      exec('DELETE FROM kv');
      cache.clear();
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
