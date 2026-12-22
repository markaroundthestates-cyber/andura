// Metabolic screen (APK): the row in Progress follows the flags, each state says its
// message, and nothing about the rate or the models ever reaches the screen.
import { act, fireEvent, render, screen } from '@testing-library/react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  __esModule: true,
  useLocalSearchParams: () => ({}),
  router: { push: (p: string) => mockPush(p), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => cb(), [cb]);
  },
}));
let mockView: unknown;
let mockOn = false;
jest.mock('../../../../../src/react/lib/metabolicScreen', () => ({
  readMetabolicView: () => mockView,
  isMetabolicScreenOn: () => mockOn,
}));
let mockProgress: unknown = null;
jest.mock('../../../../../src/react/lib/metabolicLedger', () => ({ ledgerProgress: () => mockProgress }));

import Metabolic from '../metabolic';
import Progres from '../index';
import { kv } from '../../../../../src/storage/kv';

async function open(view: unknown): Promise<void> {
  mockView = view;
  render(<Metabolic />);
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}

// The plain classic look, kept behind classic_gym_look_v1 (the gym look: gymLook.test).
beforeEach(() => kv.setItem('_devFlags', JSON.stringify({ classic_gym_look_v1: false })));

beforeEach(() => mockPush.mockClear());

it('the row is there only when the screen is on, and opens it', () => {
  mockOn = false;
  render(<Progres />);
  expect(screen.queryByTestId('cta-metabolic')).toBeNull();
  screen.unmount();
  mockOn = true;
  render(<Progres />);
  fireEvent.press(screen.getByTestId('cta-metabolic'));
  expect(mockPush).toHaveBeenCalledWith('/app/progres/metabolic');
});

it('estimate: number, range, explanation on tap, way to the events', async () => {
  await open({ kind: 'estimate', kcal: 1770, range: { lo: 1520, hi: 2020 }, weighIns: 8, foodDays: 27, heldDate: null });
  expect(screen.getByText('About 1770 kcal a day keeps your weight steady')).toBeTruthy();
  expect(screen.getByText('Likely between 1520 and 2020.')).toBeTruthy();
  expect(screen.queryAllByText(/B2|Kalman|MAE|per week|progres\.metabolic/i)).toEqual([]);
  expect(screen.queryByTestId('metabolic-sure-body')).toBeNull();
  fireEvent.press(screen.getByTestId('metabolic-sure'));
  expect(screen.getByTestId('metabolic-sure-body')).toBeTruthy();
  fireEvent.press(screen.getByTestId('metabolic-changed'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/app/cont/settings-prefs', params: { section: 'events' } });
});

it('the test in the background: only how far it is, inside the explanation', async () => {
  mockProgress = { done: 3, needed: 12 };
  await open({ kind: 'estimate', kcal: 1770, range: null, weighIns: 8, foodDays: 27, heldDate: null });
  expect(screen.queryByTestId('metabolic-testing')).toBeNull();
  fireEvent.press(screen.getByTestId('metabolic-sure'));
  expect(screen.getByTestId('metabolic-testing').props.children).toContain('3 of 12 checks done');
  mockProgress = null;
});

it('unknown range, adjusting, paused, thin and need each say why', async () => {
  await open({ kind: 'estimate', kcal: 1770, range: null, weighIns: 4, foodDays: 21, heldDate: '2026-12-14' });
  expect(screen.getByTestId('metabolic-range').props.children).toBe("We can't tell the range yet.");
  expect(screen.getByTestId('metabolic-held').props.children).toContain('14/12/2026');
  screen.unmount();
  await open({ kind: 'adjusting', last: { kcal: 1810, date: '2026-12-11' }, heldDate: null });
  expect(screen.getByTestId('metabolic-last').props.children).toBe('Last stable estimate: 1810 kcal, 11/12/2026.');
  expect(screen.queryByTestId('metabolic-sure')).toBeNull();
  screen.unmount();
  await open({ kind: 'paused', heldDate: null });
  expect(screen.getByText('Estimate on hold')).toBeTruthy();
  screen.unmount();
  await open({ kind: 'thin', heldDate: null });
  expect(screen.getByText(/too thin for an estimate/)).toBeTruthy();
  screen.unmount();
  await open({ kind: 'need', foodDays: 5, weighIns: 0, heldDate: null });
  expect(screen.getByTestId('metabolic-need-food')).toBeTruthy();
  expect(screen.queryByTestId('metabolic-need-weigh-ins')).toBeNull();
});
