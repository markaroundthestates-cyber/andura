// Audit 2026-12-22 (classes path) — RN twin of aerobicClassTexts.test.tsx.
import { fireEvent, render, screen } from '@testing-library/react-native';

// TDEEStrip refreshes on screen focus.
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: () => {} }));
import { CalendarHeatmap } from '../Istoric/CalendarHeatmap';
import { TDEEStrip } from '../Progres/TDEEStrip';
import { BothModeAerobicCard } from '../Antrenor/BothModeAerobicCard';
import { AerobicCoach, ClassLogger, TodayClassList } from '../Antrenor/AerobicCoach';
import { aerobicTodayIso, useAerobicStore } from '../../../src/react/stores/aerobicStore';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { setLocale } from '../../../src/i18n/index.js';

const cls = (ts: number) => ({ date: aerobicTodayIso(), type: 'zumba' as const, minutes: 60, kcal: 400, ts });

beforeEach(() => {
  setLocale('ro');
  useAerobicStore.setState({ sessions: [], lastDuration: 50, subjectiveByDate: {}, deletedTs: [] });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, frequency: '3', trainingType: 'both', weight: 60 } }));
});

describe('gym plus classes card', () => {
  it('counts the classes without turning the gym days into a class target', () => {
    useAerobicStore.setState({ sessions: [cls(1)] });
    render(<BothModeAerobicCard />);
    expect(screen.getByTestId('both-aerobic-week-val').props.children).toBe('1 clasa');
  });
});

describe('a class on a past day', () => {
  it('is not called today: neither the list nor the already-logged question', () => {
    const past = aerobicTodayIso(new Date(Date.now() - 3 * 86400000));
    useAerobicStore.setState({ sessions: [{ ...cls(1), date: past }] });
    render(<><TodayClassList dateISO={past} /><ClassLogger dateISO={past} onDone={() => {}} /></>);
    fireEvent.press(screen.getByTestId('aerobic-logger-save'));
    expect(screen.getByText('Clasele din ziua aleasa')).toBeTruthy();
    expect(screen.getByText('Ai logat deja o clasa in ziua aleasa')).toBeTruthy();
    expect(screen.queryByText('Clasele de azi')).toBeNull();
  });
});

describe('a screen left open past midnight', () => {
  afterEach(() => jest.useRealTimers());

  it.each([['aerobic-log-cta', AerobicCoach], ['both-aerobic-log-cta', BothModeAerobicCard]])('%s logs on the new day and drops yesterday from the list', (cta, Screen) => {
    jest.useFakeTimers({ now: new Date(2026, 5, 9, 23, 30) });
    useAerobicStore.setState({ sessions: [cls(Date.now())] });
    render(<Screen />);
    expect(screen.getByTestId('aerobic-today-list')).toBeTruthy();
    jest.setSystemTime(new Date(2026, 5, 10, 9, 0));
    fireEvent.press(screen.getByTestId(cta));
    expect(screen.queryByTestId('aerobic-today-list')).toBeNull();
    fireEvent.press(screen.getByTestId('aerobic-logger-save'));
    expect(useAerobicStore.getState().sessions.map((s) => s.date)).toEqual(['2026-06-09', '2026-06-10']);
  });
});

describe('calendar', () => {
  it('a day with only a class is not announced as a rest day', () => {
    useAerobicStore.setState({ sessions: [cls(1)] });
    render(<CalendarHeatmap />);
    const label = screen.getByLabelText(/clasa aerobic/).props.accessibilityLabel as string;
    expect(label).not.toMatch(/zi libera/);
  });
});

describe('calorie panel', () => {
  it('shows the gym cycle week only to someone with a gym plan', () => {
    const { unmount } = render(<TDEEStrip />);
    expect(screen.getByTestId('tdee-mesocycle-week')).toBeTruthy();
    unmount();
    useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'aerobic' } }));
    render(<TDEEStrip />);
    expect(screen.queryByTestId('tdee-mesocycle-week')).toBeNull();
  });
});
