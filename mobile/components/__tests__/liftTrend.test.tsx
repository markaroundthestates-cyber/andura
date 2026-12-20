import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { LiftTrendCard } from '../Progres/LiftTrendCard';

let mockView: unknown = null;
jest.mock('../../../src/react/lib/liftTrends', () => ({ readLiftTrends: () => mockView }));
jest.mock('../../../src/i18n/index.js', () => ({
  getCurrentLocale: () => 'en',
  t: (key: string, v?: Record<string, unknown>) => (v ? `${key} ${JSON.stringify(v)}` : key),
}));

const lift = (status: string, pct: number, extra = {}) => ({
  ex: status, name: `Lift ${status}`, status, pct, sessions: 6, sinceBestWeeks: 0,
  from: { kg: 50, reps: 8 }, to: { kg: 52.5, reps: 8 }, ...extra,
});

beforeEach(() => { mockView = null; });

it('nothing to show: no card', () => {
  render(<LiftTrendCard />);
  expect(screen.queryByTestId('lift-trend')).toBeNull();
});

it('folded to its counts, open on tap with the real kg x reps', () => {
  mockView = { cut: false, lifts: [lift('up', 6.4), lift('holding', 0.5), lift('down', -7.5, { sinceBestWeeks: 5 })] };
  render(<LiftTrendCard />);
  expect(screen.getByTestId('lift-trend-summary').props.children).toBe('bodyComp.liftTrend.summary {"up":1,"holding":1,"down":1}');
  expect(screen.queryByTestId('lift-trend-up')).toBeNull();
  fireEvent.press(screen.getByTestId('lift-trend-toggle'));
  expect(screen.getByText('bodyComp.liftTrend.up {"pct":6}')).toBeTruthy();
  expect(screen.getByText('bodyComp.liftTrend.down {"pct":8}')).toBeTruthy();
  expect(screen.getAllByText(/"toKg":"52.5"/)).toHaveLength(3);
  expect(screen.getByText(/bodyComp.liftTrend.since \{"weeks":5\}/)).toBeTruthy();
});

it('on a cut, holding is a win and a drop is expected', () => {
  mockView = { cut: true, lifts: [lift('holding', 0), lift('down', -4)] };
  render(<LiftTrendCard />);
  fireEvent.press(screen.getByTestId('lift-trend-toggle'));
  expect(screen.getByText('bodyComp.liftTrend.holdingCut')).toBeTruthy();
  expect(screen.getByText('bodyComp.liftTrend.downCut {"pct":4}')).toBeTruthy();
});
