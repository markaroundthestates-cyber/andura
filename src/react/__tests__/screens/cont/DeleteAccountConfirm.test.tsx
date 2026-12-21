// D047 RIP-OUT — DeleteAccountConfirm drill-down tests.
// §56.5.2 soft-delete (30-day grace) — the confirm screen now writes a cloud
// deletion MARKER + wipes LOCAL (Tier 0 + Tier 1) + signs out. The cloud node
// is RETAINED for the 30-day restore window (the immediate full purge moved to
// RestoreAccount's "Delete now"). These specs assert: local wipe, marker write
// fired with a still-valid token (before sign-out), sync suppression, copy.

import type { JSX } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { DeleteAccountConfirm } from '../../../routes/screens/cont/DeleteAccountConfirm';
import { wipeUserDB } from '../../../../storage/db.js';
import { markAccountForDeletion, readDeletionMarker } from '../../../lib/accountDeletion';
import { disableDesktopFeed } from '../../../lib/desktopFeed';
import { withdrawShared } from '../../../lib/partner';
import { useAerobicStore } from '../../../stores/aerobicStore';
import { useCoachStore } from '../../../stores/coachStore';
import { useProgresStore } from '../../../stores/progresStore';

// Wave E4 i18n locale pin — these specs were written against RO copy;
// force RO locale so existing assertions keep their semantics. EN coverage
// is verified separately by src/i18n/__tests__/i18nNoRoLeak.test.tsx.
import { beforeEach as __i18nBeforeEach } from 'vitest';
import { setLocale as __setLocale, _resetI18nCache as __resetI18n } from '../../../../i18n/index.js';
__i18nBeforeEach(() => { try { localStorage.removeItem('sf.locale'); } catch {} __resetI18n(); __setLocale('ro'); });


const isFreshSpy = vi.fn(() => true);

// The auth mocks are backed by REAL localStorage so the sync-vs-async
// token-clear ordering is genuinely exercised. `signOut` removes the real auth
// keys, `getAuthState` reads them — so a test can prove the marker write fired
// BEFORE the tokens were cleared.
const AUTH_KEYS = {
  uid: 'firebase-uid',
  idToken: 'firebase-id-token',
  refreshToken: 'firebase-refresh-token',
  expiry: 'firebase-id-token-expiry',
} as const;

vi.mock('../../../../auth.js', () => ({
  isAuthFresh: () => isFreshSpy(),
  signOut: vi.fn(() => {
    localStorage.removeItem(AUTH_KEYS.idToken);
    localStorage.removeItem(AUTH_KEYS.uid);
    localStorage.removeItem(AUTH_KEYS.refreshToken);
    localStorage.removeItem(AUTH_KEYS.expiry);
  }),
  getAuthState: vi.fn(() => {
    const uid = localStorage.getItem(AUTH_KEYS.uid);
    const idToken = localStorage.getItem(AUTH_KEYS.idToken);
    if (!uid || !idToken) return null;
    return { uid, idToken, expiry: Number(localStorage.getItem(AUTH_KEYS.expiry)) || 0 };
  }),
  getIdToken: vi.fn(async () => localStorage.getItem(AUTH_KEYS.idToken)),
}));

// §56.5.2 — the marker write is the cloud-side op now (was the RTDB DELETE).
// Mock it as an ordering probe: it runs inside the awaited block before sign-out.
vi.mock('../../../lib/accountDeletion', () => ({
  markAccountForDeletion: vi.fn(async () => true),
  readDeletionMarker: vi.fn(async () => null),
}));

vi.mock('../../../lib/desktopFeed', () => ({
  disableDesktopFeed: vi.fn(async () => true),
}));

vi.mock('../../../lib/partner', () => ({ withdrawShared: vi.fn(async () => {}) }));

// wipeUserDB — Tier 1 IDB wipe (LOCAL device data). Still wiped on soft-delete.
// Doubles as an ordering probe: it runs inside the awaited block before signOut.
vi.mock('../../../../storage/db.js', () => ({
  wipeUserDB: vi.fn(async () => {}),
}));

function LocationProbe(): JSX.Element {
  const loc = useLocation();
  return <div data-testid="probe" data-pathname={loc.pathname} />;
}

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/app/cont/delete-account-confirm']}>
      <Routes>
        <Route path="/app/cont/delete-account-confirm" element={<DeleteAccountConfirm />} />
        <Route path="/app/cont/settings-danger" element={<LocationProbe />} />
        <Route path="/auth" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear(); __resetI18n(); __setLocale("ro");
  isFreshSpy.mockReturnValue(true);
  vi.mocked(markAccountForDeletion).mockReset();
  vi.mocked(markAccountForDeletion).mockResolvedValue(true);
  vi.mocked(readDeletionMarker).mockReset();
  vi.mocked(readDeletionMarker).mockResolvedValue(null);
  vi.mocked(disableDesktopFeed).mockReset();
  vi.mocked(disableDesktopFeed).mockResolvedValue(true);
  vi.mocked(wipeUserDB).mockReset();
  vi.mocked(wipeUserDB).mockResolvedValue({ deleted: true, dbName: 'andura_user_test' });
  // RE-S-02 — clear the cross-test Firebase-sync suppression window flag.
  delete (window as { _suppressFirebaseSync?: boolean })._suppressFirebaseSync;
});

describe('DeleteAccountConfirm — D047 drill-down', () => {
  it('takes back requests and live traces while still signed in and before the phone forgets them', async () => {
    localStorage.setItem(AUTH_KEYS.uid, 'u1');
    localStorage.setItem(AUTH_KEYS.idToken, 'tok');
    localStorage.setItem('wv2-partner-asked', '["x@y.ro"]');
    let seen: unknown = null;
    vi.mocked(withdrawShared).mockImplementationOnce(async () => {
      seen = [localStorage.getItem(AUTH_KEYS.idToken), localStorage.getItem('wv2-partner-asked')];
    });
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth'));
    expect(seen).toEqual(['tok', '["x@y.ro"]']);
  });

  it('renders heading "Sterge contul"', () => {
    renderScreen();
    expect(screen.getByRole('heading', { name: /Sterge contul/i, level: 1 })).toBeInTheDocument();
  });

  it('renders Atentie + 30-day grace recoverable copy', () => {
    renderScreen();
    expect(screen.getByRole('heading', { name: /Atentie/i, level: 2 })).toBeInTheDocument();
    expect(screen.getByText(/sterse imediat si esti deconectat/i)).toBeInTheDocument();
    expect(screen.getByText(/30 de zile/i)).toBeInTheDocument();
  });

  it('confirm cu auth fresh wipes Tier 0 wv2-* + navigates /auth', async () => {
    localStorage.setItem('wv2-workout-store', 'data');
    localStorage.setItem('wv2-onboarding-store', 'data');
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });
    expect(localStorage.getItem('wv2-workout-store')).toBeNull();
    expect(localStorage.getItem('wv2-onboarding-store')).toBeNull();
  });

  it('S-01 — confirm wipes unprefixed legacy keys (zero PII residue on device)', async () => {
    const legacyKeys = [
      'logs', 'weights', 'coach-decisions', 'pr-records', 'pain-cdl',
      'cdl-patterns', 'applied-patterns', 'readiness', 'device-id',
      'onboarding-done', 'tombstones', 'session-burns', 'step-streaks',
    ];
    legacyKeys.forEach((k) => localStorage.setItem(k, 'legacy-value'));
    localStorage.setItem('wv2-settings-store', 'data');
    localStorage.setItem('wv2-workout-store', 'data');
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });
    legacyKeys.forEach((k) => expect(localStorage.getItem(k)).toBeNull());
    expect(localStorage.getItem('wv2-settings-store')).toBeNull();
    expect(localStorage.getItem('wv2-workout-store')).toBeNull();
    const residual = Object.keys(localStorage).filter(
      (k) => k !== 'wv2-app-store' && k !== '__suppressFirebaseSyncUntil'
    );
    expect(residual).toEqual([]);
  });

  it('XCUT-2 — confirm resets aerobicStore + coachStore in memory', async () => {
    useAerobicStore.setState({ sessions: [{ date: '2026-05-30', type: 'step', minutes: 35, kcal: 240, ts: 9 }], lastDuration: 35 });
    useCoachStore.setState({ reactivateDismissed: true, persona: 'marius' });
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });
    expect(useAerobicStore.getState().sessions).toEqual([]);
    expect(useCoachStore.getState().reactivateDismissed).toBe(false);
    expect(useCoachStore.getState().persona).toBe('gigica');
  });

  // GDPR (cycle-7) — the inline wipe used to OMIT useProgresStore, so deleted
  // weight/body history survived in memory and resurrected on a same-uid SPA
  // re-login (mergeArrayUnion → PATCH back). The wipe now routes through the
  // shared resetInMemoryStores() which includes progres.
  it('GDPR — confirm wipes useProgresStore (weightLog/bodyData/targetObiectiv) in memory', async () => {
    useProgresStore.setState({
      weightLog: [{ kg: 82, date: '2026-06-01', ts: 1 }],
      bodyData: [{ waist: 90, ts: 2 } as never],
      targetObiectiv: { weightKg: 78, month: '2026-09' },
    });
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });
    expect(useProgresStore.getState().weightLog).toEqual([]);
    expect(useProgresStore.getState().bodyData).toEqual([]);
    expect(useProgresStore.getState().targetObiectiv).toEqual({ weightKg: null, month: null });
  });

  it('A016 — confirm cu auth NU fresh forces re-auth redirect', () => {
    isFreshSpy.mockReturnValue(false);
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
  });

  it('cancel navigates back settings-danger', () => {
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-cancel'));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/cont/settings-danger');
  });

  it('back arrow navigates settings-danger', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: /Inapoi/i }));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/cont/settings-danger');
  });

  it('no diacritics in UI text', () => {
    const { container } = renderScreen();
    expect(/[ăâîșțĂÂÎȘȚ]/.test(container.textContent ?? '')).toBe(false);
  });
});

// ── §56.5.2 soft-delete — marker write + ordering + cloud RETENTION ──────────
// The deletion MARKER write (markAccountForDeletion) + Tier 1 IDB wipe MUST run
// while the session is still valid — i.e. BEFORE sign-out clears the tokens.
// The cloud `users/{uid}` node is NOT deleted here (retained for restore).
describe('DeleteAccountConfirm — soft-delete marker write', () => {
  function seedAuth() {
    localStorage.setItem(AUTH_KEYS.uid, 'uid-cloud-99');
    localStorage.setItem(AUTH_KEYS.idToken, 'valid-id-token');
    localStorage.setItem(AUTH_KEYS.refreshToken, 'rt');
    localStorage.setItem(AUTH_KEYS.expiry, String(Date.now() + 3_600_000));
  }

  it('writes the deletion marker while the session token is still valid (before signOut)', async () => {
    seedAuth();
    let tokenAtMark: string | null = null;
    let uidAtMark: string | null = null;
    vi.mocked(markAccountForDeletion).mockImplementation(async () => {
      tokenAtMark = localStorage.getItem(AUTH_KEYS.idToken);
      uidAtMark = localStorage.getItem(AUTH_KEYS.uid);
      return true;
    });

    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));

    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });

    // CRIT — the marker write ran with a live session (token+uid present). This
    // is exactly what feeds getIdToken() inside fbPatchUserChild for the PATCH.
    expect(markAccountForDeletion).toHaveBeenCalled();
    expect(tokenAtMark).toBe('valid-id-token');
    expect(uidAtMark).toBe('uid-cloud-99');
    // Tier 1 IDB (local device data) also wiped with the live uid.
    expect(wipeUserDB).toHaveBeenCalledWith('uid-cloud-99');
    // Only AFTER the cloud op completes are the tokens cleared.
    expect(localStorage.getItem(AUTH_KEYS.idToken)).toBeNull();
    expect(localStorage.getItem(AUTH_KEYS.uid)).toBeNull();
  });

  it('awaits the marker write to completion before sign-out (no concurrent clear)', async () => {
    seedAuth();
    const markGate: { resolve: (() => void) | null } = { resolve: null };
    vi.mocked(markAccountForDeletion).mockImplementation(
      () => new Promise<boolean>((resolve) => { markGate.resolve = () => resolve(true); })
    );

    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));

    await waitFor(() => { expect(markGate.resolve).not.toBeNull(); });
    expect(localStorage.getItem(AUTH_KEYS.idToken)).toBe('valid-id-token');
    expect(screen.queryByTestId('probe')).toBeNull(); // still on delete screen

    markGate.resolve?.();
    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });
    expect(localStorage.getItem(AUTH_KEYS.idToken)).toBeNull();
  });

  it('a hanging marker write does not trap the user — retry error, NO wipe (it may never land)', async () => {
    seedAuth();
    vi.useFakeTimers();
    vi.mocked(markAccountForDeletion).mockImplementation(
      () => new Promise<boolean>(() => {})
    );

    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));

    // Advance past the REMOTE_MARK_TIMEOUT_MS (8s) fallback.
    await vi.advanceTimersByTimeAsync(8001);
    vi.useRealTimers();

    await waitFor(() => {
      expect(screen.getByTestId('delete-confirm-error')).toBeInTheDocument();
    });
    // The grace purge only deletes marked accounts, so an unconfirmed marker
    // must leave the user authed with their data (they can retry).
    expect(screen.queryByTestId('probe')).toBeNull();
    expect(localStorage.getItem(AUTH_KEYS.idToken)).toBe('valid-id-token');
    expect(wipeUserDB).not.toHaveBeenCalled();
  });
});

// ── FIX 4 — marker WRITE failure must surface a retry error (not a silent no-op) ──
// handleConfirm awaited markAccountForDeletion() but ignored its return; on a
// resolved false (offline / 5xx / expired token) NO marker landed in the cloud yet
// the flow still wiped local + presented "deleted" → the cloud data resurrected on
// re-login. The fix: a resolved false aborts the wipe + shows a retry error.
describe('DeleteAccountConfirm — marker write failure surfaces a retry error', () => {
  function seedAuth() {
    localStorage.setItem(AUTH_KEYS.uid, 'uid-fail-1');
    localStorage.setItem(AUTH_KEYS.idToken, 'tok-fail');
    localStorage.setItem(AUTH_KEYS.refreshToken, 'rt');
    localStorage.setItem(AUTH_KEYS.expiry, String(Date.now() + 3_600_000));
  }

  it('marker write returns false → error shown, NO local wipe, stays on the delete screen', async () => {
    seedAuth();
    localStorage.setItem('wv2-workout-store', 'data'); // must NOT be wiped
    vi.mocked(markAccountForDeletion).mockResolvedValue(false);

    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));

    await waitFor(() => {
      expect(screen.getByTestId('delete-confirm-error')).toBeInTheDocument();
    });
    // Did NOT navigate away (no "deleted" outcome).
    expect(screen.queryByTestId('probe')).toBeNull();
    // Local data intact + session still authed (the user can retry).
    expect(localStorage.getItem('wv2-workout-store')).toBe('data');
    expect(localStorage.getItem(AUTH_KEYS.idToken)).toBe('tok-fail');
    // The Tier 1 IDB wipe never fired (nothing landed in the cloud).
    expect(wipeUserDB).not.toHaveBeenCalled();
  });

  it('marker write returns true → normal delete proceeds (wipe + navigate /auth)', async () => {
    seedAuth();
    localStorage.setItem('wv2-workout-store', 'data');
    vi.mocked(markAccountForDeletion).mockResolvedValue(true);

    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));

    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });
    expect(screen.queryByTestId('delete-confirm-error')).toBeNull();
    expect(localStorage.getItem('wv2-workout-store')).toBeNull();
    expect(wipeUserDB).toHaveBeenCalledWith('uid-fail-1');
  });
});

// ── Codex fix-review 12-16 auth #5 / #6 ──────────────────────────────────────
describe('DeleteAccountConfirm — feed take-down and a slow marker', () => {
  function seedAuth() {
    localStorage.setItem(AUTH_KEYS.uid, 'kQ7vR2xYp9MzT4bN8cWd3LfH1sA6');
    localStorage.setItem(AUTH_KEYS.idToken, 'tok-slow');
    localStorage.setItem(AUTH_KEYS.refreshToken, 'rt');
    localStorage.setItem(AUTH_KEYS.expiry, String(Date.now() + 3_600_000));
  }

  it('the desktop feed not taken down → retry error, NO wipe (it is public by URL)', async () => {
    seedAuth();
    localStorage.setItem('wv2-workout-store', 'data');
    vi.mocked(disableDesktopFeed).mockResolvedValue(false);
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('delete-confirm-error')).toBeInTheDocument());
    expect(screen.queryByTestId('probe')).toBeNull();
    expect(localStorage.getItem('wv2-workout-store')).toBe('data');
    expect(wipeUserDB).not.toHaveBeenCalled();
  });

  it('the marker PATCH outlives the 8 s race but landed → re-read finds it, the delete goes on', async () => {
    seedAuth();
    vi.useFakeTimers();
    vi.mocked(markAccountForDeletion).mockImplementation(() => new Promise<boolean>(() => {}));
    vi.mocked(readDeletionMarker).mockResolvedValue({ requestedAt: Date.now(), expired: false });
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));
    await vi.advanceTimersByTimeAsync(8001);
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth'));
    expect(readDeletionMarker).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('delete-confirm-error')).toBeNull();
    expect(wipeUserDB).toHaveBeenCalledWith('kQ7vR2xYp9MzT4bN8cWd3LfH1sA6');
  });
});

// ── RE-S-02 (MED) — delete path sets the Firebase sync-suppression guards ─────
describe('DeleteAccountConfirm — RE-S-02 sync suppression', () => {
  function seedAuth() {
    localStorage.setItem('firebase-uid', 'uid-supp-7');
    localStorage.setItem('firebase-id-token', 'tok');
    localStorage.setItem('firebase-id-token-expiry', String(Date.now() + 3_600_000));
  }

  it('sets _suppressFirebaseSync + __suppressFirebaseSyncUntil (future) on confirm', async () => {
    seedAuth();
    renderScreen();
    fireEvent.click(screen.getByTestId('delete-confirm-accept'));

    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
    });

    expect((window as { _suppressFirebaseSync?: boolean })._suppressFirebaseSync).toBe(true);
    const until = Number(localStorage.getItem('__suppressFirebaseSyncUntil'));
    expect(until).toBeGreaterThan(Date.now());
  });
});
