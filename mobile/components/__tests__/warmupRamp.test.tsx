// ══ WARM-UP REST — follows the clock, not the ticks ══════════════════════════
// Android freezes a backgrounded app's timers; the 30/45/60 s primer rest must be
// right on return (the web twin's test: WarmupRampCard.test.tsx).

import { AppState } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { WarmupRampCard } from '../Workout/WarmupRampCard';

const STEPS = [
  { kg: 50, reps: 10, pct: 50 },
  { kg: 70, reps: 6, pct: 70 },
];
let onChange: ((s: string) => void)[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  onChange = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, fn: (s: string) => void) => {
    onChange.push(fn);
    return { remove: () => { onChange = onChange.filter((f) => f !== fn); } };
  }) as never);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const comeBackAfter = (ms: number): void => {
  jest.setSystemTime(Date.now() + ms); // the clock moves, the frozen timers do not
  act(() => { [...onChange].forEach((fn) => fn('active')); });
};

it('back from the background: the time left is real, and a rest already over moves on', () => {
  const onResolved = jest.fn();
  render(<WarmupRampCard steps={STEPS} sessionKey={1} onResolved={onResolved} />);
  fireEvent.press(screen.getByTestId('warmup-step-done'));
  expect(screen.getByText(/ 30s/)).toBeTruthy();
  comeBackAfter(20_000);
  expect(screen.getByText(/ 10s/)).toBeTruthy();
  comeBackAfter(60_000);
  expect(screen.queryByTestId('warmup-rest')).toBeNull();
  expect(onResolved).not.toHaveBeenCalled(); // one rest moves one step
  fireEvent.press(screen.getByTestId('warmup-step-done'));
  comeBackAfter(60_000);
  expect(screen.queryByTestId('warmup-ramp-card')).toBeNull();
  expect(onResolved).toHaveBeenCalledTimes(1);
});
