// Audit 2026-12-22 (classes path) — what the class card and the class list say.
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BothModeAerobicCard } from '../../../components/Antrenor/BothModeAerobicCard';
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
