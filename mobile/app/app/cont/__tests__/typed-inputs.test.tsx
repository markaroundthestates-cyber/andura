// Typed values in Account (RN has no native number/time inputs): decimals survive
// typing, also with a comma, and a half-typed time is never saved.
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont',
}));

import SettingsProfile from '../settings-profile';
import SettingsNotifications from '../settings-notifications';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { useProgresStore } from '../../../../../src/react/stores/progresStore';
import { useSettingsStore } from '../../../../../src/react/stores/settingsStore';

const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

describe('SettingsProfile weight', () => {
  beforeEach(() => {
    act(() => {
      useOnboardingStore.setState((s) => ({ data: { ...s.data, age: 35, weight: 110, height: 180, sex: 'm' }, completedAt: 1 }));
      useProgresStore.setState({ weightLog: [{ kg: 95, date: today, ts: 1 }], bodyData: [] });
    });
  });

  it.each([['94.', '94.5'], ['94,', '94,5']])('a decimal weight can be typed (%s)', (a, b) => {
    render(<SettingsProfile />);
    fireEvent.changeText(screen.getByTestId('profile-weight-input'), a);
    expect(screen.getByTestId('profile-weight-input').props.value).toBe('94.');
    fireEvent.changeText(screen.getByTestId('profile-weight-input'), b);
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useProgresStore.getState().weightLog[0]?.kg).toBe(94.5);
  });

  it('a waist typed with a comma is saved', () => {
    render(<SettingsProfile />);
    fireEvent.changeText(screen.getByTestId('profile-waist-input'), '85,5');
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useProgresStore.getState().bodyData.at(-1)?.waistCm).toBe(85.5);
  });
});

describe('SettingsNotifications reminder time', () => {
  it('a half-typed time never replaces the saved one', () => {
    act(() => useSettingsStore.setState({ notificationsEnabled: true, notificationTime: '18:00' }));
    render(<SettingsNotifications />);
    const input = () => screen.getByTestId('notif-time-input');
    fireEvent.changeText(input(), '18:0');
    expect(useSettingsStore.getState().notificationTime).toBe('18:00');
    expect(input().props.value).toBe('18:0');
    fireEvent(input(), 'blur');
    expect(input().props.value).toBe('18:00');
    fireEvent.changeText(input(), '19:30');
    expect(useSettingsStore.getState().notificationTime).toBe('19:30');
  });
});
