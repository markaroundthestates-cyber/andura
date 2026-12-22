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
let mockUserPath: string | null = 'users/u1';
const mockFlushPush = jest.fn(async () => true);
const mockFlushStores = jest.fn(async (_now?: boolean) => true);
jest.mock('../../../../../src/firebase.js', () => ({
  ...jest.requireActual('../../../../../src/firebase.js'),
  hasPendingPush: () => mockOwesFirebase,
  flushPendingPush: () => mockFlushPush(),
  getUserPath: () => mockUserPath,
}));
jest.mock('../../../../../src/react/lib/storeSync', () => ({
  ...jest.requireActual('../../../../../src/react/lib/storeSync'),
  hasPendingStorePushes: () => mockOwesStores,
  flushPendingStorePushes: (now?: boolean) => mockFlushStores(now),
}));
jest.mock('../../../../lib/nativePush', () => ({ disableNativePush: jest.fn(async () => {}) }));
jest.mock('../../../../lib/googleAuth', () => ({ signOutNativeGoogle: jest.fn(async () => {}) }));
const mockLeaveLive = jest.fn(async () => {});
jest.mock('../../../../../src/react/lib/liveSession', () => ({
  ...jest.requireActual('../../../../../src/react/lib/liveSession'),
  leaveLive: () => mockLeaveLive(),
}));

import { router } from 'expo-router';
import LogoutConfirm from '../logout-confirm';
import { useAppStore } from '../../../../../src/react/stores/appStore';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useMetabolicStore } from '../../../../../src/react/stores/metabolicStore';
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

  it('friends in a live session are told before the sign-out', async () => {
    let signedInThen = false;
    mockLeaveLive.mockImplementationOnce(async () => { signedInThen = useAppStore.getState().isAuthenticated; });
    render(<LogoutConfirm />);
    await pressAccept();
    expect(signedInThen).toBe(true);
    expect(useAppStore.getState().isAuthenticated).toBe(false);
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

  it('a second tap while the push token is being removed does not sign out twice', async () => {
    const { disableNativePush } = jest.requireMock('../../../../lib/nativePush') as { disableNativePush: jest.Mock };
    disableNativePush.mockImplementationOnce(() => new Promise(() => {}));
    render(<LogoutConfirm />);
    await pressAccept();
    await pressAccept();
    await act(async () => { jest.advanceTimersByTime(3000); });
    expect(mockReplace.mock.calls.filter((c) => c[0] === '/auth')).toHaveLength(1);
  });

  it('Cancel tapped while the push token is being removed keeps the account signed in', async () => {
    const { disableNativePush } = jest.requireMock('../../../../lib/nativePush') as { disableNativePush: jest.Mock };
    disableNativePush.mockImplementationOnce(() => new Promise(() => {}));
    render(<LogoutConfirm />);
    await pressAccept();
    await act(async () => {
      fireEvent.press(screen.getByTestId('logout-confirm-cancel'));
    });
    await act(async () => { jest.advanceTimersByTime(3000); });
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(mockReplace).not.toHaveBeenCalledWith('/auth');
  });

  it('leaving with the phone Back button while saving keeps the account signed in', async () => {
    mockOwesStores = true;
    mockFlushStores.mockImplementationOnce(async () => {
      await new Promise((r) => setTimeout(r, 1000));
      mockOwesStores = false;
      return true;
    });
    const { unmount } = render(<LogoutConfirm />);
    await pressAccept();
    unmount();
    await act(async () => { await jest.advanceTimersByTimeAsync(5000); });
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(mockReplace).not.toHaveBeenCalledWith('/auth');
  });

  it('nothing of the account stays in memory for the next one to sign in', async () => {
    useWorkoutStore.setState({ deletedSessionTs: [111], abandonedSession: { sessionStart: 1 } as never });
    useMetabolicStore.setState({ forecasts: [{ id: 'a' } as never], scores: [{ id: 'a' } as never] });
    render(<LogoutConfirm />);
    await pressAccept();
    expect(useWorkoutStore.getState().deletedSessionTs).toEqual([]);
    expect(useWorkoutStore.getState().abandonedSession).toBeNull();
    expect(useMetabolicStore.getState().forecasts).toEqual([]);
    expect(useMetabolicStore.getState().scores).toEqual([]);
  });
});

it('no account: the screen says the workouts are only on this phone', () => {
  mockUserPath = null;
  render(<LogoutConfirm />);
  expect(screen.getByText(t('confirm.logout.noAccount1'))).toBeTruthy();
  expect(screen.getByText(t('confirm.logout.noAccount2'))).toBeTruthy();
  expect(screen.queryByText(t('confirm.logout.body1'))).toBeNull();
  mockUserPath = 'users/u1';
});
