// The Progres card over the real log and store; only the composed plan is handed in.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void | (() => void)) => jest.requireActual('react').useEffect(cb, [cb]),
}));
const mockToday = jest.fn();
const mockDay = jest.fn();
jest.mock('../../../src/react/lib/engineWrappers', () => ({
  ...jest.requireActual('../../../src/react/lib/engineWrappers'),
  getTodayWorkout: () => mockToday(),
  getWorkoutForDay: (d: number) => mockDay(d),
}));

import Progres from '../../app/app/progres';
import { WeekSetsCard } from '../Progres/WeekSetsCard';
import { contrast } from '../../lib/skins/skinColors';
import { getThemeColors } from '../../lib/theme';
import { setLocale } from '../../../src/i18n/index.js';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { useScheduleStore, defaultWeekForFrequency } from '../../../src/react/stores/scheduleStore';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';

const WEDNESDAY = new Date('2026-10-07T10:00:00');
const session = (day: string, lifts: Array<[string, number]>) => ({
  title: 'W', meta: '', ts: new Date(`2026-10-${day}T19:00:00`).getTime(),
  exercises: lifts.map(([engineName, n]) => ({
    exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 1, peakOneRM: 1,
    sets: Array.from({ length: n }, () => ({ kg: 40, reps: 10, rating: 'potrivit', timestamp: 1 })),
  })),
});
const seed = (sessions: unknown[]) => act(() => useWorkoutStore.setState({ sessionsHistory: sessions } as never));
const open = async () => {
  fireEvent.press(screen.getByTestId('week-sets-toggle'));
  await act(async () => {});
};
const label = (group: string): string => screen.getByTestId(`week-sets-${group}`).props.accessibilityLabel;
const line = (): string => screen.getByTestId('week-sets-line').props.children;

beforeEach(() => {
  jest.useFakeTimers({ now: WEDNESDAY, doNotFake: ['setTimeout', 'setImmediate', 'queueMicrotask', 'nextTick'] });
  mockToday.mockReset().mockResolvedValue({ weekSets: { piept: { 0: 6, 2: 6, 4: 4 }, spate: { 0: 5 }, 'picioare-quads': { 2: 10, 4: 11 }, biceps: { 4: 1 } } });
  mockDay.mockReset().mockResolvedValue(null);
  act(() => { setLocale('ro'); useScheduleStore.setState({ days: defaultWeekForFrequency('3') }); }); // Mon Wed Fri
  seed([session('05', [['Flat DB Press', 6], ['Lat Pulldown', 5]])]);
});
afterEach(() => { jest.useRealTimers(); act(() => useSettingsStore.setState({ theme: 'dark' })); });

it('folded: the sets done so far, and no plan is composed until it is opened', () => {
  render(<WeekSetsCard />);
  expect(line()).toBe('Serii facute: 11');
  expect(screen.queryByTestId('week-sets-detail')).toBeNull();
  expect(mockToday).not.toHaveBeenCalled();
});

it('open: part way, done and still to come, each in plain words', async () => {
  render(<WeekSetsCard />);
  await open();
  expect(line()).toBe('Serii facute: 11, urmeaza cam 32');
  expect(label('piept')).toBe('Pieptul: 6 serii facute, urmeaza cam 10');
  expect(label('spate')).toBe('Spatele: ai facut 5 serii');
  expect(screen.getByTestId('week-sets-check-spate')).toBeTruthy();
  expect(label('picioare-quads')).toBe('Quadricepsul: urmeaza cam 21 de serii');
  expect(label('biceps')).toBe('Bicepsul: urmeaza cam 1 serie');
  // Not planned and not done (an excluded muscle): no row, not a zero.
  expect(screen.queryByTestId('week-sets-triceps')).toBeNull();
});

it('the same in English', async () => {
  act(() => { setLocale('en'); });
  render(<WeekSetsCard />);
  expect(line()).toBe('Sets done: 11');
  await open();
  expect(line()).toBe('Sets done: 11, about 32 to go');
  expect(label('piept')).toMatch(/: 6 sets done, about 10 to go$/);
  expect(screen.getByText('The plan adapts after every workout, so the numbers can change.')).toBeTruthy();
  expect(label('spate')).toMatch(/: 5 sets done$/);
  expect(label('biceps')).toMatch(/: about 1 set coming up$/);
});

// His week of 14 December: one leg day, eight calf sets planned, two done, Sunday.
it('a muscle short of its week has no tick and no blame, one that reached it has', async () => {
  jest.setSystemTime(new Date('2026-10-11T10:00:00'));
  mockToday.mockResolvedValue(null);
  mockDay.mockResolvedValue({ weekSets: { piept: { 1: 7, 4: 7 }, 'picioare-quads': { 5: 6 }, gambe: { 5: 8 } } });
  act(() => { useScheduleStore.setState({ days: ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'] }); });
  seed([session('09', [['Flat DB Press', 17]]), session('10', [['Leg Press', 8], ['Seated Calf Raise Machine', 2]])]);
  render(<WeekSetsCard />);
  await open();
  expect(label('gambe')).toBe('Gambele: 2 serii saptamana asta');
  expect(screen.queryByTestId('week-sets-check-gambe')).toBeNull();
  expect(label('piept')).toBe('Pieptul: ai facut 17 serii');
  expect(screen.getByTestId('week-sets-check-piept')).toBeTruthy();
  expect(screen.getByTestId('week-sets-check-picioare-quads')).toBeTruthy();
  act(() => { setLocale('en'); });
  screen.unmount();
  render(<WeekSetsCard />);
  await open();
  expect(label('gambe')).toMatch(/: 2 sets this week$/);
});

it('one set done is in the singular, twenty take "de"', async () => {
  seed([session('05', [['Flat DB Press', 1], ['Leg Press', 20]])]);
  render(<WeekSetsCard />);
  await open();
  expect(label('piept')).toBe('Pieptul: 1 serie facuta, urmeaza cam 10');
  expect(label('picioare-quads')).toBe('Quadricepsul: 20 de serii facute, urmeaza cam 21');
  expect(screen.getByText('Planul se adapteaza dupa fiecare antrenament, asa ca numerele se pot schimba.')).toBeTruthy();
});

it('a new week invites instead of counting zeros', async () => {
  seed([]);
  render(<WeekSetsCard />);
  expect(line()).toBe('Vezi ce urmeaza saptamana asta');
  await open();
  expect(label('piept')).toBe('Pieptul: urmeaza cam 10 serii');
});

it('nothing done and no training day left this week: no card', () => {
  jest.setSystemTime(new Date('2026-10-11T10:00:00'));
  seed([]);
  render(<WeekSetsCard />);
  expect(screen.queryByTestId('week-sets')).toBeNull();
});

it('while the plan is worked out, and when it cannot be read: only what was done, no tick', async () => {
  let finish: (v: null) => void = () => {};
  mockToday.mockReturnValue(new Promise((r) => { finish = r; }));
  render(<WeekSetsCard />);
  await open();
  expect(screen.getByTestId('week-sets-loading')).toBeTruthy();
  expect(label('piept')).toBe('Pieptul: 6 serii saptamana asta');
  expect(screen.queryByTestId('week-sets-check-piept')).toBeNull();
  await act(async () => { finish(null); });
  expect(screen.getByTestId('week-sets-no-plan')).toBeTruthy();
  expect(screen.queryByTestId('week-sets-check-piept')).toBeNull();
});

it('on Progress it sits with the recovery map: gone on another tab and for classes only', () => {
  act(() => useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } })));
  render(<Progres />);
  expect(screen.getByTestId('week-sets')).toBeTruthy();
  expect(mockToday).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('focus-body'));
  expect(screen.queryByTestId('week-sets')).toBeNull();
  act(() => useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'aerobic' } })));
  expect(screen.queryByTestId('week-sets')).toBeNull();
});

// The gym look and the character themes: their own tests hold ink / ink2 on their cards.
it.each(['dark', 'light'] as const)('every text reads (%s)', async (theme) => {
  act(() => useSettingsStore.setState({ theme }));
  render(<WeekSetsCard />);
  await open();
  const { paper2 } = getThemeColors(theme);
  const texts = screen.getByTestId('week-sets').findAll((n: { type: unknown }) => n.type === 'Text');
  expect(texts.length).toBeGreaterThan(8);
  for (const n of texts) expect(contrast((StyleSheet.flatten(n.props.style) as { color: string }).color, paper2)).toBeGreaterThanOrEqual(4.5);
});
