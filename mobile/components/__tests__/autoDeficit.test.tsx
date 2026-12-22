// Founder 2026-12-22 (native twin): the goal "Auto" says when it means a calorie deficit.
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  useFocusEffect: () => {},
}));

import { ObiectivGoalCard } from '../Progres/ObiectivGoalCard';
import { Step8Summary } from '../onboarding/Step8Summary';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { useProgresStore } from '../../../src/react/stores/progresStore';
import { setLocale } from '../../../src/i18n/index.js';

it.each([[70, true], [80, false]] as const)('target %s kg from 80: deficit %s', (target, deficit) => {
  localStorage.clear();
  setLocale('ro');
  useOnboardingStore.setState((s) => ({ data: { ...s.data, age: 40, sex: 'm', goal: 'auto', weight: 80, height: 180 } }));
  useProgresStore.setState((s) => ({ weightLog: [], targetObiectiv: { ...s.targetObiectiv, weightKg: target } }));
  render(<><ObiectivGoalCard /><Step8Summary data={useOnboardingStore.getState().data} /></>);
  for (const id of ['obiectiv-auto-deficit', 'onb-auto-deficit']) {
    if (deficit) expect(screen.getByTestId(id)).toHaveTextContent(/^Auto inseamna acum deficit caloric/);
    else expect(screen.queryByTestId(id)).toBeNull();
  }
});
