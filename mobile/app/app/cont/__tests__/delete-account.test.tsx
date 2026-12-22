// ══ DELETE ACCOUNT — the phone is wiped only once the cloud side is done ════
// PWA DeleteAccountConfirm parity: the deletion marker must reach the account
// and the public desktop feed must be taken down BEFORE the local wipe +
// sign-out; otherwise the screen surfaces a retry and nothing is erased. The
// restore screen's "delete now" takes the feed down the same way.

import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont/delete-account-confirm',
}));

const mockSignOut = jest.fn();
let mockFresh = true;
jest.mock('../../../../../src/auth.js', () => ({
  ...jest.requireActual('../../../../../src/auth.js'),
  isAuthFresh: () => mockFresh,
  getAuthState: () => ({ uid: 'u1' }),
  signOut: () => mockSignOut(),
}));
const mockMark = jest.fn(async () => true);
const mockReadMarker = jest.fn(async () => null as null | { requestedAt: number });
const mockHardDelete = jest.fn(async () => true);
jest.mock('../../../../../src/react/lib/accountDeletion', () => ({
  ...jest.requireActual('../../../../../src/react/lib/accountDeletion'),
  markAccountForDeletion: () => mockMark(),
  readDeletionMarker: () => mockReadMarker(),
  hardDeleteCloudUser: () => mockHardDelete(),
}));
const mockFeedOff = jest.fn(async () => true);
jest.mock('../../../../../src/react/lib/desktopFeed', () => ({
  ...jest.requireActual('../../../../../src/react/lib/desktopFeed'),
  disableDesktopFeed: () => mockFeedOff(),
}));

const mockWithdraw = jest.fn(async () => undefined);
jest.mock('../../../../../src/react/lib/partner', () => ({
  ...jest.requireActual('../../../../../src/react/lib/partner'),
  withdrawShared: () => mockWithdraw(),
}));

import { router } from 'expo-router';
import DeleteAccountConfirm from '../delete-account-confirm';
import RestoreAccount from '../restore-account';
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
    mockMark.mockClear();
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
    expect(mockWithdraw).toHaveBeenCalledTimes(1);
    expect(useProgresStore.getState().weightLog).toEqual([]);
    expect(mockSignOut).toHaveBeenCalled();
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(mockReplace).toHaveBeenCalledWith('/auth');
  });

  it('an old sign-in goes to the sign-in screen with the reason, so it can come back here', async () => {
    mockFresh = false;
    render(<DeleteAccountConfirm />);
    await pressDelete();
    mockFresh = true;
    expect(mockMark).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/auth?reason=delete');
  });

  it('while it runs: it says so, a second tap does nothing and there is no way out', async () => {
    mockMark.mockClear();
    let done: (v: boolean) => void = () => {};
    mockMark.mockImplementation(() => new Promise<boolean>((r) => { done = r; }));
    render(<DeleteAccountConfirm />);
    await pressDelete();
    expect(screen.getByText(t('confirm.deleteAccount.busyCta'))).toBeTruthy();
    await pressDelete();
    fireEvent.press(screen.getByTestId('delete-confirm-cancel'));
    fireEvent.press(screen.getByTestId('delete-confirm-back'));
    expect(mockMark).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
    await act(async () => { done(false); });
    expect(screen.queryByText(t('confirm.deleteAccount.busyCta'))).toBeNull();
    expect(screen.getByTestId('delete-confirm-error')).toBeTruthy();
  });
});

describe('RestoreAccount "delete now" — the desktop feed goes down first', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReplace.mockClear();
    mockSignOut.mockClear();
    mockHardDelete.mockClear();
    mockFeedOff.mockImplementation(async () => true);
    useAppStore.getState().setAuthenticated(true);
    useAppStore.getState().setPendingDeletionRestore({ requestedAt: Date.now(), expired: false });
    useProgresStore.setState({ weightLog: [{ kg: 86.5, date: '2026-12-18', ts: 1 }] });
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  async function pressDeleteNow(): Promise<void> {
    await act(async () => {
      fireEvent.press(screen.getByTestId('restore-account-delete-now'));
    });
  }

  it('while it deletes: a second tap or Back does nothing', async () => {
    mockFeedOff.mockClear();
    mockFeedOff.mockImplementation(() => new Promise<boolean>(() => {}));
    render(<RestoreAccount />);
    await pressDeleteNow();
    expect(screen.getByText(t('confirm.deleteAccount.busyCta'))).toBeTruthy();
    await pressDeleteNow();
    fireEvent.press(screen.getByTestId('restore-account-restore'));
    fireEvent.press(screen.getByTestId('restore-account-back'));
    expect(mockFeedOff).toHaveBeenCalledTimes(1);
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('feed not taken down → retry error, no purge, still signed in', async () => {
    mockFeedOff.mockImplementation(async () => false);
    render(<RestoreAccount />);
    await pressDeleteNow();

    expect(screen.getByTestId('restore-account-error')).toBeTruthy();
    expect(mockHardDelete).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('feed down → purges the account, wipes every store (progres too), signs out', async () => {
    render(<RestoreAccount />);
    await pressDeleteNow();

    expect(screen.queryByTestId('restore-account-error')).toBeNull();
    expect(mockHardDelete).toHaveBeenCalled();
    expect(useProgresStore.getState().weightLog).toEqual([]);
    expect(mockSignOut).toHaveBeenCalled();
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(mockReplace).toHaveBeenCalledWith('/auth');
  });
});
