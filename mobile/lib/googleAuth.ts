// ══ Native Google Sign-In wrapper (Android Credential Manager / iOS) ═════════
// Uses @react-native-google-signin/google-signin to obtain a Google OIDC
// idToken natively (1-tap, zero browser/Magic-Link round-trip), which is then
// exchanged for a Firebase Auth session via `signInWithGoogleIdToken()` in
// `src/auth.js` — landing on the exact same Firebase `uid` as andura.app PWA.
import {
  GoogleSignin,
  isSuccessResponse,
  isCancelledResponse,
} from '@react-native-google-signin/google-signin';

let _configuredClientId: string | null = null;

export type NativeGoogleResult =
  | { ok: true; idToken: string }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; error: string };

export async function signInWithNativeGoogle(
  webClientId: string,
): Promise<NativeGoogleResult> {
  const clientId = (webClientId || '').trim();
  if (!clientId) {
    return { ok: false, error: 'missing_google_client_id' };
  }
  try {
    if (_configuredClientId !== clientId) {
      GoogleSignin.configure({ webClientId: clientId });
      _configuredClientId = clientId;
    }
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response)) {
      return { ok: false, cancelled: true };
    }
    if (isSuccessResponse(response) && response.data.idToken) {
      return { ok: true, idToken: response.data.idToken };
    }
    return { ok: false, error: 'google_no_id_token' };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || 'google_signin_failed')
        : 'google_signin_failed';
    return { ok: false, error: code };
  }
}

export async function signOutNativeGoogle(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // Best-effort — never block local sign-out if Play Services is unavailable.
  }
}
