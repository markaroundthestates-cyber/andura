// ══ DELETE ACCOUNT — the phone is wiped only once the cloud side is done ════
// PWA DeleteAccountConfirm parity: the deletion marker must reach the account
// and the public desktop feed must be taken down BEFORE the local wipe +
// sign-out; otherwise the screen surfaces a retry and nothing is erased.

import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont/delete-account-confirm',
}));

const mockSignOut = jest.fn();
jest.mock('../../../../../src/auth.js', () => ({
  ...jest.requireActual('../../../../../src/auth.js'),
  isAuthFresh: () => true,
  getAuthState: () => ({ uid: 'u1' }),
  signOut: () => mockSignOut(),
}));
const mockMark = jest.fn(async () => true);
const mockReadMarker = jest.fn(async () => null as null | { requestedAt: number });
jest.mock('../../../../../src/react/lib/accountDeletion', () => ({
  ...jest.requireActual('../../../../../src/react/lib/accountDeletion'),
  markAccountForDeletion: () => mockMark(),
  readDeletionMarker: () => mockReadMarker(),
}));
const mockFeedOff = jest.fn(async () => true);
jest.mock('../../../../../src/react/lib/desktopFeed', () => ({
  ...jest.requireActual('../../../../../src/react/lib/desktopFeed'),
  disableDesktopFeed: () => mockFeedOff(),
}));

import { router } from 'expo-router';
import DeleteAccountConfirm from '../delete-account-confirm';
import { useAppStore } from '../../../../../src/react/stores/appStore';
import { useProgresStore } from '../../../../../src/react/stores/progresStore';
import { t } from '../../../../../src/i18n/index.js';

const mockReplace = router.replace as jest.Mock;

async function pressDelete(): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByTestId('delete-confirm-accept'));
  });
}

describe('DeleteAccountConfirm — cloud first, then the local wipe', () => {
  // The bounded races carry an 8 s timeout; fake timers keep those losers from
  // holding the worker open (every mock here settles immediately).
  beforeEach(() => {
    jest.useFakeTimers();
    mockReplace.mockClear();
    mockSignOut.mockClear();
    mockFeedOff.mockClear();
    mockMark.mockImplementation(async () => true);
    mockFeedOff.mockImplementation(async () => true);
    useAppStore.getState().setAuthenticated(true);
    useProgresStore.setState({ weightLog: [{ kg: 86.5, date: '2026-12-18', ts: 1 }] });
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('marker write fails → retry error, nothing wiped, still signed in', async () => {
    mockMark.mockImplementation(async () => false);
    render(<DeleteAccountConfirm />);
    await pressDelete();

    expect(screen.getByTestId('delete-confirm-error')).toBeTruthy();
    expect(screen.getByText(t('confirm.deleteAccount.errorRetry'))).toBeTruthy();
    expect(mockFeedOff).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(useProgresStore.getState().weightLog).toHaveLength(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('desktop feed not taken down → retry error, nothing wiped', async () => {
    mockFeedOff.mockImplementation(async () => false);
    render(<DeleteAccountConfirm />);
    await pressDelete();

    expect(screen.getByTestId('delete-confirm-error')).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('marker + feed done → wipes every store (progres too), signs out, lands on /auth', async () => {
    render(<DeleteAccountConfirm />);
    await pressDelete();

    expect(screen.queryByTestId('delete-confirm-error')).toBeNull();
    expect(mockFeedOff).toHaveBeenCalled();
    expect(useProgresStore.getState().weightLog).toEqual([]);
    expect(mockSignOut).toHaveBeenCalled();
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(mockReplace).toHaveBeenCalledWith('/auth');
  });
});
