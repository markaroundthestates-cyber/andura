// ══ AUTH CALLBACK TEST — Magic Link verifier coverage gap closure ═════════
// Per TEST_COVERAGE_GAP_INVESTIGATION chat 5 Top 5 priority gap #3.
// AuthCallback.tsx 99 LOC = 0% line coverage critical pentru Gigel/Maria 65
// Magic Link verify flow. Mount-on-route component cu 2 entry paths:
//   1. Magic Link via ?oobCode=&email= query (Firebase email link)
//   2. Google OAuth via #id_token= hash fragment (signInWithIdp REST)
// Plus error branches: missing params, verify_failed, google_verify_failed.
//
// Pattern: window.location stub (component reads window.location.search/hash
// direct, NU useLocation hook) + MemoryRouter + LocationSentinel pentru
// post-navigate verify. vi.mock auth.js pentru Firebase REST isolation.
// AUTH_STORAGE_KEYS real values preserved via importActual.

import type { JSX } from 'react';
import { StrictMode } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { AuthCallback } from '../../routes/screens/AuthCallback';
import { useAppStore } from '../../stores/appStore';
import { setLocale, _resetI18nCache } from '../../../i18n/index.js';

// ── Auth module mock ─────────────────────────────────────────────────────
// Preserve AUTH_STORAGE_KEYS real values (component reads them for
// localStorage.removeItem on verify-fail) via importActual partial mock.
vi.mock('../../../auth.js', async () => {
  const actual = await vi.importActual<typeof import('../../../auth.js')>(
    '../../../auth.js'
  );
  return {
    ...actual,
    verifyMagicLink: vi.fn(async () => ({ ok: true })),
    parseMagicLinkUrl: vi.fn((search: string) => {
      if (!search) return { oobCode: null, email: null };
      const q = search.startsWith('?') ? search.slice(1) : search;
      const params = new URLSearchParams(q);
      return { oobCode: params.get('oobCode'), email: params.get('email') };
    }),
    // Default: this browser requested the link (the email is never read from the URL).
    getPendingEmail: vi.fn(() => 'gigel@example.com'),
    signInWithGoogleIdToken: vi.fn(async () => ({ ok: true })),
  };
});

// ── Location sentinel — captures useLocation post-navigate ───────────────
function LocationSentinel(): JSX.Element {
  const loc = useLocation();
  return (
    <div
      data-testid="location-sentinel"
      data-pathname={loc.pathname}
      data-search={loc.search}
    />
  );
}

// ── window.location stub helper ──────────────────────────────────────────
// AuthCallback reads window.location.search + window.location.hash direct
// (NU via useLocation). jsdom default location = http://localhost/, search='',
// hash=''. Override via defineProperty for each test scenario.
function stubLocation(search: string, hash: string = ''): void {
  const url = new URL('http://localhost/auth-callback' + search + hash);
  Object.defineProperty(window, 'location', {
    value: {
      ...window.location,
      href: url.href,
      pathname: '/auth-callback',
      search: url.search,
      hash: url.hash,
    },
    configurable: true,
    writable: true,
  });
}

function renderCallback(): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={['/auth-callback']}>
      <Routes>
        <Route path="/auth-callback" element={<AuthCallback />} />
        <Route path="/auth" element={<LocationSentinel />} />
        <Route path="/app/antrenor" element={<LocationSentinel />} />
        <Route path="/app/cont/delete-account-confirm" element={<LocationSentinel />} />
        <Route path="/app/cont/restore-account" element={<LocationSentinel />} />
      </Routes>
    </MemoryRouter>
  );
}

const ORIGINAL_LOCATION = window.location;

beforeEach(() => {
  useAppStore.getState().setAuthenticated(false);
  localStorage.clear();
  try { sessionStorage.clear(); } catch { /* noop */ }
  useAppStore.setState({ pendingDeletionRestore: null });
  // Copy assertions below check the RO wording — pin RO locale so t() resolves
  // the authCallback.* keys to Romanian (default locale is EN post 2026-05-28).
  setLocale('ro');
  _resetI18nCache();
  setLocale('ro');
  // history.replaceState spy reset
  vi.spyOn(window.history, 'replaceState');
});

afterEach(() => {
  Object.defineProperty(window, 'location', {
    value: ORIGINAL_LOCATION,
    configurable: true,
    writable: true,
  });
  try { localStorage.removeItem('sf.locale'); } catch { /* noop */ }
  _resetI18nCache();
  vi.restoreAllMocks();
});

describe('AuthCallback — initial loading state render', () => {
  it('renders spinner + "Te conectam..." message la mount', () => {
    stubLocation('?oobCode=abc&email=test%40example.com');
    renderCallback();
    expect(screen.getByTestId('auth-callback')).toBeInTheDocument();
    expect(screen.getByText('Te conectam...')).toBeInTheDocument();
    expect(screen.getByText('Asteapta o secunda.')).toBeInTheDocument();
  });

  // U-16 — spinner se invarte in loading (animate-spin prezent).
  it('spinner has animate-spin in loading state', () => {
    stubLocation('?oobCode=abc&email=test%40example.com');
    renderCallback();
    expect(screen.getByTestId('auth-callback-spinner').className).toMatch(/animate-spin/);
  });

  // U-16 — status region role=status + aria-live anunta tranzitia la
  // screen reader (WCAG SC 4.1.3).
  it('status region has role=status + aria-live=polite', () => {
    stubLocation('?oobCode=abc&email=test%40example.com');
    renderCallback();
    const status = screen.getByRole('status');
    expect(status).toBeInTheDocument();
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Te conectam...');
  });
});

describe('AuthCallback — Magic Link success path', () => {
  it('verifyMagicLink ok -> setAuthenticated(true) + navigate /app/antrenor', async () => {
    stubLocation('?oobCode=valid-code&email=gigel%40example.com');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/antrenor'
      );
    });
    expect(useAppStore.getState().isAuthenticated).toBe(true);
  });

  it('Magic Link success -> history.replaceState strips oobCode (anti referrer leak)', async () => {
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');
    stubLocation(
      '?oobCode=valid-code&email=gigel%40example.com&mode=signIn&apiKey=AIza-x&continueUrl=http%3A%2F%2Flocalhost%2Fauth-callback'
    );
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/antrenor'
      );
    });
    // Parity cu Google path: URL cleaned to bare pathname (no oobCode/mode/apiKey).
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/auth-callback');
  });

  it('falls back la getPendingEmail() cand email lipseste din URL', async () => {
    const authModule = await import('../../../auth.js');
    vi.mocked(authModule.getPendingEmail).mockReturnValueOnce('maria65@example.com');
    stubLocation('?oobCode=valid-code');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/antrenor'
      );
    });
    expect(authModule.verifyMagicLink).toHaveBeenCalledWith(
      'maria65@example.com',
      'valid-code',
      expect.anything()
    );
  });
});

// FIX 6 — when the destructive-action gate forced a re-auth to RESUME a delete, the
// post-auth landing must return the user to the delete flow, not dead-end at home.
describe('AuthCallback — returns to the delete flow after a re-auth-for-delete', () => {
  it('postAuthReturn=delete-account-confirm -> lands on the delete confirm (not home)', async () => {
    sessionStorage.setItem('postAuthReturn', 'delete-account-confirm');
    stubLocation('?oobCode=valid-code&email=gigel%40example.com');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/cont/delete-account-confirm'
      );
    });
    // One-shot: the intent is consumed so a later normal sign-in lands at home.
    expect(sessionStorage.getItem('postAuthReturn')).toBeNull();
  });

  it('no return intent -> normal sign-in lands at the app home', async () => {
    stubLocation('?oobCode=valid-code&email=gigel%40example.com');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/antrenor'
      );
    });
  });

  it('a pending-deletion RESTORE takes precedence over the return intent', async () => {
    sessionStorage.setItem('postAuthReturn', 'delete-account-confirm');
    useAppStore.setState({ pendingDeletionRestore: { requestedAt: Date.now(), expired: false } });
    stubLocation('?oobCode=valid-code&email=gigel%40example.com');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/cont/restore-account'
      );
    });
    useAppStore.setState({ pendingDeletionRestore: null });
  });
});

describe('AuthCallback — Magic Link error paths', () => {
  it('the email in the URL is ignored — only this browser\'s own request counts (anti login-CSRF)', async () => {
    const authModule = await import('../../../auth.js');
    stubLocation('?oobCode=attacker-code&email=attacker%40example.com');
    renderCallback();
    await waitFor(() => expect(authModule.verifyMagicLink).toHaveBeenCalled());
    expect(authModule.verifyMagicLink).toHaveBeenCalledWith('gigel@example.com', 'attacker-code', expect.anything());
  });

  it('opened where it was not requested -> asks for the email, then signs in with it', async () => {
    const authModule = await import('../../../auth.js');
    vi.mocked(authModule.getPendingEmail).mockReturnValueOnce(null);
    vi.mocked(authModule.verifyMagicLink).mockClear();
    stubLocation('?oobCode=valid-code&email=attacker%40example.com');
    renderCallback();
    const input = await screen.findByTestId('auth-callback-email-input');
    expect(authModule.verifyMagicLink).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: ' maria65@example.com ' } });
    fireEvent.click(screen.getByTestId('auth-callback-email-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute('data-pathname', '/app/antrenor');
    });
    expect(authModule.verifyMagicLink).toHaveBeenCalledWith('maria65@example.com', 'valid-code', expect.anything());
  });

  it('missing oobCode + missing pendingEmail -> navigate /auth?error=missing_params', async () => {
    stubLocation('');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/auth'
      );
    });
    expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
      'data-search',
      '?error=missing_params'
    );
    expect(useAppStore.getState().isAuthenticated).toBe(false);
  });

  it('verifyMagicLink fail (expired token) -> navigate /auth?error=verify_failed', async () => {
    const authModule = await import('../../../auth.js');
    vi.mocked(authModule.verifyMagicLink).mockResolvedValueOnce({
      ok: false,
      error: 'EXPIRED_OOB_CODE',
    });
    stubLocation('?oobCode=expired-code&email=test%40example.com');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/auth'
      );
    });
    expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
      'data-search',
      '?error=EXPIRED_OOB_CODE'
    );
    expect(useAppStore.getState().isAuthenticated).toBe(false);
  });

  it('verifyMagicLink fail without error code -> default "verify_failed"', async () => {
    const authModule = await import('../../../auth.js');
    vi.mocked(authModule.verifyMagicLink).mockResolvedValueOnce({ ok: false });
    stubLocation('?oobCode=bad&email=test%40example.com');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-search',
        '?error=verify_failed'
      );
    });
  });

  it('verifyMagicLink fail clears pendingEmail (anti shared-device leak)', async () => {
    const authModule = await import('../../../auth.js');
    vi.mocked(authModule.verifyMagicLink).mockResolvedValueOnce({
      ok: false,
      error: 'INVALID_OOB_CODE',
    });
    // Seed localStorage pendingEmail (anti-leak target).
    localStorage.setItem('firebase-magic-link-email', 'leaked@example.com');
    localStorage.setItem(
      'firebase-magic-link-email-expiry',
      String(Date.now() + 60_000)
    );
    stubLocation('?oobCode=replay&email=test%40example.com');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/auth'
      );
    });
    expect(localStorage.getItem('firebase-magic-link-email')).toBeNull();
    expect(localStorage.getItem('firebase-magic-link-email-expiry')).toBeNull();
  });
});

describe('AuthCallback — Google OAuth path (§B005/D-2)', () => {
  it('id_token in hash + signInWithGoogleIdToken ok -> navigate /app/antrenor', async () => {
    stubLocation('', '#id_token=fake-jwt&access_token=at&expires_in=3600');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/antrenor'
      );
    });
    expect(useAppStore.getState().isAuthenticated).toBe(true);
  });

  it('Google OAuth success -> history.replaceState clears hash (anti referrer leak)', async () => {
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');
    stubLocation('', '#id_token=token&access_token=at');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-pathname',
        '/app/antrenor'
      );
    });
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/auth-callback');
  });

  it('signInWithGoogleIdToken fail -> navigate /auth?error=<code>', async () => {
    const authModule = await import('../../../auth.js');
    vi.mocked(authModule.signInWithGoogleIdToken).mockResolvedValueOnce({
      ok: false,
      error: 'google_token_invalid',
    });
    stubLocation('', '#id_token=bad-jwt');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-search',
        '?error=google_token_invalid'
      );
    });
    expect(useAppStore.getState().isAuthenticated).toBe(false);
  });

  it('signInWithGoogleIdToken fail without error code -> default "google_verify_failed"', async () => {
    const authModule = await import('../../../auth.js');
    vi.mocked(authModule.signInWithGoogleIdToken).mockResolvedValueOnce({ ok: false });
    stubLocation('', '#id_token=stale-jwt');
    renderCallback();
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute(
        'data-search',
        '?error=google_verify_failed'
      );
    });
  });
});

// Codex fix-review 12-16 auth #7 — StrictMode (dev) runs the effect twice; the nonce is
// single-use, so a second exchange of the same id_token fails while the first signed in.
describe('AuthCallback — Google under StrictMode', () => {
  it('the id_token is exchanged once and the user lands in the app', async () => {
    const authModule = await import('../../../auth.js');
    let calls = 0;
    vi.mocked(authModule.signInWithGoogleIdToken).mockImplementation(async () => {
      calls += 1;
      return calls === 1 ? { ok: true } : { ok: false, error: 'google_nonce_mismatch' };
    });
    stubLocation('', '#id_token=eyJhbGciOiJSUzI1NiJ9.eyJub25jZSI6Im4xIn0.sig');
    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/auth-callback']}>
          <Routes>
            <Route path="/auth-callback" element={<AuthCallback />} />
            <Route path="/auth" element={<LocationSentinel />} />
            <Route path="/app/antrenor" element={<LocationSentinel />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('location-sentinel')).toHaveAttribute('data-pathname', '/app/antrenor');
    });
    expect(calls).toBe(1);
    vi.mocked(authModule.signInWithGoogleIdToken).mockImplementation(async () => ({ ok: true }));
  });
});

describe('AuthCallback — Romanian no-diacritics', () => {
  it('all UI copy contains zero diacritics', () => {
    stubLocation('?oobCode=x&email=test%40x.com');
    const { container } = renderCallback();
    expect(/[ăâîșțĂÂÎȘȚ]/.test(container.textContent ?? '')).toBe(false);
  });
});

describe('AuthCallback — another account left unsent data on this device', () => {
  // As src/auth.js does: the session is stored only after a yes.
  beforeEach(async () => {
    localStorage.setItem('data-owner-uid', 'uid-a');
    localStorage.setItem('andura-unsent', JSON.stringify({ path: 'users/uid-a', entries: ['flat#old.1'] }));
    const auth = await import('../../../auth.js');
    vi.mocked(auth.verifyMagicLink).mockImplementationOnce(async (_e, _c, opts) =>
      (await opts!.confirmSwitch!('uid-b')) ? { ok: true, uid: 'uid-b' } : { ok: false, error: 'switch_cancelled' });
    stubLocation('?oobCode=abc');
  });

  it('cancel: to the sign-in page without an error, not signed in', async () => {
    renderCallback();
    expect(await screen.findByRole('alert')).toHaveTextContent('nu au ajuns inca in el');
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    fireEvent.click(screen.getByTestId('switch-account-cancel'));
    const at = await screen.findByTestId('location-sentinel');
    expect([at.dataset.pathname, at.dataset.search]).toEqual(['/auth', '']);
    expect(useAppStore.getState().isAuthenticated).toBe(false);
  });

  it('cancel with the first account still signed in: back into the app', async () => {
    renderCallback();
    await screen.findByTestId('switch-account');
    localStorage.setItem('firebase-uid', 'uid-a');
    localStorage.setItem('firebase-id-token', 'tok-a');
    fireEvent.click(screen.getByTestId('switch-account-cancel'));
    expect((await screen.findByTestId('location-sentinel')).dataset.pathname).toBe('/app/antrenor');
  });

  it('accept: signed in', async () => {
    renderCallback();
    fireEvent.click(await screen.findByTestId('switch-account-accept'));
    await waitFor(() => expect(useAppStore.getState().isAuthenticated).toBe(true));
  });
});
