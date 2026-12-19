// Profile save and the weight log (RN): the form starts from the CURRENT weight, not
// the onboarding one.
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont',
}));

import SettingsProfile from '../settings-profile';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { useProgresStore } from '../../../../../src/react/stores/progresStore';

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

  it('shows the logged weight and a save without a weight edit leaves the log alone', () => {
    render(<SettingsProfile />);
    expect(screen.getByTestId('profile-weight-input').props.value).toBe('95');
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useProgresStore.getState().weightLog).toEqual([{ kg: 95, date: today, ts: 1 }]);
  });

  it('a weigh-in imported while the form is open is not overwritten by the one it opened with', () => {
    render(<SettingsProfile />);
    act(() => useProgresStore.setState({ weightLog: [{ kg: 93.8, date: '2026-01-05', ts: 2 }] }));
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useProgresStore.getState().weightLog).toEqual([{ kg: 93.8, date: '2026-01-05', ts: 2 }]);
    // A real edit is still logged.
    fireEvent.changeText(screen.getByTestId('profile-weight-input'), '92');
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useProgresStore.getState().weightLog.find((e) => e.date === today)?.kg).toBe(92);
  });
});
