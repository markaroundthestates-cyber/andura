// ══ DATA RESET — authoritative "Reseteaza toate datele" local wipe ═══════════
// A2 H-1 audit fix (data integrity + user trust). The prior ResetDataConfirm
// only cleared `wv2-*` Zustand stores; ALL engine data is written UNPREFIXED via
// `src/db.js` (logs, pr-records, pain-cdl, coach-decisions, weights, ...), so a
// "full reset" left that data alive — the PR Wall / Istoric / Coach state all
// survived while the copy promised "Toate ... vor fi sterse ... nu poate fi
// anulata". This module makes the reset honest: it wipes EVERY user-data key
// (prefixed + unprefixed) + the IndexedDB Tier 1 stores, while preserving the
// account session + device identity + UI preference (reset = fresh start, stays
// logged in — distinct from account delete which also clears `firebase-*` tokens
// and signs the user out).

import {
  USER_DATA_KEYS,
  TEST_RESIDUE_KEYS,
  CDL_KEYS,
  DYNAMIC_KEY_PREFIXES,
  PRESERVE_ON_RESET_KEYS,
  ACCOUNT_CHOICE_KEYS,
  ACCOUNT_CHOICES_EVENT,
} from './dataRegistry.js';
import { UNSENT_KEY } from './unsent.js';
import { DATA_OWNER_UID_KEY } from './dataOwner.js';

export { DATA_OWNER_UID_KEY, ownedByAnother } from './dataOwner.js';

/**
 * Unprefixed legacy data keys NOT covered by the dataRegistry arrays but written
 * via engine wrappers / src/db.js. `pain-cdl` (PainButton Recovery Engine log).
 *
 * Audit 2026-06-07 (L-2): the debug-log ring buffer (`andura-debug-log`,
 * debugLog.ts LOG_KEY) carries on-device interaction PII (typed loads, routes,
 * shown kg/reps) and was wiped on account-DELETE (localStorage.clear) but NOT by
 * "Reseteaza toate datele" — it matched no reset registry array or preserve/wipe
 * prefix, so a full reset left it intact. Add the buffer + its capture flag
 * (`andura-debug`, FLAG_KEY) so reset = fresh start clears them too. (Never
 * cloud-synced — deliberately out of SYNC_KEYS.)
 */
// `andura-debug-log` = the LEGACY localStorage ring (D107 pre-IDB era); the
// durable behavior log now lives in the `behavior_tier1` IndexedDB store, wiped
// by clearUserIndexedDB() (whole-namespace DB delete) — but keep the legacy key
// here so a reset also clears any residual ring from a pre-migration build.
// `andura-debug` (debug verbosity) + `andura-behavior-collect` (collection gate)
// are the flag keys — wiped so reset = fresh start. Neither key is cloud-synced (the
// collection choice itself travels as settingsStore.activityLog).
//
// `dp-nof1-narration` = the one-shot N-of-1 winner record (written
// workoutStore.logic.ts on a concluded experiment, read+cleared by the PostSummary
// coach surface). It matched no reset/logout/account-switch wipe set, so on a
// shared device it could leak from user A to user B (B sees A's "winner" line until
// the next session consumes it). Local-only + never cloud-synced (deliberately out
// of SYNC_KEYS) — same category as the entries above.
//
// `session-bias` = the per-user learned kg multipliers per exercise bucket (written
// dp.js _recordSessionBias, read dp.js _applySessionBias). It matched no
// reset/logout/account-switch wipe set, so on a shared device it could leak user A's
// learned loads into user B's starting recommendations (bounded by a 4h TTL, but
// real within that window). Local-only + never cloud-synced (deliberately out of
// SYNC_KEYS) — same category as the entries above.
const EXTRA_DATA_KEYS = Object.freeze([
  UNSENT_KEY,
  'andura-debug-log',
  'andura-debug',
  'andura-behavior-collect',
  'andura-activity-copy-deleted', // goes with the switch above
  'dp-nof1-narration',
  'session-bias',
  'andura-engine-signal', // signalBus traces of the sessions composed for this user
  'andura-crash-pending', // native app errors not yet in the log: the next account must not get them
  'goalRealism-shown', // signature of the goal the note was shown for
]);

/**
 * Keys that MUST survive a reset (account session + device identity + UI prefs).
 * Reset keeps the user logged in, so the `firebase-*` auth token set is preserved
 * via the explicit prefix allow-list below (NU enumerated here key-by-key).
 */
const PRESERVE_PREFIXES = Object.freeze(['firebase-']);

/** Single source of truth for the unprefixed user-data keys cleared on reset. */
export const RESET_LEGACY_KEYS = Object.freeze([
  ...USER_DATA_KEYS,
  ...TEST_RESIDUE_KEYS,
  ...CDL_KEYS,
  ...EXTRA_DATA_KEYS,
]);

/**
 * Clear every user-data localStorage key: all `wv2-*` Zustand stores + the
 * canonical unprefixed engine keys + runtime dynamic-prefix keys. Preserves the
 * account session (`firebase-*`), device identity + UI prefs
 * (`PRESERVE_ON_RESET_KEYS`). Returns the count removed for observability/tests.
 *
 * @returns {number} keys removed
 */
export function clearUserDataKeys() {
  const preserve = new Set(PRESERVE_ON_RESET_KEYS);
  const toRemove = new Set();

  // 1. Scan: wv2-* stores + dynamic-prefix keys + runtime engine keys.
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (preserve.has(key)) continue;
    if (PRESERVE_PREFIXES.some((p) => key.startsWith(p))) continue;
    if (key.startsWith('wv2-')) { toRemove.add(key); continue; }
    if (DYNAMIC_KEY_PREFIXES.some((p) => key.startsWith(p))) { toRemove.add(key); continue; }
    // PDL-04 — id-migration backups (`<key>-backup-pre-id-migration-<ts>`) carry
    // a full snapshot of the user's pre-migration data. They matched no reset
    // prefix/registry, so "Reseteaza toate datele" left them alive (the wiped
    // data survived in the backup). Scan + wipe so the reset is honest.
    if (/-backup-pre-(id|utc)-migration-/.test(key)) { toRemove.add(key); continue; }
  }

  // 2. Canonical unprefixed user-data keys (present or not — set dedupes).
  for (const key of RESET_LEGACY_KEYS) {
    if (preserve.has(key)) continue;
    if (localStorage.getItem(key) !== null) toRemove.add(key);
  }

  // The language and theme stay, so their write times stay with them: without one they
  // would never be sent again after the reset emptied the account's copy.
  const kept = Object.entries(readStamps()).filter(([k]) => ACCOUNT_CHOICE_KEYS.includes(k));
  for (const key of toRemove) localStorage.removeItem(key);
  if (kept.length > 0) localStorage.setItem(STAMPS_KEY, JSON.stringify(Object.fromEntries(kept)));
  return toRemove.size;
}

const STAMPS_KEY = 'sync-lww-ts';

/** @returns {Record<string, number>} */
function readStamps() {
  try { return JSON.parse(localStorage.getItem(STAMPS_KEY) || 'null') || {}; } catch { return {}; }
}

/**
 * Take the account's language and theme off this device (sign-out, another account).
 * @param {boolean} [onlyUnclaimed] only those nobody's account claimed: left on the phone by
 *   whoever signed out on a version from before they were synced (firebase.js _claimChoices)
 */
export function clearAccountChoices(onlyUnclaimed = false) {
  const stamps = readStamps();
  const gone = ACCOUNT_CHOICE_KEYS.filter((k) => !onlyUnclaimed || stamps[k] === undefined);
  for (const k of gone) {
    localStorage.removeItem(k);
    if (k === 'app-locale') localStorage.removeItem('sf.locale'); // the copy i18n reads
    delete stamps[k];
  }
  if (localStorage.getItem(STAMPS_KEY) !== null) {
    if (Object.keys(stamps).length > 0) localStorage.setItem(STAMPS_KEY, JSON.stringify(stamps));
    else localStorage.removeItem(STAMPS_KEY);
  }
  if (gone.length > 0) window.dispatchEvent(new CustomEvent(ACCOUNT_CHOICES_EVENT));
}

/**
 * Wipe the user's IndexedDB Tier 1 stores (archived logs / CDL / patterns) so the
 * reset is complete across tiers. Best-effort + non-fatal: a wipe failure must
 * never block the local-key reset that already succeeded. Resolves the current
 * namespace DB (`andura_<uid>` post-auth, `andura_anonymous_<deviceId>` else) and
 * deletes it, then re-opens fresh on next access via the db.js singleton.
 *
 * @param {string|null} [ownerUid] whose database to wipe when that is no longer the
 *   signed-in user (logout signs out first; a switch already carries the new uid)
 * @returns {Promise<void>}
 */
export async function clearUserIndexedDB(ownerUid = null) {
  try {
    const dbModule = await import('../storage/db.js');
    if (ownerUid) {
      const archiveModule = await import('../react/lib/dexieMigration');
      await archiveModule.deleteArchiveDb(ownerUid);
      // This device's signed-out leftovers go with it.
      await dbModule.wipeUserDB(ownerUid);
      return;
    }
    const ns = dbModule.getNamespace();
    await dbModule.closeDb();
    if (typeof dbModule.wipeNamespace === 'function') {
      // Native (db.native.js, op-sqlite): drop the per-user SQLite file. Dexie has no
      // IndexedDB on Hermes, so the Dexie path left Tier 1 on the phone after a reset.
      await dbModule.wipeNamespace(ns);
    } else {
      const Dexie = (await import('dexie')).default;
      await Dexie.delete(`${dbModule.DB_NAME_PREFIX}_${ns}`);
    }
    // cycle-10: the overflow archive is a SEPARATE per-UID DB (AnduraArchive_<ns>) — wipe
    // it too, else A's archived sessions survive A's reset/logout/account-switch and leak
    // into the next user's GDPR export on a shared device (cross-UID leak + Art.17 residue).
    const archive = await import('../react/lib/dexieMigration');
    await archive.deleteArchiveDb();
  } catch {
    // IndexedDB unavailable / delete blocked — non-fatal; local keys still wiped.
  }
}

/**
 * Clear the user's Tier 2 (Firebase RTDB) synced data the local reset just wiped:
 * the flat `SYNC_KEYS` nodes AND the `users/{uid}/wv2/*` store-sync subtree
 * (aerobic + workout/progres/onboarding/nutrition/schedule/settings). Without
 * this, a logged-in reset leaves the cloud copy intact and the next boot MERGES
 * it back into local — old logs/pr-records/weights resurrect via `syncFromFirebase`
 * and the whole wv2 layer resurrects via `hydrateStoresFromCloud`, so "nu poate fi
 * anulata" would be a lie for synced users. The wv2 node list comes from the
 * storeSync `SYNCED_WV2_NODES` SSOT (NOT a hardcoded divergent list — a new
 * synced store flows in automatically). Per-key RTDB DELETE via `clearFirebaseKeys`
 * (vs a whole-tree DELETE) intentionally preserves any non-data subtree (fcmTokens,
 * notificationPrefs). Anonymous users have no `userPath` → `clearFirebaseKeys`
 * no-ops cleanly. RESET path ONLY — logout deliberately keeps cloud data for
 * re-login. Best-effort + non-fatal: a network failure must never block the local
 * reset that already succeeded — but it MUST be REPORTED, not swallowed: if the
 * cloud wipe fails the local copy is gone while the remote survives, so the next
 * boot's syncFromFirebase / hydrateStoresFromCloud RESURRECTS the data, breaking
 * the "nu poate fi anulata" promise. Caller surfaces `{ok:false}` to the user so
 * they can retry, instead of a silent data resurrection.
 *
 * @returns {Promise<{ ok: boolean, error?: unknown }>} ok=true wiped; ok=false failed.
 */
export async function clearUserCloudData() {
  // Nothing is pulled or sent until the delete is final: a pull in between would merge the old
  // data into the emptied phone, and a write already on its way can land after the delete.
  const suppressed = window._suppressFirebaseSync;
  window._suppressFirebaseSync = true;
  try {
    const fb = await import('../firebase.js');
    const { SYNCED_WV2_NODES } = await import('../react/lib/storeSync');
    const keys = [...fb.SYNC_KEYS, ...fb.LWW_CLOUD_NODES, ...SYNCED_WV2_NODES];
    let res = await fb.clearFirebaseKeys(keys);
    if (await fb.writesSettled()) res = await fb.clearFirebaseKeys(keys);
    // A swallowed per-key DELETE failure (fbRemove returns false on a 500/timeout
    // without throwing) must NOT pass as success — that is the silent cloud
    // resurrection. Report partial failure so the caller surfaces the retry toast.
    if (res && res.succeeded < res.total) {
      return { ok: false, error: `cloud delete incomplete: ${res.succeeded}/${res.total}` };
    }
    return { ok: true };
  } catch (error) {
    // Firebase module / network unavailable — non-fatal (never blocks the local
    // reset) but REPORTED so the caller can warn the user vs silent resurrection.
    return { ok: false, error };
  } finally {
    window._suppressFirebaseSync = suppressed;
  }
}

// ── H1 shared-device PII leak — logout wipe + account-switch guard ───────────
// EVIDENCE (VERDICT-CONSOLIDATED §Cluster 0 / SWEEP H1): Tier-0 localStorage has
// no per-UID namespacing, and logout cleared only auth tokens — so user B on the
// same device saw user A's logs/weight/body/pain, and the local-always-wins
// Firebase merge could push A's data up to B's cloud. Design intent is
// single-user-device, so the SAFE + lowest-blast-radius fix (vs full per-UID key
// prefixing of every write) is to WIPE the local user-data keys when a session
// ends (logout) AND when a DIFFERENT uid signs in (account switch), so the next
// user starts clean and A's data cannot leak into / contaminate B's cloud.

/**
 * LOGOUT wipe — clears the local user-data keys + IndexedDB Tier 1 so the next
 * person on this shared device starts clean. Mirrors the reset wipe but is
 * cloud-SAFE on purpose: it does NOT touch Firebase, because the user is only
 * signing out (their cloud backup must survive for re-login). The auth tokens
 * themselves are cleared separately by `auth.signOut()`. Also drops the
 * data-owner marker so a fresh login re-establishes ownership cleanly.
 *
 * @returns {Promise<void>}
 */
export async function wipeUserDataOnLogout() {
  clearUserDataKeys();
  clearAccountChoices();
  let owner = null;
  try {
    owner = localStorage.getItem(DATA_OWNER_UID_KEY);
    localStorage.removeItem(DATA_OWNER_UID_KEY);
  } catch { /* non-fatal */ }
  await clearUserIndexedDB(owner);
}

/**
 * ACCOUNT-SWITCH guard — call on every post-auth sync, BEFORE the Firebase
 * restore/push (so a different user's stale local data can't be merged up to the
 * new uid's cloud). Compares the authenticated `currentUid` against the persisted
 * data-owner marker:
 *
 *   - no marker yet (first login on this device) → record ownership, no wipe.
 *   - marker === currentUid (same user reload / returning boot) → no-op, keep
 *     the user's own data intact.
 *   - marker !== currentUid (a DIFFERENT account authenticated without a logout
 *     in between, e.g. user B opened a magic link on user A's still-authed
 *     browser) → wipe local user-data + IndexedDB (NOT cloud — A's backup stays),
 *     then record the new owner so B starts clean.
 *
 * Anonymous / skip-auth (no `currentUid`) → no-op (nothing to own).
 *
 * @param {string|null|undefined} currentUid
 * @returns {Promise<boolean>} true if a wipe fired (account switch detected)
 */
export async function enforceDataOwner(currentUid) {
  if (!currentUid) return false; // anonymous / skip-auth — nothing to own
  let prevOwner = null;
  try { prevOwner = localStorage.getItem(DATA_OWNER_UID_KEY); } catch { /* treat as absent */ }
  if (prevOwner === currentUid) return false; // same user — keep their data
  const isSwitch = prevOwner !== null && prevOwner !== currentUid;
  if (isSwitch) clearUserDataKeys();
  clearAccountChoices(!isSwitch);
  // Record ownership now, in the same tick the uid was read: after the awaited wipe the
  // user may have signed out again.
  try { localStorage.setItem(DATA_OWNER_UID_KEY, currentUid); } catch { /* non-fatal */ }
  if (isSwitch) {
    // Different account on this device without a logout — purge the prior user's
    // local data so it cannot leak to B or contaminate B's cloud on the merge.
    await clearUserIndexedDB(prevOwner);
  }
  return isSwitch;
}
