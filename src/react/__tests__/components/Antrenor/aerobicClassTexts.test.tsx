// Audit 2026-12-22 (classes path) — what the class card and the class list say.
import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BothModeAerobicCard } from '../../../components/Antrenor/BothModeAerobicCard';
import { ClassLogger, TodayClassList } from '../../../components/Antrenor/AerobicCoach';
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
