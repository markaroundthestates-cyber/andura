// ══ LOGOUT — flush before the local wipe (PWA LogoutConfirm parity) ══════════
// Sign-out wipes every local copy, so data still owed to the account must leave
// first: a pending push is flushed (bounded) before the wipe, and when the cloud
// is still owed data (offline) the screen warns + asks instead of signing out.

import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont/logout-confirm',
}));

let mockOwesFirebase = false;
let mockOwesStores = false;
const mockFlushPush = jest.fn(async () => true);
const mockFlushStores = jest.fn(async (_now?: boolean) => true);
jest.mock('../../../../../src/firebase.js', () => ({
  ...jest.requireActual('../../../../../src/firebase.js'),
  hasPendingPush: () => mockOwesFirebase,
  flushPendingPush: () => mockFlushPush(),
  getUserPath: () => 'users/u1',
}));
jest.mock('../../../../../src/react/lib/storeSync', () => ({
  ...jest.requireActual('../../../../../src/react/lib/storeSync'),
  hasPendingStorePushes: () => mockOwesStores,
  flushPendingStorePushes: (now?: boolean) => mockFlushStores(now),
}));
jest.mock('../../../../lib/nativePush', () => ({ disableNativePush: jest.fn(async () => {}) }));
jest.mock('../../../../lib/googleAuth', () => ({ signOutNativeGoogle: jest.fn(async () => {}) }));

import { router } from 'expo-router';
import LogoutConfirm from '../logout-confirm';
import { useAppStore } from '../../../../../src/react/stores/appStore';
import { t } from '../../../../../src/i18n/index.js';

const mockReplace = router.replace as jest.Mock;

async function pressAccept(): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByTestId('logout-confirm-accept'));
  });
}

describe('LogoutConfirm — pending sync is flushed before the wipe', () => {
  // The flush / push-unregister races carry a bounded timeout; fake timers keep
  // those losers from holding the worker open after the suite.
  beforeEach(() => {
    jest.useFakeTimers();
    mockReplace.mockClear();
    mockFlushPush.mockClear();
    mockFlushStores.mockClear();
    mockOwesFirebase = false;
    mockOwesStores = false;
    useAppStore.getState().setAuthenticated(true);
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('flushes the pending pushes, then signs out once the cloud has everything', async () => {
    mockOwesStores = true;
    mockFlushStores.mockImplementationOnce(async () => {
      mockOwesStores = false;
      return true;
    });
    render(<LogoutConfirm />);
    await pressAccept();

    expect(mockFlushPush).toHaveBeenCalled();
    expect(mockFlushStores).toHaveBeenCalledWith(true);
    expect(screen.queryByTestId('logout-unsynced')).toBeNull();
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(mockReplace).toHaveBeenCalledWith('/auth');
  });

  it('still owed data (offline) → warns and keeps the user signed in until "sign out anyway"', async () => {
    mockOwesFirebase = true;
    mockFlushPush.mockImplementation(async () => false);
    render(<LogoutConfirm />);
    await pressAccept();

    expect(screen.getByTestId('logout-unsynced')).toBeTruthy();
    expect(screen.getByText(t('confirm.logout.acceptAnywayCta'))).toBeTruthy();
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(mockReplace).not.toHaveBeenCalled();

    // Second, explicit tap signs out without re-flushing.
    mockFlushPush.mockClear();
    await pressAccept();
    expect(mockFlushPush).not.toHaveBeenCalled();
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(mockReplace).toHaveBeenCalledWith('/auth');
  });

  it('nothing pending → signs out straight away, no flush', async () => {
    render(<LogoutConfirm />);
    await pressAccept();
    expect(mockFlushPush).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/auth');
  });
});
