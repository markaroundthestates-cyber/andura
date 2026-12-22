// Audit 2026-12-22 (classes path) — what the class card and the class list say.
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TDEEStrip } from '../../../components/Progres/TDEEStrip';
import { MemoryRouter } from 'react-router-dom';
import { Istoric } from '../../../routes/screens/istoric/Istoric';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { BothModeAerobicCard } from '../../../components/Antrenor/BothModeAerobicCard';
import { AerobicCoach, ClassLogger, TodayClassList } from '../../../components/Antrenor/AerobicCoach';
import { aerobicTodayIso, useAerobicStore } from '../../../stores/aerobicStore';
import { useOnboardingStore } from '../../../stores/onboardingStore';
import { setLocale } from '../../../../i18n/index.js';

const cls = (ts: number) => ({ date: aerobicTodayIso(), type: 'zumba' as const, minutes: 60, kcal: 400, ts });

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  useAerobicStore.setState({ sessions: [], lastDuration: 50, subjectiveByDate: {}, deletedTs: [] });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, frequency: '3', trainingType: 'both', weight: 60 } }));
});

describe('gym plus classes card', () => {
  it('counts the classes without turning the gym days into a class target', () => {
    useAerobicStore.setState({ sessions: [cls(1)] });
    const { unmount } = render(<BothModeAerobicCard />);
    expect(screen.getByTestId('both-aerobic-week-val').textContent).toBe('1 clasa');
    unmount();
    useAerobicStore.setState({ sessions: [cls(1), cls(2)] });
    render(<BothModeAerobicCard />);
    expect(screen.getByTestId('both-aerobic-week-val').textContent).toBe('2 clase');
  });
});

describe('a class on a past day', () => {
  it('is not called today: neither the list nor the already-logged question', () => {
    const past = aerobicTodayIso(new Date(Date.now() - 3 * 86400000));
    useAerobicStore.setState({ sessions: [{ ...cls(1), date: past }] });
    render(<><TodayClassList dateISO={past} /><ClassLogger dateISO={past} onDone={() => {}} /></>);
    fireEvent.click(screen.getByTestId('aerobic-logger-save'));
    expect(screen.getByText('Clasele din ziua aleasa')).toBeTruthy();
    expect(screen.getByText('Ai logat deja o clasa in ziua aleasa')).toBeTruthy();
    expect(screen.queryByText('Clasele de azi')).toBeNull();
  });
});

describe('a screen left open past midnight', () => {
  afterEach(() => vi.useRealTimers());

  it.each([['aerobic-log-cta', AerobicCoach], ['both-aerobic-log-cta', BothModeAerobicCard]])('%s logs on the new day and drops yesterday from the list', (cta, Screen) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 9, 23, 30) });
    useAerobicStore.setState({ sessions: [cls(Date.now())] });
    render(<Screen />);
    expect(screen.getByTestId('aerobic-today-list')).toBeTruthy();
    vi.setSystemTime(new Date(2026, 5, 10, 9, 0));
    fireEvent.click(screen.getByTestId(cta));
    expect(screen.queryByTestId('aerobic-today-list')).toBeNull();
    fireEvent.click(screen.getByTestId('aerobic-logger-save'));
    expect(useAerobicStore.getState().sessions.map((s) => s.date)).toEqual(['2026-06-09', '2026-06-10']);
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

describe('history, classes only', () => {
  it('counts the classes and does not wait for a first session that already happened', async () => {
    useWorkoutStore.setState({ sessionsHistory: [] });
    useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'aerobic' } }));
    const { unmount } = render(<MemoryRouter><Istoric /></MemoryRouter>);
    expect(screen.getByText('Prima ta clasa te asteapta')).toBeTruthy();
    unmount();
    useAerobicStore.setState({ sessions: [cls(1), cls(2)] });
    render(<MemoryRouter><Istoric /></MemoryRouter>);
    expect(screen.getByText('Clasele tale sunt in calendar')).toBeTruthy();
    expect(screen.queryByText('Prima ta sesiune te asteapta')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('stats-total')).toHaveTextContent('2'));
  });
});
