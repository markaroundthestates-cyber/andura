// Audit 2026-12-22 (classes path): the steps describe what this user will get.
import { fireEvent, render, screen } from '@testing-library/react-native';

let mockStep = '5';
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (to: string) => mockPush(to), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  useLocalSearchParams: () => ({ step: mockStep }),
  Redirect: () => null,
}));

import Onboarding from '../../../app/onboarding/[step]';
import { useOnboardingStore } from '../../../../src/react/stores/onboardingStore';
import { setLocale } from '../../../../src/i18n/index.js';

const DATA = { age: 38, sex: 'f', goal: 'slabire', frequency: '3', experience: 'incepator', weight: 71, height: 165 } as const;

it.each([['5', 'both', 'Zilele de sala pe saptamana. Clasele le loghezi separat, cand le faci.'], ['7', 'aerobic', 'Din ea estimam caloriile de care ai nevoie si pe cele arse la clase.'], ['7', 'gym', 'Ne ajuta sa alegem greutati potrivite si sa calculam caloriile.']] as const)('step %s, %s', (step, trainingType, text) => {
  setLocale('ro');
  mockStep = step;
  useOnboardingStore.setState((s) => ({ completed: false, data: { ...s.data, ...DATA, trainingType } }));
  render(<Onboarding />);
  expect(screen.getByText(text)).toBeTruthy();
});

// Founder 2026-12-22: classes only is not asked what only shapes a gym plan (PWA).
it.each([['5', 'aerobic', 7], ['8', 'aerobic', 10], ['5', 'both', 6], ['8', 'gym', 9]] as const)('after step %s, %s goes to %s', (step, trainingType, to) => {
  mockStep = step;
  mockPush.mockClear();
  useOnboardingStore.setState((s) => ({ completed: false, data: { ...s.data, ...DATA, trainingType } }));
  render(<Onboarding />);
  fireEvent.press(screen.getByTestId('onb-next'));
  expect(mockPush).toHaveBeenCalledWith(`/onboarding/${to}`);
});
