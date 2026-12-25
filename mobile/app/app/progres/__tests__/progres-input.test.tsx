// Progres typed inputs (RN): the goal date is free text here (a date picker on the web),
// so a half-typed date must not erase the saved one; the keypad may offer a comma.
import { render, screen, fireEvent, act } from '@testing-library/react-native';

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

import { ObiectivCard } from '../../../../components/Progres/ObiectivCard';
import LogWeight from '../log-weight';
import { useProgresStore } from '../../../../../src/react/stores/progresStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';

beforeEach(() => {
  act(() => {
    useOnboardingStore.setState((s) => ({ data: { ...s.data, age: 35, weight: 95, height: 180, sex: 'm' } }));
    useProgresStore.setState({ weightLog: [], targetObiectiv: { weightKg: 85, month: '2027-06-15' } });
  });
});

const month = () => useProgresStore.getState().targetObiectiv.month;

it('a half-typed or impossible goal date keeps the saved date', () => {
  render(<ObiectivCard />);
  const input = screen.getByTestId('obiectiv-target-month-input');
  fireEvent(input, 'focus');
  for (const v of ['15/06/202', '99/99/2027', '31/02/2027']) {
    fireEvent.changeText(input, v);
    expect(month()).toBe('2027-06-15');
  }
  fireEvent.changeText(input, '20/07/2027');
  expect(month()).toBe('2027-07-20');
  fireEvent.changeText(input, '');
  expect(month()).toBeNull();
});

it('a target weight typed with a comma keeps its decimal', () => {
  render(<ObiectivCard />);
  fireEvent.changeText(screen.getByTestId('obiectiv-target-weight-input'), '82,5');
  expect(useProgresStore.getState().targetObiectiv.weightKg).toBe(82.5);
});

it('a logged weight typed with a comma keeps its decimal', () => {
  render(<LogWeight />);
  fireEvent.changeText(screen.getByTestId('weight-kg-input'), '82,5');
  expect(screen.getByTestId('weight-kg-input').props.value).toBe('82.5');
});
