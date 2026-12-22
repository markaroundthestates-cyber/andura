// §56.5.2 soft-delete — accountDeletion marker helpers (mark / read / clear /
// hard-delete). Pure unit coverage with firebase.js + auth.js mocked.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  markAccountForDeletion,
  readDeletionMarker,
  clearDeletionMarker,
  hardDeleteCloudUser,
  DELETION_GRACE_MS,
  DELETION_MARKER_FIELD,
} from '../../lib/accountDeletion';

const fbGetUserChild = vi.fn();
const fbPatchUserChild = vi.fn();
const buildAuthUrl = vi.fn(async (p: string) => `https://rtdb.test/${p}.json?auth=tok`);
const getAuthState = vi.fn();

vi.mock('../../../firebase.js', () => ({
  fbGetUserChild: (...a: never[]) => fbGetUserChild(...a),
  fbPatchUserChild: (...a: never[]) => fbPatchUserChild(...a),
  buildAuthUrl: (p: string) => buildAuthUrl(p),
  FIREBASE_FETCH_TIMEOUT_MS: 15000,
}));
vi.mock('../../../auth.js', () => ({
  getAuthState: () => getAuthState(),
  FIREBASE_API_KEY: 'web-key',
}));
vi.mock('../../../util/logger.js', () => ({
  logger: { warn: vi.fn(), debug: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  fbPatchUserChild.mockResolvedValue(true);
  getAuthState.mockReturnValue({ uid: 'u1', idToken: 't', expiry: Date.now() + 3_600_000 });
});

describe('markAccountForDeletion', () => {
  it('PATCHes account/deletionRequestedAt with the given epoch ms', async () => {
    const ok = await markAccountForDeletion(123456);
    expect(ok).toBe(true);
    expect(fbPatchUserChild).toHaveBeenCalledWith('account', { [DELETION_MARKER_FIELD]: 123456 });
  });

  it('returns false when the PATCH fails (caller still proceeds locally)', async () => {
    fbPatchUserChild.mockResolvedValue(false);
    expect(await markAccountForDeletion()).toBe(false);
  });
});

describe('readDeletionMarker', () => {
  it('returns null when the account node is absent', async () => {
    fbGetUserChild.mockResolvedValue(null);
    expect(await readDeletionMarker()).toBeNull();
  });

  it('returns null when the field is missing/malformed', async () => {
    fbGetUserChild.mockResolvedValue({ somethingElse: 1 });
    expect(await readDeletionMarker()).toBeNull();
    fbGetUserChild.mockResolvedValue({ [DELETION_MARKER_FIELD]: 'not-a-number' });
    expect(await readDeletionMarker()).toBeNull();
    fbGetUserChild.mockResolvedValue({ [DELETION_MARKER_FIELD]: 0 });
    expect(await readDeletionMarker()).toBeNull();
  });

  it('returns a non-expired marker within the 30-day window', async () => {
    const now = 1_000_000_000_000;
    const requestedAt = now - DELETION_GRACE_MS + 1000; // 1s short of 30d
    fbGetUserChild.mockResolvedValue({ [DELETION_MARKER_FIELD]: requestedAt });
    const m = await readDeletionMarker(now);
    expect(m).toEqual({ requestedAt, expired: false });
  });

  it('flags expired once the 30-day window has elapsed', async () => {
    const now = 1_000_000_000_000;
    const requestedAt = now - DELETION_GRACE_MS - 1; // just past 30d
    fbGetUserChild.mockResolvedValue({ [DELETION_MARKER_FIELD]: requestedAt });
    const m = await readDeletionMarker(now);
    expect(m).toEqual({ requestedAt, expired: true });
  });
});

describe('clearDeletionMarker', () => {
  it('PATCHes the field to null (Restore)', async () => {
    const ok = await clearDeletionMarker();
    expect(ok).toBe(true);
    expect(fbPatchUserChild).toHaveBeenCalledWith('account', { [DELETION_MARKER_FIELD]: null });
  });
});

describe('hardDeleteCloudUser', () => {
  it('DELETEs the whole users/{uid} node when authenticated', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const ok = await hardDeleteCloudUser();
    expect(ok).toBe(true);
    expect(buildAuthUrl).toHaveBeenCalledWith('users/u1');
    // audit 2026-06-10: the DELETE now carries AbortSignal.timeout(15000) (never
    // hang the UI). Assert method + the timeout signal's presence.
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://rtdb.test/users/u1.json?auth=tok',
      expect.objectContaining({ method: 'DELETE', signal: expect.any(AbortSignal) }),
    );
  });

  it('returns false when unauthenticated (no uid)', async () => {
    getAuthState.mockReturnValue(null);
    expect(await hardDeleteCloudUser()).toBe(false);
  });
  it('also clears the live session and the inbox, and deletes the sign-in: no marker is left for the purge', async () => {
    const calls: Array<[string, string]> = [];
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([init?.method ?? 'GET', url]);
      if (url.includes('partnerInbox') && (init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ m1: {}, m2: {} }), { status: 200 });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    expect(await hardDeleteCloudUser()).toBe(true);
    expect(calls).toContainEqual(['DELETE', 'https://rtdb.test/liveSessions/u1.json?auth=tok']);
    expect(calls).toContainEqual(['PATCH', 'https://rtdb.test/partnerInbox/u1.json?auth=tok']);
    expect(calls).toContainEqual(['POST', 'https://identitytoolkit.googleapis.com/v1/accounts:delete?key=web-key']);
  });

  it('reads the friends before the node goes, then tells each of them, and clears the requests to me', async () => {
    const idToken = `h.${btoa(JSON.stringify({ email: 'Eu@test.ro' }))}.s`;
    getAuthState.mockReturnValue({ uid: 'u1', idToken, expiry: Date.now() + 3_600_000 });
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url.replace('https://rtdb.test/', '').replace(/\.json.*/, '')}`);
      const data = method !== 'GET' ? {} : url.includes('/partners') ? { f1: { name: 'A' }, f2: { name: 'B' } } : url.includes('friendRequests') ? { x9: { name: 'X', ts: 1 } } : null;
      return new Response(JSON.stringify(data), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await hardDeleteCloudUser()).toBe(true);
    expect(calls.indexOf('GET users/u1/partners')).toBeLessThan(calls.indexOf('DELETE users/u1'));
    for (const f of ['f1', 'f2']) {
      expect(calls.some((c) => c.startsWith(`PUT partnerInbox/${f}/u_u1_`))).toBe(true);
      expect(calls).toContain(`DELETE liveSessions/${f}/beats/u1`);
    }
    expect(calls).toContain('DELETE friendRequests/eu@test,ro/x9');
    expect(calls[calls.length - 1]).toContain('accounts:delete'); // the sign-in last: the rest needs it
  });

  it('a failed node delete keeps the sign-in (the user can retry)', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 500 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    expect(await hardDeleteCloudUser()).toBe(false);
    expect(fetchSpy.mock.calls.map((c) => (c as unknown as [string, RequestInit])[1].method ?? 'GET')).toEqual(['GET', 'GET', 'DELETE']);
  });
});
