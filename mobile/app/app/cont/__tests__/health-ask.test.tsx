// Tapping "Health Connect" says what is read and where it goes BEFORE the system permission.
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont/settings-prefs',
  useLocalSearchParams: () => ({}),
}));
const mockMissing = jest.fn(async () => true);
const mockSync = jest.fn(async (_o?: { requestIfMissing?: boolean }) => ({ ok: true, addedWeight: 0, addedKcal: 0 }));
jest.mock('../../../../lib/healthConnect', () => ({
  healthPermissionMissing: () => mockMissing(),
  syncHealthConnect: (o?: { requestIfMissing?: boolean }) => mockSync(o),
}));

import SettingsPrefs from '../settings-prefs';

async function tap(id: string): Promise<void> {
  await act(async () => { fireEvent.press(screen.getByTestId(id)); });
}

beforeEach(() => { mockSync.mockClear(); mockMissing.mockImplementation(async () => true); });

it('explains first, then asks', async () => {
  render(<SettingsPrefs />);
  await tap('advanced-health-connect');
  expect(screen.getByTestId('health-connect-ask')).toBeTruthy();
  expect(mockSync).not.toHaveBeenCalled();
  await tap('health-connect-ask-continue');
  expect(mockSync).toHaveBeenCalledWith({ requestIfMissing: true });
  expect(screen.queryByTestId('health-connect-ask')).toBeNull();
});

it('"Not now" never opens the permission screen', async () => {
  render(<SettingsPrefs />);
  await tap('advanced-health-connect');
  await tap('health-connect-ask-later');
  expect(mockSync.mock.calls).toEqual([[{ requestIfMissing: false }]]);
  expect(screen.queryByTestId('health-connect-ask')).toBeNull();
});

it('with every permission granted it just syncs', async () => {
  mockMissing.mockImplementation(async () => false);
  render(<SettingsPrefs />);
  await tap('advanced-health-connect');
  expect(screen.queryByTestId('health-connect-ask')).toBeNull();
  expect(mockSync).toHaveBeenCalledWith({ requestIfMissing: true });
});
