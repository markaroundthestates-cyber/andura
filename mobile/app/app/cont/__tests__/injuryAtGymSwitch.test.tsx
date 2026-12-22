// Classes only never saw the injury step: adding the gym in Profil asks it before Save (RN).
import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont',
}));

import SettingsProfile from '../settings-profile';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { storedPainReports } from '../../../../../src/engine/injuredDayCap.js';

it('classes only -> both: Save waits for the injury answer, a lower back turns the refusal on', () => {
  act(() => useOnboardingStore.setState((s) => ({
    data: { ...s.data, age: 35, weight: 80, height: 180, sex: 'm', goal: 'masa', frequency: '3', experience: null, trainingType: 'aerobic' },
    completed: true, completedAt: 1,
  })));
  render(<SettingsProfile />);
  expect(screen.queryByTestId('profile-injury-ask')).toBeNull();
  fireEvent.press(screen.getByTestId('profile-training-type-select-both'));
  fireEvent.press(screen.getByTestId('settings-profile-save'));
  expect(useOnboardingStore.getState().data.trainingType).toBe('aerobic');

  fireEvent.press(screen.getByTestId('onb-injury-lombar'));
  fireEvent.press(screen.getByTestId('settings-profile-save'));
  expect(useOnboardingStore.getState().data).toMatchObject({ trainingType: 'both', injury: 'lombar', refusedPatterns: ['lumbar'] });
  expect(storedPainReports()).toMatchObject([{ region: 'lombar' }]);
  expect(screen.queryByTestId('profile-injury-ask')).toBeNull();
});
