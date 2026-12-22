// ══ We — ENTRY + ONBOARDING screen-wave tests (RNTL) ══════════════════════
// Store-connected proof that the ported top-level screens (Splash, Auth,
// AuthCallback, Onboarding wizard, Terms, Privacy, NotFound) render under
// jest-expo with the MMKV mock + the dual-React moduleNameMapper. expo-router +
// expo-linking are the framework edges → stubbed per-file. We assert the stable
// testIDs + the load-bearing behavior: splash auto-advance routing, the auth
// magic-link send + skip-auth + mode switch, the auth-callback verify routing,
// and the onboarding step gate + finalize.

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';

// ── expo-router stub ─────────────────────────────────────────────────────────
jest.mock('expo-router', () => ({
  __esModule: true,
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  useLocalSearchParams: jest.fn(() => ({})),
}));

// ── expo-linking stub ────────────────────────────────────────────────────────
jest.mock('expo-linking', () => ({
  __esModule: true,
  createURL: (path: string) => `andura://${path.replace(/^\//, '')}`,
  openURL: jest.fn(() => Promise.resolve()),
  useURL: jest.fn(() => null),
}));

// ── auth.js stub — keep isAuthenticated controllable, magic-link returns ok ──
jest.mock('../../../src/auth.js', () => ({
  __esModule: true,
  isAuthenticated: jest.fn(() => false),
  sendMagicLink: jest.fn(() => Promise.resolve({ ok: true, email: 'a@b.ro' })),
  verifyMagicLink: jest.fn(() => Promise.resolve({ ok: true, uid: 'u1' })),
  parseMagicLinkUrl: jest.fn(() => ({ oobCode: null, email: null })),
  getPendingEmail: jest.fn(() => null),
  buildGoogleSignInUrl: jest.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth'),
  signInWithGoogleIdToken: jest.fn(() => Promise.resolve({ ok: true })),
  getAuthState: jest.fn(() => null),
  SWITCH_CANCELLED: 'switch_cancelled',
  AUTH_STORAGE_KEYS: { pendingEmail: 'pe', pendingEmailExpiry: 'pex' },
}));

// runPostAuthSync is async cloud work — no-op under jest.
jest.mock('../../../src/react/lib/reactBoot', () => ({
  __esModule: true,
  runPostAuthSync: jest.fn(() => Promise.resolve()),
}));

import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import * as authMod from '../../../src/auth.js';

const useURLMock = Linking.useURL as unknown as jest.Mock;

const replaceMock = router.replace as jest.Mock;
const pushMock = router.push as jest.Mock;
const useParamsMock = useLocalSearchParams as unknown as jest.Mock;
const sendMagicLink = authMod.sendMagicLink as jest.Mock;
const isAuthenticated = authMod.isAuthenticated as jest.Mock;

import Splash from '../index';
import Auth from '../auth/index';
import AuthCallback from '../auth-callback';
import { t } from '../../../src/i18n/index.js';
import Onboarding from '../onboarding/[step]';
import Terms from '../terms';
import Privacy from '../privacy';
import NotFound from '../+not-found';
import { useAppStore } from '../../../src/react/stores/appStore';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { DB } from '../../../src/db.js';

beforeEach(() => {
  replaceMock.mockClear();
  pushMock.mockClear();
  useParamsMock.mockReturnValue({});
  isAuthenticated.mockReturnValue(false);
  useURLMock.mockReturnValue(null);
  sendMagicLink.mockClear();
  (authMod.verifyMagicLink as jest.Mock).mockClear();
  (authMod.parseMagicLinkUrl as jest.Mock).mockReturnValue({ oobCode: null, email: null });
  act(() => {
    useAppStore.setState({ isSkipAuth: false, isAuthenticated: false });
  });
});

describe('Splash', () => {
  it('renders the brand + trust footer', () => {
    render(<Splash />);
    expect(screen.getByTestId('splash')).toBeTruthy();
    expect(screen.getByTestId('splash-trust-footer')).toBeTruthy();
  });

  it('a tap on an anon session routes to /auth', () => {
    render(<Splash />);
    fireEvent.press(screen.getByTestId('splash'));
    expect(replaceMock).toHaveBeenCalledWith('/auth');
  });

  it('a tap with a stored session routes to the home tab', () => {
    isAuthenticated.mockReturnValue(true);
    render(<Splash />);
    fireEvent.press(screen.getByTestId('splash'));
    expect(replaceMock).toHaveBeenCalledWith('/app/antrenor');
  });

  it('a signed-in user goes to Coach almost at once; a new one sees the whole intro', () => {
    jest.useFakeTimers();
    try {
      isAuthenticated.mockReturnValue(true);
      const signed = render(<Splash />);
      act(() => { jest.advanceTimersByTime(500); });
      expect(replaceMock).toHaveBeenCalledWith('/app/antrenor');
      signed.unmount();
      replaceMock.mockClear();
      isAuthenticated.mockReturnValue(false);
      render(<Splash />);
      act(() => { jest.advanceTimersByTime(2000); });
      expect(replaceMock).not.toHaveBeenCalled();
      act(() => { jest.advanceTimersByTime(700); });
      expect(replaceMock).toHaveBeenCalledWith('/auth');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('Auth', () => {
  beforeEach(() => {
    (globalThis as { __TEST_GOOGLE_CLIENT_ID?: string }).__TEST_GOOGLE_CLIENT_ID =
      'test-client-id.apps.googleusercontent.com';
    (authMod.signInWithGoogleIdToken as jest.Mock).mockClear();
  });
  afterAll(() => {
    delete (globalThis as { __TEST_GOOGLE_CLIENT_ID?: string }).__TEST_GOOGLE_CLIENT_ID;
  });

  it('renders Google Sign-In as primary CTA without Magic Link email input', () => {
    render(<Auth />);
    expect(screen.getByTestId('auth')).toBeTruthy();
    expect(screen.getByTestId('auth-google')).toBeTruthy();
    expect(screen.queryByTestId('auth-email-input')).toBeNull();
    // Google only: no promise of an email link.
    expect(screen.getByText(t('auth.googleLoginSubtitle'))).toBeTruthy();
    expect(screen.queryByText(t('auth.loginSubtitle'))).toBeNull();
  });

  it('signs in natively with Google, exchanges idToken with Firebase, and routes into the app', async () => {
    render(<Auth />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('auth-google'));
    });
    await waitFor(() =>
      expect(authMod.signInWithGoogleIdToken).toHaveBeenCalledWith('mock-google-id-token', expect.objectContaining({ skipNonceCheck: true })),
    );
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(replaceMock).toHaveBeenCalledWith('/app/antrenor');
  });

  it('a failed Google sign-in speaks the app language', async () => {
    (authMod.signInWithGoogleIdToken as jest.Mock).mockResolvedValueOnce({ ok: false, error: 'boom' });
    render(<Auth />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('auth-google'));
    });
    expect(await screen.findByText(t('auth.errorGoogle', { error: 'boom' }))).toBeTruthy();
  });

  it('sent here to delete the account: says why and returns to the delete screen', async () => {
    useParamsMock.mockReturnValue({ reason: 'delete' });
    render(<Auth />);
    expect(screen.getByText(t('auth.reauthDelete'))).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('auth-google'));
    });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/app/cont/delete-account-confirm'));
  });

  it('skip-auth test drive sets the flag + routes to onboarding', () => {
    render(<Auth />);
    fireEvent.press(screen.getByTestId('auth-skip'));
    expect(useAppStore.getState().isSkipAuth).toBe(true);
    expect(replaceMock).toHaveBeenCalledWith('/onboarding/1');
  });

  it('starts in signup mode + gates Google Sign-In on the consent checkbox', async () => {
    useParamsMock.mockReturnValue({ mode: 'signup' });
    render(<Auth />);
    expect(screen.getByTestId('auth-consent')).toBeTruthy();
    // Consent unchecked -> Google sign-in is disabled / no-op.
    await act(async () => {
      fireEvent.press(screen.getByTestId('auth-google'));
    });
    expect(authMod.signInWithGoogleIdToken).not.toHaveBeenCalled();
    // Check consent -> Google sign-in fires.
    fireEvent.press(screen.getByTestId('auth-consent-checkbox'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('auth-google'));
    });
    await waitFor(() =>
      expect(authMod.signInWithGoogleIdToken).toHaveBeenCalledWith('mock-google-id-token', expect.objectContaining({ skipNonceCheck: true })),
    );
  });

  describe('another account left unsent data on the phone', () => {
    // As src/auth.js does: the session is stored only after a yes.
    const signIn = async (_t: string, opts: { confirmSwitch: (uid: string) => Promise<boolean> }) =>
      (await opts.confirmSwitch('uid-b')) ? { ok: true, uid: 'uid-b' } : { ok: false, error: 'switch_cancelled' };
    beforeEach(() => {
      localStorage.setItem('data-owner-uid', 'uid-a');
      localStorage.setItem('andura-unsent', JSON.stringify({ path: 'users/uid-a', entries: ['flat#old.1'] }));
      (authMod.signInWithGoogleIdToken as jest.Mock).mockImplementationOnce(signIn);
      useAppStore.setState({ isAuthenticated: false });
      replaceMock.mockClear();
    });
    afterEach(() => { localStorage.removeItem('data-owner-uid'); localStorage.removeItem('andura-unsent'); });
    const ask = async (): Promise<void> => {
      render(<Auth />);
      await act(async () => { fireEvent.press(screen.getByTestId('auth-google')); });
      expect(await screen.findByText(t('confirm.switchAccount.unsynced'))).toBeTruthy();
    };

    it('cancel: back on the sign-in page, nobody signed in, no error', async () => {
      await ask();
      await act(async () => { fireEvent.press(screen.getByTestId('switch-account-cancel')); });
      expect(screen.getByTestId('auth-google')).toBeTruthy();
      expect(screen.queryByTestId('auth-error')).toBeNull();
      expect(useAppStore.getState().isAuthenticated).toBe(false);
      expect(replaceMock).not.toHaveBeenCalled();
    });

    it('cancel with the first account still signed in: back into the app', async () => {
      (authMod.getAuthState as jest.Mock).mockReturnValue({ uid: 'uid-c' });
      await ask();
      await act(async () => { fireEvent.press(screen.getByTestId('switch-account-cancel')); });
      expect(replaceMock).toHaveBeenCalledWith('/app/antrenor');
      (authMod.getAuthState as jest.Mock).mockReturnValue(null);
    });

    it('accept: signed in', async () => {
      await ask();
      await act(async () => { fireEvent.press(screen.getByTestId('switch-account-accept')); });
      await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/app/antrenor'));
      expect(useAppStore.getState().isAuthenticated).toBe(true);
    });
  });
});

describe('AuthCallback', () => {
  it('renders the verifying state', () => {
    render(<AuthCallback />);
    expect(screen.getByTestId('auth-callback')).toBeTruthy();
    expect(screen.getByTestId('auth-callback-spinner')).toBeTruthy();
  });

  it('a crafted link carrying its own email signs nobody in (login CSRF)', async () => {
    useURLMock.mockReturnValue('andura://auth-callback?oobCode=evil&email=evil%40x.ro');
    (authMod.parseMagicLinkUrl as jest.Mock).mockReturnValue({ oobCode: 'evil', email: 'evil@x.ro' });
    render(<AuthCallback />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/auth?error=missing_params'));
    expect(authMod.verifyMagicLink).not.toHaveBeenCalled();
  });

  it('on a valid magic link deep link verifies + routes into the app', async () => {
    (authMod.getPendingEmail as jest.Mock).mockReturnValueOnce('a@b.ro'); // asked for on this phone
    // The deep link that opened the app (expo-linking useURL).
    useURLMock.mockReturnValue('andura://auth-callback?oobCode=oob1&email=a%40b.ro');
    (authMod.parseMagicLinkUrl as jest.Mock).mockReturnValue({ oobCode: 'oob1', email: 'a@b.ro' });
    render(<AuthCallback />);
    await waitFor(() => expect(authMod.verifyMagicLink).toHaveBeenCalledWith('a@b.ro', 'oob1', expect.anything()));
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/app/antrenor'));
  });
});

describe('Onboarding wizard', () => {
  beforeEach(() => {
    act(() => {
      useOnboardingStore.setState((s) => ({
        data: { ...s.data, age: null, sex: null, trainingType: 'gym', goal: null, frequency: null, experience: null, weight: null, height: null },
        completed: false,
      }));
    });
  });

  it('renders step 1 (age) with the big-number field', () => {
    useParamsMock.mockReturnValue({ step: '1' });
    render(<Onboarding />);
    expect(screen.getByTestId('onboarding-step-1')).toBeTruthy();
    expect(screen.getByTestId('onb-age-input')).toBeTruthy();
    expect(screen.getByTestId('progress-dot-1')).toBeTruthy();
  });

  it('blocks Continua on an empty step (no navigation)', () => {
    useParamsMock.mockReturnValue({ step: '1' });
    render(<Onboarding />);
    fireEvent.press(screen.getByTestId('onb-next'));
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('commits a valid age + advances to the next step', () => {
    useParamsMock.mockReturnValue({ step: '1' });
    render(<Onboarding />);
    fireEvent.changeText(screen.getByTestId('onb-age-input'), '32');
    expect(useOnboardingStore.getState().data.age).toBe(32);
    fireEvent.press(screen.getByTestId('onb-next'));
    expect(pushMock).toHaveBeenCalledWith('/onboarding/2');
  });

  it('renders the summary on the last step + finalizes into the app when complete', () => {
    act(() => {
      useOnboardingStore.setState((s) => ({
        data: { ...s.data, age: 30, sex: 'm', trainingType: 'gym', goal: 'auto', frequency: '3', experience: 'incepator', weight: 80, height: 180 },
      }));
    });
    useParamsMock.mockReturnValue({ step: '10' });
    render(<Onboarding />);
    expect(screen.getByTestId('onb-summary')).toBeTruthy();
    fireEvent.press(screen.getByTestId('onb-next'));
    expect(useOnboardingStore.getState().completed).toBe(true);
    expect(replaceMock).toHaveBeenCalledWith('/app/antrenor');
  });

  // §D189 #1 — injury step before the summary; a declared region reaches pain-cdl on finalize.
  it('step 9 asks about pain: "Nu am nicio problema" default, lower back persists + reaches pain-cdl', () => {
    act(() => {
      useOnboardingStore.setState((s) => ({
        data: { ...s.data, age: 30, sex: 'm', trainingType: 'gym', goal: 'auto', frequency: '3', experience: 'incepator', weight: 80, height: 180, injury: undefined },
      }));
    });
    DB.set('pain-cdl', []);
    useParamsMock.mockReturnValue({ step: '9' });
    const { unmount } = render(<Onboarding />);
    expect(screen.getByTestId('onb-injury-none').props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(screen.getByTestId('onb-injury-lombar'));
    expect(useOnboardingStore.getState().data.injury).toBe('lombar');
    fireEvent.press(screen.getByTestId('onb-next'));
    expect(pushMock).toHaveBeenCalledWith('/onboarding/10');
    unmount();
    useParamsMock.mockReturnValue({ step: '10' });
    render(<Onboarding />);
    fireEvent.press(screen.getByTestId('onb-next'));
    expect(useOnboardingStore.getState().completed).toBe(true);
    expect(DB.get('pain-cdl')).toEqual([expect.objectContaining({ type: 'pain', region: 'lombar', intensity: 2 })]);
  });
});

describe('Legal + NotFound', () => {
  it('renders the scrollable Terms page', () => {
    render(<Terms />);
    expect(screen.getByTestId('terms-page')).toBeTruthy();
    expect(screen.getByTestId('terms-back')).toBeTruthy();
  });

  it('renders the scrollable Privacy page', () => {
    render(<Privacy />);
    expect(screen.getByTestId('privacy-page')).toBeTruthy();
    // Opened straight from Health Connect there is no history: the splash decides where to go.
    fireEvent.press(screen.getByTestId('privacy-back'));
    expect(replaceMock).toHaveBeenCalledWith('/');
  });

  it('renders NotFound with a home link', () => {
    render(<NotFound />);
    expect(screen.getByTestId('not-found-page')).toBeTruthy();
    fireEvent.press(screen.getByTestId('not-found-home'));
    expect(replaceMock).toHaveBeenCalledWith('/');
  });
});
