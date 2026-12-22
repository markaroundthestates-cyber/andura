// ══ AUTH CALLBACK — Magic Link verify Phase iter 9.6 ══════════════════════
// Mount-on-route via /auth-callback. Extract oobCode from the URL query
// (parseMagicLinkUrl helper); the email comes ONLY from this browser's own
// request (pendingEmail) — never from the URL, where a crafted link could carry
// the sender's address and sign the victim into the sender's account. Opened on
// another device/browser → ask for the email. Call verifyMagicLink → on success navigate /app/antrenor (store
// authenticated flip lets ProtectedRoute through), on error navigate
// /auth?error=<reason>. Loading spinner during fetch.

import type { JSX } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../stores/appStore';
import { verifyMagicLink, parseMagicLinkUrl, getPendingEmail, signInWithGoogleIdToken, getAuthState, AUTH_STORAGE_KEYS, SWITCH_CANCELLED } from '../../../auth.js';
import { runPostAuthSync } from '../../lib/reactBoot';
import { confirmAccountSwitch } from '../../lib/accountSwitch';
import { POST_AUTH_RETURN_KEY, POST_AUTH_RETURN_DELETE } from '../../lib/accountDeletion';
import { t } from '../../../i18n/index.js';

// §56.5.2 soft-delete — post-restore landing target. When the cloud sync found
// a pending deletion marker (runPostAuthSync set appStore.pendingDeletionRestore)
// the user must choose Restore vs Delete-now BEFORE entering the app, so route
// to the restore screen instead of the home tab. Read inside the click handler
// (not via a hook) so the just-settled sync state is observed.
const APP_HOME = '/app/antrenor';
const RESTORE_ROUTE = '/app/cont/restore-account';
const DELETE_CONFIRM_ROUTE = '/app/cont/delete-account-confirm';

function postAuthLanding(): string {
  // A pending-deletion RESTORE (soft-delete marker found) takes precedence — the
  // user must choose Restore vs Delete-now before entering the app.
  if (useAppStore.getState().pendingDeletionRestore) return RESTORE_ROUTE;
  // FIX 6 — the destructive-action gate forced this re-auth to RESUME a delete the
  // user explicitly started. Consume the one-shot return intent and route back to
  // the delete flow instead of dead-ending at the app home.
  try {
    if (sessionStorage.getItem(POST_AUTH_RETURN_KEY) === POST_AUTH_RETURN_DELETE) {
      sessionStorage.removeItem(POST_AUTH_RETURN_KEY);
      return DELETE_CONFIRM_ROUTE;
    }
  } catch { /* ignore */ }
  return APP_HOME;
}

// §B005/D-2 audit fix — Google OAuth fragment parse helper. Google returns
// `#id_token=<jwt>&access_token=...&...` în URL hash post-redirect.
function parseGoogleIdToken(hash: string): string | null {
  if (!hash || !hash.startsWith('#')) return null;
  const params = new URLSearchParams(hash.slice(1));
  return params.get('id_token');
}

// Onboarding-gate race fix — AWAIT the cloud restore before navigating into the
// app. Pre-fix `void runPostAuthSync()` was fire-and-forget, so a returning user
// (local wiped on logout) hit ProtectedRoute's `completed === false` gate BEFORE
// the async restore flipped it true → bounced back through onboarding every
// re-login. Awaiting hydrateStoresFromCloud (inside runPostAuthSync) lands the
// sticky-restored `completed` flag before the gate evaluates. Capped by a timeout
// so a slow/offline cloud GET can never trap the user on the spinner: on timeout
// we navigate anyway (ProtectedRoute then routes by whatever state restored so
// far — a genuinely new user with no cloud profile still correctly sees
// onboarding; the next boot retries the sync since the per-uid done-flag stays
// unset on failure). runPostAuthSync owns its own try/catch and never throws.
const RESTORE_GATE_TIMEOUT_MS = 6000;

type MagicLinkDeps = {
  navigate: (to: string, opts: { replace: boolean }) => void;
  setAuthenticated: (v: boolean) => void;
  setError: (e: string) => void;
  confirmSwitch: (uid: string) => Promise<boolean>;
  isCancelled: () => boolean;
};

/** Called off: back to the account that stayed signed in, or to the sign-in page. */
const keptAccountLanding = (): string => (getAuthState() ? APP_HOME : '/auth');

async function completeMagicLink(email: string, oobCode: string, d: MagicLinkDeps): Promise<void> {
  const result = await verifyMagicLink(email, oobCode, { confirmSwitch: d.confirmSwitch });
  if (d.isCancelled()) return;
  if (result.error === SWITCH_CANCELLED) {
    d.navigate(keptAccountLanding(), { replace: true });
    return;
  }
  if (result.ok) {
    // Strip the auth query params (oobCode/mode/apiKey/continueUrl) from the
    // URL pre-navigate — parity cu Google path above (avoid token leak via
    // referrer header on the runPostAuthSync fetch that fires below while the
    // oobCode still lingers in window.location.search).
    window.history.replaceState(null, '', window.location.pathname);
    d.setAuthenticated(true);
    // §S-07 audit fix — see Google path above. Pull cloud backup + path
    // migration post Magic Link verify. AWAITED (capped) so the restored
    // onboarding-`completed` flag lands before ProtectedRoute's gate (see
    // awaitRestoreOrTimeout rationale) — prevents the re-login onboarding loop.
    await awaitRestoreOrTimeout();
    if (d.isCancelled()) return;
    d.navigate(postAuthLanding(), { replace: true });
  } else {
    // §AuthCallback-FIX code-review MEDIUM: clear pendingEmail on verify-fail
    // (anti-stale-leak shared-device scenario — failed verify means oobCode
    // invalid/expired/replayed, pendingEmail no longer trusted).
    try {
      localStorage.removeItem(AUTH_STORAGE_KEYS.pendingEmail);
      localStorage.removeItem(AUTH_STORAGE_KEYS.pendingEmailExpiry);
    } catch {}
    d.setError(result.error || 'verify_failed');
    d.navigate(`/auth?error=${encodeURIComponent(result.error || 'verify_failed')}`, { replace: true });
  }
}

async function awaitRestoreOrTimeout(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, RESTORE_GATE_TIMEOUT_MS);
  });
  try {
    await Promise.race([runPostAuthSync(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function AuthCallback(): JSX.Element {
  const navigate = useNavigate();
  const setAuthenticated = useAppStore((s) => s.setAuthenticated);
  const [error, setError] = useState<string | null>(null);
  // Link opened where it was not requested: the oobCode waits for the typed email.
  const [askEmailFor, setAskEmailFor] = useState<string | null>(null);
  const [typedEmail, setTypedEmail] = useState('');
  // Another account's unsent data is on this device: the sign-in waits for the user's answer.
  const [answerSwitch, setAnswerSwitch] = useState<((go: boolean) => void) | null>(null);
  const confirmSwitch = useCallback((uid: string) => confirmAccountSwitch(uid, () => new Promise<boolean>((resolve) => {
    setAnswerSwitch(() => (go: boolean) => { setAnswerSwitch(null); resolve(go); });
  })), []);
  // StrictMode (dev) runs the effect twice: the second exchange found the nonce already
  // consumed and landed on google_nonce_mismatch while signed in. Both runs share ONE
  // exchange per id_token (Codex fix-review 12-16 auth #7).
  const googleExchange = useRef<{ idToken: string; result: ReturnType<typeof signInWithGoogleIdToken> } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function run(): Promise<void> {
      // §B005/D-2 audit fix — Google OAuth return path detection. If URL hash
      // contains `id_token`, exchange via signInWithGoogleIdToken (Firebase REST
      // accounts:signInWithIdp). Else fall through to Magic Link oobCode flow.
      const googleIdToken = parseGoogleIdToken(window.location.hash);
      if (googleIdToken) {
        if (googleExchange.current?.idToken !== googleIdToken) {
          googleExchange.current = { idToken: googleIdToken, result: signInWithGoogleIdToken(googleIdToken, { confirmSwitch }) };
        }
        const result = await googleExchange.current.result;
        if (cancelled) return;
        if (result.ok) {
          // Clear hash from URL pre-navigate (avoid token leak via referrer header).
          window.history.replaceState(null, '', window.location.pathname);
          setAuthenticated(true);
          // §S-07 audit fix — fresh login on a (possibly new) device: pull the
          // user's RTDB backup + run the legacy path migration. AWAITED (capped)
          // so a returning user's restored onboarding-`completed` flag is in place
          // BEFORE ProtectedRoute's gate evaluates — without this the gate fired
          // on freshly-wiped local state + re-routed the user through onboarding.
          await awaitRestoreOrTimeout();
          if (cancelled) return;
          navigate(postAuthLanding(), { replace: true });
          return;
        }
        if (result.error === SWITCH_CANCELLED) {
          navigate(keptAccountLanding(), { replace: true });
          return;
        }
        setError(result.error || 'google_verify_failed');
        navigate(`/auth?error=${encodeURIComponent(result.error || 'google_verify_failed')}`, { replace: true });
        return;
      }

      const { oobCode } = parseMagicLinkUrl(window.location.search);
      if (!oobCode) {
        if (!cancelled) {
          // §B020 audit fix (CODE-REVIEW L-10) — single navigate path. Remove setError
          // (would cause 1-frame error UI flash pre-navigate). /auth route reads ?error.
          navigate('/auth?error=missing_params', { replace: true });
        }
        return;
      }
      // §4-H2 audit fix — getPendingEmail honors 1h TTL (anti-stale shared-device leak).
      const email = getPendingEmail();
      if (!email) {
        if (!cancelled) setAskEmailFor(oobCode);
        return;
      }
      await completeMagicLink(email, oobCode, { navigate, setAuthenticated, setError, confirmSwitch, isCancelled: () => cancelled });
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [navigate, setAuthenticated, confirmSwitch]);

  if (answerSwitch !== null) {
    return (
      <section
        className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center p-6 text-center"
        data-testid="switch-account"
      >
        <div className="pulse-card pulse-card-glow w-full max-w-sm p-6 flex flex-col items-center">
          <h1 className="font-display text-2xl font-semibold text-ink mb-3">{t('confirm.switchAccount.heading')}</h1>
          <p className="text-sm text-ink2 leading-relaxed mb-2">{t('confirm.switchAccount.body')}</p>
          <p className="text-sm text-danger font-semibold leading-relaxed mb-2" role="alert">
            {t('confirm.switchAccount.unsynced')}
          </p>
          <div className="w-full mt-8 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => answerSwitch(true)}
              data-testid="switch-account-accept"
              className="press-feedback w-full py-4 bg-danger text-white rounded-full text-base font-semibold"
            >
              {t('confirm.switchAccount.acceptCta')}
            </button>
            <button
              type="button"
              onClick={() => answerSwitch(false)}
              data-testid="switch-account-cancel"
              className="press-feedback w-full py-4 border border-line rounded-full text-base font-medium text-ink"
              style={{ background: 'var(--surface-2)' }}
            >
              {t('confirm.logout.cancelCta')}
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (askEmailFor !== null) {
    const submitEmail = (e: { preventDefault: () => void }): void => {
      e.preventDefault();
      const email = typedEmail.trim();
      if (!email) return;
      const oobCode = askEmailFor;
      setAskEmailFor(null);
      void completeMagicLink(email, oobCode, { navigate, setAuthenticated, setError, confirmSwitch, isCancelled: () => false });
    };
    return (
      <section
        className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center p-6 text-center"
        data-testid="auth-callback"
      >
        <form onSubmit={submitEmail} className="w-full max-w-sm" data-testid="auth-callback-email-form">
          <p className="text-base font-semibold text-ink mb-1">{t('authCallback.askEmailTitle')}</p>
          <p className="text-sm text-ink2 mb-4">{t('authCallback.askEmailBody')}</p>
          <label htmlFor="auth-callback-email" className="sr-only">{t('auth.emailLabel')}</label>
          <input
            id="auth-callback-email"
            type="email"
            required
            aria-required="true"
            autoComplete="email"
            inputMode="email"
            value={typedEmail}
            onChange={(e) => setTypedEmail(e.target.value)}
            placeholder={t('auth.emailPlaceholderRo')}
            data-testid="auth-callback-email-input"
            className="auth-pulse-field w-full p-4 mb-4 border border-lineStrong rounded-2xl bg-paper2 text-base text-ink outline-none transition-[border-color,box-shadow]"
          />
          <button
            type="submit"
            disabled={typedEmail.trim() === ''}
            data-testid="auth-callback-email-submit"
            className="btn-primary-lift btn-grad w-full py-4 text-base font-semibold disabled:opacity-50"
          >
            {t('authCallback.askEmailCta')}
          </button>
        </form>
      </section>
    );
  }

  return (
    <section
      className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center p-6 text-center"
      data-testid="auth-callback"
    >
      {/* U-16 — spinner doar in loading; pe eroare un cerc static (spinner
          care se invarte + "Eroare" = semnal mixt pentru Gigel). */}
      <div
        className={`w-12 h-12 rounded-full border-4 border-line border-t-brick mb-4${error ? '' : ' animate-spin'}`}
        data-testid="auth-callback-spinner"
        aria-hidden="true"
      />
      {/* U-16 — role=status + aria-live anunta tranzitia loading -> eroare la
          screen reader (altfel schimbarea de text e silentioasa). */}
      <div role="status" aria-live="polite">
        <p className="text-base font-semibold text-ink mb-1">
          {error ? t('authCallback.errorTitle') : t('authCallback.verifyingTitle')}
        </p>
        <p className="text-sm text-ink2">
          {error ? t('authCallback.errorBody') : t('authCallback.verifyingBody')}
        </p>
      </div>
    </section>
  );
}
