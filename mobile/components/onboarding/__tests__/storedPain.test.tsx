// Founder 2026-12-22: "Nu am nicio problema" with pain stored from before asks what happens to it.
import { fireEvent, render, screen } from '@testing-library/react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (to: string) => mockPush(to), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  useLocalSearchParams: () => ({ step: '9' }),
  Redirect: () => null,
}));

import Onboarding from '../../../app/onboarding/[step]';
import { useOnboardingStore } from '../../../../src/react/stores/onboardingStore';
import { recordPainReport, storedPainReports } from '../../../../src/engine/injuredDayCap.js';
import { setLocale } from '../../../../src/i18n/index.js';

it.each([['delete', 0], ['keep', 1]] as const)('%s', (answer, left) => {
  localStorage.clear();
  setLocale('ro');
  mockPush.mockClear();
  useOnboardingStore.getState().reset();
  recordPainReport('genunchi-drept', 2, Date.now() - 1000, 'onboarding');
  render(<Onboarding />);
  expect(screen.getByText(/Ai notat inainte: Genunchi\./)).toBeTruthy();
  fireEvent.press(screen.getByTestId('onb-next'));
  expect(mockPush).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId(`onb-stored-pain-${answer}`));
  expect(mockPush).toHaveBeenCalledWith('/onboarding/10');
  expect(storedPainReports()).toHaveLength(left);
});
