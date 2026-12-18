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
  return {
    getString: (k) => {
      const { rows } = exec('SELECT doc FROM kv WHERE id = ?', [String(k)]);
      return rows && rows.length > 0 ? String(rows[0].doc) : undefined;
    },
    set: (k, v) => {
      exec('INSERT OR REPLACE INTO kv (id, doc) VALUES (?, ?)', [String(k), String(v)]);
    },
    delete: (k) => {
      exec('DELETE FROM kv WHERE id = ?', [String(k)]);
    },
    contains: (k) => {
      const { rows } = exec('SELECT id FROM kv WHERE id = ?', [String(k)]);
      return Boolean(rows && rows.length > 0);
    },
    getAllKeys: () => {
      const { rows } = exec('SELECT id FROM kv');
      return (rows ?? []).map((r) => String(r.id));
    },
    clearAll: () => {
      exec('DELETE FROM kv');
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
