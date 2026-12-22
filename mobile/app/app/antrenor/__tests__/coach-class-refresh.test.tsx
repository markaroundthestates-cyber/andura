// Audit 2026-12-22 (classes path): in gym plus classes a class logged on the Coach screen
// changes what is recovering, so today's plan is composed again without leaving the tab.
import { act, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor',
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => cb(), [cb]);
  },
}));

import Antrenor from '../index';
import * as coachDirector from '../../../../../src/react/lib/coachDirectorAggregate';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { aerobicTodayIso, useAerobicStore } from '../../../../../src/react/stores/aerobicStore';

it('logging a class composes today again', async () => {
  const spy = jest.spyOn(coachDirector, 'getCoachToday').mockResolvedValue({ isRestDay: false, plannedWorkout: null, readiness: null, patternsBanner: [], alerts: [] } as never);
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'both' } }));
  render(<Antrenor />);
  await waitFor(() => expect(spy).toHaveBeenCalled());
  const before = spy.mock.calls.length;
  act(() => { useAerobicStore.getState().logClass({ date: aerobicTodayIso(), type: 'spinning', minutes: 60, weightKg: 80 }); });
  await waitFor(() => expect(spy.mock.calls.length).toBe(before + 1));
});
