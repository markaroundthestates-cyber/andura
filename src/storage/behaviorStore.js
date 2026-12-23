// ══ Durable behavior log store (web) ═══════════════════════════════════════════
// The four operations debugLog needs on the per-user behavior table, over Dexie
// (storage/db.js). The native app resolves behaviorStore.native.js (op-sqlite)
// instead: the Dexie table API does not exist there, so the durable debug log
// was silently off on the APK (2026-12-19).
import { getDb, STORES } from './db.js';

const table = () => getDb().table(STORES.BEHAVIOR_TIER1);

/** @param {{ id: string, t: number }} e */
export async function putEvent(e) {
  await table().put(e);
}

/** @returns {Promise<Array<{ id: string, t: number }>>} every row (unordered) */
export async function allEvents() {
  return table().toArray();
}

/** Delete rows with t strictly below `t`. @param {number} t */
export async function deleteBefore(t) {
  await table().where('t').below(t).delete();
}

export async function clearEvents() {
  await table().clear();
}

/** @param {string[]} ids */
export async function deleteEvents(ids) {
  await table().bulkDelete(ids);
}
