// Audit 2026-12-22 (classes path) — RN twin of aerobicClassTexts.test.tsx.
import { render, screen } from '@testing-library/react-native';
import { BothModeAerobicCard } from '../Antrenor/BothModeAerobicCard';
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
