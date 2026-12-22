// A2 H-1 audit fix — authoritative reset key-clearing tests.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearUserDataKeys,
  RESET_LEGACY_KEYS,
  wipeUserDataOnLogout,
  enforceDataOwner,
  DATA_OWNER_UID_KEY,
} from '../dataReset.js';
import { PRESERVE_ON_RESET_KEYS } from '../dataRegistry.js';

beforeEach(() => {
  localStorage.clear();
});

describe('clearUserDataKeys', () => {
  it('clears all wv2-* Zustand store keys', () => {
    localStorage.setItem('wv2-workout-store', 'x');
    localStorage.setItem('wv2-nutrition-store', 'x');
    localStorage.setItem('wv2-progres-store', 'x');
    clearUserDataKeys();
    expect(localStorage.getItem('wv2-workout-store')).toBeNull();
    expect(localStorage.getItem('wv2-nutrition-store')).toBeNull();
    expect(localStorage.getItem('wv2-progres-store')).toBeNull();
  });

  it('clears ALL unprefixed engine data keys (the A2 H-1 root cause)', () => {
    for (const key of RESET_LEGACY_KEYS) {
      localStorage.setItem(key, JSON.stringify({ v: 1 }));
    }
    clearUserDataKeys();
    for (const key of RESET_LEGACY_KEYS) {
      expect(localStorage.getItem(key)).toBeNull();
    }
  });

  it('clears dynamic-prefix runtime keys (aa-cooldown-*, ex-extra-sets-*, ...)', () => {
    localStorage.setItem('aa-cooldown-Bench', '1');
    localStorage.setItem('ex-extra-sets-Squat', '2');
    localStorage.setItem('muscle-extra-chest', '3');
    localStorage.setItem('backup-2026', 'snapshot');
    clearUserDataKeys();
    expect(localStorage.getItem('aa-cooldown-Bench')).toBeNull();
    expect(localStorage.getItem('ex-extra-sets-Squat')).toBeNull();
    expect(localStorage.getItem('muscle-extra-chest')).toBeNull();
    expect(localStorage.getItem('backup-2026')).toBeNull();
  });

  it('PRESERVES account session (firebase-* tokens) so user stays logged in', () => {
    localStorage.setItem('firebase-id-token', 'tok');
    localStorage.setItem('firebase-uid', 'uid');
    localStorage.setItem('firebase-refresh-token', 'rtok');
    localStorage.setItem('firebase-id-token-expiry', '999');
    localStorage.setItem('logs', 'data');
    clearUserDataKeys();
    expect(localStorage.getItem('firebase-id-token')).toBe('tok');
    expect(localStorage.getItem('firebase-uid')).toBe('uid');
    expect(localStorage.getItem('firebase-refresh-token')).toBe('rtok');
    expect(localStorage.getItem('firebase-id-token-expiry')).toBe('999');
    expect(localStorage.getItem('logs')).toBeNull();
  });

  it('PRESERVES device identity + UI prefs (PRESERVE_ON_RESET_KEYS)', () => {
    for (const key of PRESERVE_ON_RESET_KEYS) {
      localStorage.setItem(key, 'keep');
    }
    localStorage.setItem('coach-decisions', 'wipe-me');
    clearUserDataKeys();
    for (const key of PRESERVE_ON_RESET_KEYS) {
      expect(localStorage.getItem(key)).toBe('keep');
    }
    expect(localStorage.getItem('coach-decisions')).toBeNull();
  });

  it('returns the count of keys removed', () => {
    localStorage.setItem('wv2-workout-store', 'x');
    localStorage.setItem('logs', 'x');
    localStorage.setItem('device-id', 'keep'); // preserved, not counted
    const removed = clearUserDataKeys();
    expect(removed).toBe(2);
  });

  it('PRESERVES the data-owner marker (H1 — same user not re-wiped next login)', () => {
    localStorage.setItem(DATA_OWNER_UID_KEY, 'uid-A');
    localStorage.setItem('logs', 'data');
    clearUserDataKeys();
    expect(localStorage.getItem(DATA_OWNER_UID_KEY)).toBe('uid-A');
    expect(localStorage.getItem('logs')).toBeNull();
  });

  // Audit 2026-06-07 (L-2): the debug-log buffer carries on-device interaction
  // PII and survived "Reseteaza toate datele" (wiped only on account-delete).
  // Reset must now clear it + its capture flag. Real keys: debugLog.ts LOG_KEY /
  // FLAG_KEY.
  it('clears the debug-log buffer + capture flag + collect gate (PII not left behind on reset)', () => {
    localStorage.setItem('andura-debug-log', JSON.stringify([{ t: 'tap', kg: 96 }]));
    localStorage.setItem('andura-debug', '1');
    localStorage.setItem('andura-behavior-collect', 'true'); // D107 collection gate
    clearUserDataKeys();
    expect(localStorage.getItem('andura-debug-log')).toBeNull();
    expect(localStorage.getItem('andura-debug')).toBeNull();
    expect(localStorage.getItem('andura-behavior-collect')).toBeNull();
  });

  // nof1 narration cross-user leak: the one-shot N-of-1 winner record
  // (`dp-nof1-narration`, written workoutStore.logic.ts, read+cleared by
  // PostSummary) matched no wipe set, so on a shared device it leaked from user A to
  // user B. Reset must clear it. Local-only (never cloud-synced).
  it('clears the one-shot nof1 narration record (cross-user leak on shared device)', () => {
    localStorage.setItem('dp-nof1-narration', JSON.stringify({ exercise: 'Barbell Bench Press', arm: 'volume', ts: 1 }));
    clearUserDataKeys();
    expect(localStorage.getItem('dp-nof1-narration')).toBeNull();
  });

  // session-bias cross-user leak: the per-user learned kg multipliers (dp.js
  // _recordSessionBias/_applySessionBias) matched no wipe set, so on a shared device
  // user A's learned loads could leak into user B's starting recommendations (4h TTL
  // bounded but real). Reset must clear it. Local-only (never cloud-synced).
  it('clears the learned session-bias kg multipliers (cross-user leak on shared device)', () => {
    localStorage.setItem('session-bias', JSON.stringify({ chest_compound: { kgFactor: 1.1, n: 3 }, ts: 1 }));
    clearUserDataKeys();
    expect(localStorage.getItem('session-bias')).toBeNull();
  });

  // Sent into the debug log at the next sign-in, so user A's app errors landed in user B's account.
  it('clears the app errors waiting to be logged (cross-user leak on shared device)', () => {
    localStorage.setItem('andura-crash-pending', JSON.stringify([{ t: 1, msg: 'TypeError: x', route: '/app/progres' }]));
    clearUserDataKeys();
    expect(localStorage.getItem('andura-crash-pending')).toBeNull();
  });

  // PDL-04: id-migration backups (`<key>-backup-pre-id-migration-<ts>`) carry a
  // full snapshot of the pre-migration user data and matched no reset prefix, so
  // "Reseteaza toate datele" left the wiped data alive inside the backup.
  it('clears id-migration backups (PDL-04 — wiped data must not survive in a backup)', () => {
    localStorage.setItem('dp-cal-factors-backup-pre-id-migration-123', JSON.stringify({ v: 1 }));
    localStorage.setItem('logs-backup-pre-id-migration-456', 'snapshot');
    clearUserDataKeys();
    expect(localStorage.getItem('dp-cal-factors-backup-pre-id-migration-123')).toBeNull();
    expect(localStorage.getItem('logs-backup-pre-id-migration-456')).toBeNull();
  });
});

// ── XCUT-1 reset cloud-clear — RESET must delete the wv2 cloud subtree ────────
// The store-sync wv2-* subtree (aerobic + workout/progres/onboarding/nutrition/
// schedule/settings) was added AFTER clearUserCloudData was built, so a logged-in
// reset deleted only the flat SYNC_KEYS and `hydrateStoresFromCloud` resurrected
// the rest on the next boot. clearUserCloudData must now DELETE the wv2 nodes too.
describe('clearUserCloudData — XCUT-1 wv2 subtree', () => {
  it('deletes the flat SYNC_KEYS AND the wv2 store-sync nodes', async () => {
    const clearFirebaseKeys = vi.fn(async () => {});
    vi.doMock('../../firebase.js', () => ({
      getUserPath: () => null, writesSettled: async () => false,
      clearFirebaseKeys,
      SYNC_KEYS: ['logs', 'weights'],
      LWW_CLOUD_NODES: ['_lww_phase-override'],
    }));
    // Re-import so the mocked firebase.js is the one the function resolves.
    vi.resetModules();
    const { clearUserCloudData: freshClear } = await import('../dataReset.js');
    const { SYNCED_WV2_NODES } = await import('../../react/lib/storeSync');

    await freshClear();

    expect(clearFirebaseKeys).toHaveBeenCalledTimes(1);
    const passedKeys = clearFirebaseKeys.mock.calls[0][0];
    // Flat keys preserved...
    expect(passedKeys).toEqual(expect.arrayContaining(['logs', 'weights']));
    // ...and EVERY wv2 node (incl. the new aerobic node) is deleted.
    for (const node of SYNCED_WV2_NODES) {
      expect(passedKeys).toContain(node);
    }
    expect(passedKeys).toContain('wv2/aerobic');
    // ...and the last-write-wins mirrors, else a stale setting resurrects.
    expect(passedKeys).toContain('_lww_phase-override');

    vi.doUnmock('../../firebase.js');
    vi.resetModules();
  });

  // Cloud-resurrection trust gap — clearUserCloudData must REPORT the outcome
  // instead of swallowing it. A silent cloud-wipe failure leaves the local copy
  // gone while the remote survives, so the next boot resurrects the data.
  it('returns {ok:true} when the cloud delete succeeds', async () => {
    const clearFirebaseKeys = vi.fn(async () => {});
    vi.doMock('../../firebase.js', () => ({ getUserPath: () => null, writesSettled: async () => false, clearFirebaseKeys, SYNC_KEYS: ['logs'], LWW_CLOUD_NODES: [] }));
    vi.resetModules();
    const { clearUserCloudData: freshClear } = await import('../dataReset.js');

    const result = await freshClear();

    expect(result).toEqual({ ok: true });
    vi.doUnmock('../../firebase.js');
    vi.resetModules();
  });

  it('returns {ok:false, error} when the cloud delete rejects (never throws)', async () => {
    const boom = new Error('network down');
    const clearFirebaseKeys = vi.fn(async () => { throw boom; });
    vi.doMock('../../firebase.js', () => ({ getUserPath: () => null, writesSettled: async () => false, clearFirebaseKeys, SYNC_KEYS: ['logs'], LWW_CLOUD_NODES: [] }));
    vi.resetModules();
    const { clearUserCloudData: freshClear } = await import('../dataReset.js');

    const result = await freshClear();

    expect(result.ok).toBe(false);
    expect(result.error).toBe(boom);
    vi.doUnmock('../../firebase.js');
    vi.resetModules();
  });

  // DELETE-failure path (the gap the old tests missed): clearFirebaseKeys does NOT
  // throw on a swallowed per-key fbRemove false — it reports {succeeded < total}.
  // A real 500/timeout must surface {ok:false} so the cloud copy doesn't resurrect.
  it('returns {ok:false} when some keys fail to delete (succeeded < total, no throw)', async () => {
    const clearFirebaseKeys = vi.fn(async (keys) => ({ succeeded: 1, total: keys.length }));
    vi.doMock('../../firebase.js', () => ({ getUserPath: () => null, writesSettled: async () => false, clearFirebaseKeys, SYNC_KEYS: ['logs', 'weights'], LWW_CLOUD_NODES: [] }));
    vi.resetModules();
    const { clearUserCloudData: freshClear } = await import('../dataReset.js');

    const result = await freshClear();

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/incomplete/);
    vi.doUnmock('../../firebase.js');
    vi.resetModules();
  });
});

// ── H1 shared-device PII leak — logout wipe ──────────────────────────────────
describe('wipeUserDataOnLogout', () => {
  it('clears local user-data keys (the shared-device leak vector)', async () => {
    localStorage.setItem('logs', 'a-data');
    localStorage.setItem('weights', JSON.stringify({ '2026-05-01': 80 }));
    localStorage.setItem('wv2-workout-store', 'x');
    await wipeUserDataOnLogout();
    expect(localStorage.getItem('logs')).toBeNull();
    expect(localStorage.getItem('weights')).toBeNull();
    expect(localStorage.getItem('wv2-workout-store')).toBeNull();
  });

  it('drops the data-owner marker (fresh login re-establishes ownership)', async () => {
    localStorage.setItem(DATA_OWNER_UID_KEY, 'uid-A');
    await wipeUserDataOnLogout();
    expect(localStorage.getItem(DATA_OWNER_UID_KEY)).toBeNull();
  });

  it('clears the nof1 narration record so it cannot leak to the next user', async () => {
    localStorage.setItem('dp-nof1-narration', JSON.stringify({ exercise: 'Squat', arm: 'intensity', ts: 1 }));
    await wipeUserDataOnLogout();
    expect(localStorage.getItem('dp-nof1-narration')).toBeNull();
  });

  it('is cloud-SAFE — preserves firebase-* tokens (signOut clears them separately)', async () => {
    // wipeUserDataOnLogout must NOT touch the cloud or the auth tokens; auth.signOut
    // owns the tokens. (Tokens preserved here; the component pairs this with signOut.)
    localStorage.setItem('firebase-refresh-token', 'rtok');
    localStorage.setItem('logs', 'data');
    await wipeUserDataOnLogout();
    expect(localStorage.getItem('firebase-refresh-token')).toBe('rtok');
    expect(localStorage.getItem('logs')).toBeNull();
  });
});

// ── H1 shared-device PII leak — account-switch guard ─────────────────────────
describe('enforceDataOwner', () => {
  it('first login (no marker) records ownership WITHOUT wiping existing data', async () => {
    localStorage.setItem('logs', 'fresh-user-data');
    const wiped = await enforceDataOwner('uid-A');
    expect(wiped).toBe(false);
    expect(localStorage.getItem(DATA_OWNER_UID_KEY)).toBe('uid-A');
    // First login must not wipe — the data already belongs to this (new) owner.
    expect(localStorage.getItem('logs')).toBe('fresh-user-data');
  });

  it('same user (marker === uid) is a no-op — keeps their own data', async () => {
    localStorage.setItem(DATA_OWNER_UID_KEY, 'uid-A');
    localStorage.setItem('logs', 'a-own-data');
    const wiped = await enforceDataOwner('uid-A');
    expect(wiped).toBe(false);
    expect(localStorage.getItem('logs')).toBe('a-own-data');
  });

  it('DIFFERENT uid (account switch w/o logout) wipes prior data + records new owner', async () => {
    localStorage.setItem(DATA_OWNER_UID_KEY, 'uid-A');
    localStorage.setItem('logs', 'a-secret-data');
    localStorage.setItem('weights', JSON.stringify({ '2026-05-01': 80 }));
    const wiped = await enforceDataOwner('uid-B');
    expect(wiped).toBe(true);
    // User A's data is gone before any cloud merge can push it to B's cloud.
    expect(localStorage.getItem('logs')).toBeNull();
    expect(localStorage.getItem('weights')).toBeNull();
    expect(localStorage.getItem(DATA_OWNER_UID_KEY)).toBe('uid-B');
  });

  it('anonymous / skip-auth (no uid) is a no-op (nothing to own)', async () => {
    localStorage.setItem('logs', 'anon-local-data');
    const wiped = await enforceDataOwner(null);
    expect(wiped).toBe(false);
    expect(localStorage.getItem('logs')).toBe('anon-local-data');
    expect(localStorage.getItem(DATA_OWNER_UID_KEY)).toBeNull();
  });
});
