// ══ Durable behavior log store (native, op-sqlite) ═════════════════════════════
// Same four operations as behaviorStore.js (Dexie, web), on a `behavior_tier1`
// table in the per-user SQLite file of db.native.js. Metro resolves this file for
// the APK, so the durable debug log / behavior archive works there too.
import { getDb } from './db';

const TABLE = 'behavior_tier1';

/** @type {unknown} */
let _readyFor = null;

function _exec(db, sql, params) {
  return typeof db.executeSync === 'function' ? db.executeSync(sql, params) : db.execute(sql, params);
}

function _db() {
  const db = getDb();
  if (_readyFor !== db) {
    _exec(db, `CREATE TABLE IF NOT EXISTS ${TABLE} (id TEXT PRIMARY KEY, t INTEGER NOT NULL, doc TEXT NOT NULL)`);
    _exec(db, `CREATE INDEX IF NOT EXISTS ${TABLE}_t ON ${TABLE} (t)`);
    _readyFor = db;
  }
  return db;
}

/** @param {{ id: string, t: number }} e */
export async function putEvent(e) {
  _exec(_db(), `INSERT OR REPLACE INTO ${TABLE} (id, t, doc) VALUES (?, ?, ?)`, [
    String(e.id),
    Number(e.t) || 0,
    JSON.stringify(e),
  ]);
}

/** @returns {Promise<Array<{ id: string, t: number }>>} every row (unordered) */
export async function allEvents() {
  const { rows } = _exec(_db(), `SELECT doc FROM ${TABLE}`);
  return (rows ?? []).map((r) => JSON.parse(r.doc));
}

/** Delete rows with t strictly below `t` (Dexie `.below`). @param {number} t */
export async function deleteBefore(t) {
  _exec(_db(), `DELETE FROM ${TABLE} WHERE t < ?`, [t]);
}

export async function clearEvents() {
  _exec(_db(), `DELETE FROM ${TABLE}`);
}

/** @param {string[]} ids */
export async function deleteEvents(ids) {
  for (const id of ids) _exec(_db(), `DELETE FROM ${TABLE} WHERE id = ?`, [String(id)]);
}
