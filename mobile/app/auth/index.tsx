// ══ AUTH (route '/auth' + '/auth/reactivate') — Native Google Sign-In ═══════
// Native mobile auth screen: replaces Magic Link with 1-tap Native Google
// Sign-In (@react-native-google-signin/google-signin -> Android Credential
// Manager -> idToken -> Firebase signInWithGoogleIdToken in src/auth.js).
// Preserves the same Firebase uid + cloud restore (runPostAuthSync) as the PWA,
// signup GDPR consent gate, skip-auth local test-drive, dev mock login, and
// legal modal.
import { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { OverlayModal } from '../../components/OverlayModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlaskConical, ArrowLeft, X } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppStore } from '../../../src/react/stores/appStore';
import { signInWithGoogleIdToken, getAuthState, SWITCH_CANCELLED } from '../../../src/auth.js';
import { runPostAuthSync } from '../../../src/react/lib/reactBoot';
import { signInWithNativeGoogle, signOutNativeGoogle } from '../../lib/googleAuth';
import { useSwitchConfirm } from '../../components/cont/SwitchAccountConfirm';
import { PulseMark } from '../../components/pulse/PulseMark';
import { useTheme } from '../../lib/theme';
import { t, tArray } from '../../../src/i18n/index.js';

const APP_HOME = '/app/antrenor';
const RESTORE_ROUTE = '/app/cont/restore-account';
const DELETE_ROUTE = '/app/cont/delete-account-confirm';
const RESTORE_GATE_TIMEOUT_MS = 6000;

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

export default function Auth(): React.JSX.Element {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ mode?: string; error?: string; reason?: string }>();
  const setAuthenticated = useAppStore((s) => s.setAuthenticated);
  const setSkipAuth = useAppStore((s) => s.setSkipAuth);
  // Sent here by "delete account" (it needs a recent sign-in): say so, then go back there.
  const reauthForDelete = params.reason === 'delete';
  const [signingIn, setSigningIn] = useState(false);
  const { confirmSwitch, question } = useSwitchConfirm();
  const [error, setError] = useState<string | null>(null);
  const [showVerifyError, setShowVerifyError] = useState(params.error != null);
  const initialMode = params.mode === 'signup' ? 'signup' : 'login';
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [consent, setConsent] = useState(false);
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | null>(null);

  // Signup-only consent gate: no submit without the explicit checkbox.
  const consentRequiredUnmet = mode === 'signup' && !consent;
  const googleDisabled = signingIn || consentRequiredUnmet;

  async function handleGoogleSignIn(): Promise<void> {
    if (googleDisabled) return;
    setSigningIn(true);
    setError(null);
    setShowVerifyError(false);

    const webClientId =
      process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID ||
      (globalThis as { __TEST_GOOGLE_CLIENT_ID?: string }).__TEST_GOOGLE_CLIENT_ID ||
      '';
    const nativeRes = await signInWithNativeGoogle(webClientId);
    if (!nativeRes.ok) {
      setSigningIn(false);
      if (!nativeRes.cancelled) {
        setError(nativeRes.error);
      }
      return;
    }

    const fbRes = await signInWithGoogleIdToken(nativeRes.idToken, { skipNonceCheck: true, confirmSwitch });
    if (!fbRes.ok) {
      setSigningIn(false);
      if (fbRes.error === SWITCH_CANCELLED) {
        void signOutNativeGoogle(); // the next tap must offer the accounts again
        if (getAuthState()) router.replace(APP_HOME as never);
        return;
      }
      setError(fbRes.error || 'google_verify_failed');
      return;
    }

    setAuthenticated(true);
    await awaitRestoreOrTimeout();
    setSigningIn(false);
    const target = useAppStore.getState().pendingDeletionRestore
      ? RESTORE_ROUTE
      : reauthForDelete ? DELETE_ROUTE : APP_HOME;
    router.replace(target as never);
  }

  function handleMockLogin(): void {
    setAuthenticated(true);
    router.replace('/onboarding/1');
  }

  // Skip-auth "test drive" — local-only without an account (Tier 0 op-sqlite).
  function handleSkipAuth(): void {
    setSkipAuth(true);
    router.replace('/onboarding/1');
  }

  const showMockLogin = __DEV__;

  if (question) return question;

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: colors.paper }} testID="auth">
      <Pressable
        onPress={() => router.replace('/')}
        accessibilityRole="button"
        accessibilityLabel={t('auth.backAriaLabel')}
        testID="auth-back-splash"
        hitSlop={6}
        style={{ position: 'absolute', top: 12, left: 12, padding: 8, zIndex: 10 }}
      >
        <ArrowLeft size={20} color={colors.ink2} />
      </Pressable>

      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}>
        <View style={{ width: '100%', maxWidth: 384, alignSelf: 'center' }}>
          <View style={{ alignItems: 'center', marginBottom: 16 }}>
            <PulseMark size={60} />
          </View>
          <Text
            className="font-display font-bold"
            style={{ color: colors.brick, fontSize: 30, marginBottom: 8, textAlign: 'center' }}
          >
            {mode === 'signup' ? t('auth.signupTitle') : t('auth.loginTitle')}
          </Text>
          <Text style={{ color: colors.ink2, fontSize: 14, marginBottom: 24, textAlign: 'center', lineHeight: 20 }}>
            {mode === 'signup' ? t('auth.googleSignupSubtitle') : t('auth.googleLoginSubtitle')}
          </Text>

          {reauthForDelete && (
            <Text testID="auth-reauth-delete" accessibilityRole="alert" style={{ color: colors.ink, fontSize: 14, marginBottom: 16, textAlign: 'center', lineHeight: 20 }}>
              {t('auth.reauthDelete')}
            </Text>
          )}

          {mode === 'signup' && (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 16 }} testID="auth-consent">
              <Pressable
                onPress={() => setConsent((c) => !c)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: consent }}
                testID="auth-consent-checkbox"
                hitSlop={15}
                style={{
                  marginTop: 2,
                  width: 18,
                  height: 18,
                  borderRadius: 4,
                  borderWidth: 2,
                  borderColor: consent ? colors.brick : colors.lineStrong,
                  backgroundColor: consent ? colors.brick : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {consent && <Text style={{ color: colors.onBrick, fontSize: 12, fontWeight: '700' }}>✓</Text>}
              </Pressable>
              <Text style={{ color: colors.ink2, flex: 1, fontSize: 12, lineHeight: 18 }}>
                {t('auth.consent.labelPrefix')}{' '}
                <Text
                  onPress={() => router.push('/terms')}
                  testID="auth-consent-terms-link"
                  style={{ color: colors.brick, textDecorationLine: 'underline' }}
                >
                  {t('auth.consent.termsLink')}
                </Text>{' '}
                {t('auth.consent.conjunction')}{' '}
                <Text
                  onPress={() => router.push('/privacy')}
                  testID="auth-consent-privacy-link"
                  style={{ color: colors.brick, textDecorationLine: 'underline' }}
                >
                  {t('auth.consent.privacyLink')}
                </Text>
                {t('auth.consent.labelSuffix')}
              </Text>
            </View>
          )}

          <Pressable
            onPress={() => { void handleGoogleSignIn(); }}
            disabled={googleDisabled}
            testID="auth-google"
            accessibilityRole="button"
            style={{ backgroundColor: colors.brick,
              width: '100%',
              paddingVertical: 16,
              borderRadius: 14,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              opacity: googleDisabled ? 0.5 : 1,
            }}
          >
            {signingIn ? (
              <ActivityIndicator size="small" color={colors.onBrick} />
            ) : (
              <GoogleGlyph />
            )}
            <Text className="font-semibold" style={{ fontSize: 16, color: colors.onBrick }}>
              {signingIn ? t('auth.googleSigningIn') : t('auth.googleCta')}
            </Text>
          </Pressable>

          {(error || showVerifyError) && (
            <Text
              testID="auth-error"
              accessibilityRole="alert"
              style={{ color: colors.brickDark, marginTop: 12, fontSize: 14, textAlign: 'center' }}
            >
              {showVerifyError
                ? t('auth.errorVerify')
                : t('auth.errorGoogle', { error: error ?? '' })}
            </Text>
          )}

          {mode === 'login' ? (
            <Pressable
              onPress={() => { setMode('signup'); setError(null); }}
              testID="auth-to-signup"
              hitSlop={{ top: 6, bottom: 6 }}
              accessibilityRole="button"
              style={{ width: '100%', marginTop: 16, paddingVertical: 8, alignItems: 'center' }}
            >
              <Text className="font-semibold" style={{ fontSize: 14, color: colors.aquaInk }}>
                {t('auth.toSignupCta')}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => { setMode('login'); setConsent(false); setError(null); }}
              testID="auth-to-login"
              hitSlop={{ top: 6, bottom: 6 }}
              accessibilityRole="button"
              style={{ width: '100%', marginTop: 12, paddingVertical: 8, alignItems: 'center' }}
            >
              <Text style={{ color: colors.ink2, fontSize: 14 }}>
                {t('auth.toLoginPrefix')}{' '}
                <Text style={{ color: colors.brick, textDecorationLine: 'underline' }}>
                  {t('auth.toLoginAction')}
                </Text>
              </Text>
            </Pressable>
          )}

          {mode === 'login' && (
            <>
              <Divider testID="auth-divider-skip" />
              <Pressable
                onPress={handleSkipAuth}
                testID="auth-skip"
                hitSlop={{ top: 3, bottom: 3 }}
                accessibilityRole="button"
                className="border"
                style={{ backgroundColor: colors.paper2, borderColor: colors.lineStrong, width: '100%', marginTop: 12, paddingVertical: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
              >
                <FlaskConical size={16} color={colors.ink2} />
                <Text style={{ color: colors.ink2, fontSize: 14 }}>{t('auth.skip.cta')}</Text>
              </Pressable>
              <Text testID="auth-skip-risk-note" style={{ color: colors.ink3, marginTop: 8, fontSize: 12, lineHeight: 18, textAlign: 'center' }}>
                {t('auth.skip.riskNote')}
              </Text>

              {showMockLogin && (
                <Pressable onPress={handleMockLogin} testID="auth-mock" accessibilityRole="button" style={{ width: '100%', marginTop: 12, paddingVertical: 8, alignItems: 'center' }}>
                  <Text style={{ color: colors.ink2, fontSize: 12, textDecorationLine: 'underline' }}>{t('auth.mockLoginCta')}</Text>
                </Pressable>
              )}
            </>
          )}

          {mode === 'login' && (
            <Text testID="auth-terms-footer" style={{ color: colors.ink3, marginTop: 24, fontSize: 12, textAlign: 'center', lineHeight: 18 }}>
              {t('auth.termsFooter.prefix')}{' '}
              <Text onPress={() => setLegalDoc('terms')} testID="auth-terms-link" style={{ textDecorationLine: 'underline' }}>
                {t('auth.termsFooter.terms')}
              </Text>{' '}
              {t('auth.termsFooter.conjunction')}{' '}
              <Text onPress={() => setLegalDoc('privacy')} testID="auth-privacy-link" style={{ textDecorationLine: 'underline' }}>
                {t('auth.termsFooter.privacy')}
              </Text>
              {t('auth.termsFooter.suffix')}
            </Text>
          )}
        </View>
      </ScrollView>

      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
    </SafeAreaView>
  );
}

function Divider({ testID }: { testID: string }): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 12 }}
    >
      <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      <Text className="font-mono uppercase" style={{ color: colors.ink3, fontSize: 11, letterSpacing: 1 }}>{t('auth.dividerOr')}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
    </View>
  );
}

function GoogleGlyph(): React.JSX.Element {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path fill="#FFFFFF" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <Path fill="#FFFFFF" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <Path fill="#FFFFFF" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <Path fill="#FFFFFF" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </Svg>
  );
}

// Legal doc modal — key points only (full SSOT = Cont screens + andura.app/terms).
function LegalModal({ doc, onClose }: { doc: 'terms' | 'privacy' | null; onClose: () => void }): React.JSX.Element | null {
  const { colors } = useTheme();
  if (!doc) return null;
  const isTerms = doc === 'terms';
  const bullets = tArray(isTerms ? 'auth.legal.terms.bullets' : 'auth.legal.privacy.bullets');
  return (
    <OverlayModal onRequestClose={onClose}>
      {/* Backdrop behind the card, not its parent: the text scrolls natively (A13 2026-12-19). */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Pressable
          testID="auth-legal-backdrop"
          accessible={false}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)' }]}
        />
        <View
          testID="auth-legal-modal"
          accessibilityViewIsModal
          style={{ backgroundColor: colors.paper, width: '100%', maxWidth: 448, maxHeight: '80%', borderRadius: 22, padding: 24 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <Text className="font-bold" style={{ color: colors.ink, fontSize: 16 }}>
              {isTerms ? t('auth.legal.terms.title') : t('auth.legal.privacy.title')}
            </Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('auth.legal.closeAriaLabel')} testID="auth-legal-close" hitSlop={10} style={{ padding: 4 }}>
              <X size={20} color={colors.ink2} />
            </Pressable>
          </View>

          <ScrollView style={{ flexShrink: 1 }}>
            <Text style={{ color: colors.ink2, fontSize: 14, lineHeight: 22, marginBottom: 10 }}>
              {isTerms ? t('auth.legal.terms.intro') : t('auth.legal.privacy.intro')}
            </Text>
            {bullets.map((line, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
                <Text style={{ color: colors.ink2, fontSize: 14 }}>{'•'}</Text>
                <Text style={{ color: colors.ink2, flex: 1, fontSize: 14, lineHeight: 22 }}>{line}</Text>
              </View>
            ))}
            <Text style={{ color: colors.ink2, fontSize: 12, marginTop: 16, lineHeight: 18 }}>
              {t('auth.legal.fullTextLabel')}{' '}
              <Text
                onPress={() => { void Linking.openURL('https://andura.app/terms'); }}
                testID="auth-legal-live-link"
                style={{ color: colors.brick, textDecorationLine: 'underline' }}
              >
                {t('auth.legal.fullTextLink')}
              </Text>
              {!isTerms && (
                <Text style={{ color: colors.ink2 }}>
                  {' '}{t('auth.legal.gdprPrefix')}{' '}
                  <Text onPress={() => { void Linking.openURL('mailto:privacy@andura.app'); }} style={{ color: colors.brick, textDecorationLine: 'underline' }}>
                    {t('auth.legal.gdprEmail')}
                  </Text>
                </Text>
              )}
            </Text>
          </ScrollView>
        </View>
      </View>
    </OverlayModal>
  );
}
