// ══ REST ALERT — sign out / reset data during a rest ═════════════════════════
// The alert is scheduled in the OS: emptying the stores from the account screens left it
// there, so the phone said "rest is over" to someone signed out. Real screens, real stores.

import { AppState } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('../../../../global.css', () => ({}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont/logout-confirm',
  Stack: () => null,
}));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('../../../../lib/updates', () => ({ runLaunchUpdateCheck: jest.fn() }));
jest.mock('../../../../lib/healthConnect', () => ({ syncHealthConnect: jest.fn(async () => {}) }));
jest.mock('../../../../lib/nativePush', () => ({ disableNativePush: jest.fn(async () => {}), installNativePush: jest.fn() }));
jest.mock('../../../../lib/googleAuth', () => ({ signOutNativeGoogle: jest.fn(async () => {}) }));
jest.mock('../../../../../src/react/lib/reactBoot', () => ({ runReactBoot: jest.fn(async () => {}) }));

import * as Notifications from 'expo-notifications';
import RootLayout from '../../../_layout';
import LogoutConfirm from '../logout-confirm';
import ResetDataConfirm from '../reset-data-confirm';
import { REST_NOTIF_ID, scheduleRestEndNotification } from '../../../../lib/restNotification';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';

/** The OS side: what is still waiting to fire. */
const pending = new Set<string>();
const flush = async (): Promise<void> => { await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); };

beforeEach(async () => {
  pending.clear();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: () => {} } as never);
  (Notifications.scheduleNotificationAsync as jest.Mock).mockImplementation(async (n: { identifier: string }) => { pending.add(n.identifier); });
  (Notifications.cancelScheduledNotificationAsync as jest.Mock).mockImplementation(async (id: string) => { pending.delete(id); });
  // The app is up; the user left the workout screen mid-rest for the account tab.
  render(<RootLayout />);
  await flush();
  useWorkoutStore.getState().startSession(Date.now() - 60_000);
  useWorkoutStore.getState().setRestState({ restEndsAt: Date.now() + 90_000, restInitialSec: 90, pendingAdvance: false, phase: 'rest' });
  await scheduleRestEndNotification(90);
  expect([...pending]).toEqual([REST_NOTIF_ID]);
});
afterEach(() => { jest.restoreAllMocks(); });

it('sign out during a rest: the alert goes too', async () => {
  render(<LogoutConfirm />);
  fireEvent.press(screen.getByTestId('logout-confirm-accept'));
  await flush();
  expect(useWorkoutStore.getState().sessionStart).toBeNull();
  expect([...pending]).toEqual([]);
});

it('reset data during a rest: the alert goes too', async () => {
  render(<ResetDataConfirm />);
  fireEvent.press(screen.getByTestId('reset-confirm-accept'));
  await flush();
  expect([...pending]).toEqual([]);
});

it('a rest that ran out with the app away keeps its alert', async () => {
  (AppState as { currentState: unknown }).currentState = 'background';
  useWorkoutStore.getState().setRestState({ restEndsAt: Date.now() - 5, restInitialSec: 90, pendingAdvance: false });
  useWorkoutStore.getState().setRestState({ restEndsAt: null, restInitialSec: 0, pendingAdvance: false, phase: 'logging' });
  await flush();
  expect([...pending]).toEqual([REST_NOTIF_ID]);
});
