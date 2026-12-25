// Back from the background after midnight (RN): the calories card follows the new day.
import { render, screen, act } from '@testing-library/react-native';
import { AppState } from 'react-native';

const mockFocus: { cb?: () => void } = {};
jest.mock('expo-router', () => ({
  __esModule: true,
  useLocalSearchParams: () => ({}),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (cb: () => void) => {
    mockFocus.cb = cb;
    const { useEffect } = require('react');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, like a focus
    useEffect(() => cb(), []);
  },
}));

import { TDEEStrip } from '../../../../components/Progres/TDEEStrip';
import { useNutritionStore } from '../../../../../src/react/stores/nutritionStore';

it('the calories card moves to the new day when the app returns after midnight', async () => {
  jest.useFakeTimers({ now: new Date(2027, 2, 10, 23, 0), doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
  const handlers: Array<(s: string) => void> = [];
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, h: (s: string) => void) => {
    handlers.push(h);
    return { remove: () => handlers.splice(handlers.indexOf(h), 1) };
  }) as never);
  act(() => useNutritionStore.getState().setDailyKcal('2027-03-10', 2345));
  const view = render(<TDEEStrip />);
  await act(async () => {});
  expect(screen.queryByText(/2.345/)).toBeTruthy();
  jest.setSystemTime(new Date(2027, 2, 11, 7, 0));
  await act(async () => handlers.forEach((h) => h('active')));
  expect(screen.queryByText(/2.345/)).toBeNull();
  view.unmount();
  expect(handlers).toHaveLength(0);
  spy.mockRestore();
  jest.useRealTimers();
});
