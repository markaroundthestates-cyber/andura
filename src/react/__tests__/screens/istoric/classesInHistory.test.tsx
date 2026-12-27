// Founder 2026-12-22: a logged class can be edited, shows in the History list and counts
// toward the training streak.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Istoric } from '../../../routes/screens/istoric/Istoric';
import { getStreakStats } from '../../../lib/prHistoryAggregate';
import { useAerobicStore, type AerobicClassType } from '../../../stores/aerobicStore';
import { useOnboardingStore, type TrainingType } from '../../../stores/onboardingStore';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { setLocale } from '../../../../i18n/index.js';

const cls = (date: string, ts: number, type: AerobicClassType = 'zumba') => ({ date, type, minutes: 60, kcal: 330, ts });
const gym = (iso: string) => ({ title: 'Picioare', meta: '', ts: new Date(`${iso}T18:00:00`).getTime(), sets: 12, durationMin: 60, volumeKg: 4000 });

function as(trainingType: TrainingType): void {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, frequency: '3', trainingType, weight: 60 } }));
}

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  // Wednesday. Frequency 3 plans Monday / Wednesday / Friday.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 10, 20, 0) });
  useAerobicStore.setState({ sessions: [], lastDuration: 50, subjectiveByDate: {}, deletedTs: [] });
  useWorkoutStore.setState({ sessionsHistory: [], streak: 0, lastStreakDate: null });
  as('both');
});
afterEach(() => vi.useRealTimers());

describe('the History list', () => {
  it('shows a class on its own day, between the gym sessions', () => {
    useWorkoutStore.setState({ sessionsHistory: [gym('2026-06-07'), gym('2026-06-09')] });
    // Logged on the 10th for the 8th.
    useAerobicStore.setState({ sessions: [cls('2026-06-08', Date.now())] });
    render(<MemoryRouter><Istoric /></MemoryRouter>);
    expect(screen.getByTestId('istoric-session-1')).toHaveTextContent('Zumba / Dans');
    expect(screen.getByTestId('istoric-session-1')).toHaveTextContent('8 iun');
    expect(screen.getByTestId('istoric-session-0')).toHaveTextContent('Picioare');
    expect(screen.getByTestId('istoric-session-2')).toHaveTextContent('Picioare');
  });

  it('edits the class in place, without touching the remembered duration', () => {
    const ts = Date.now();
    useAerobicStore.setState({ sessions: [cls('2026-06-10', ts)] });
    render(<MemoryRouter><Istoric /></MemoryRouter>);
    fireEvent.click(screen.getByTestId('istoric-session-0'));
    fireEvent.click(screen.getByTestId(`aerobic-edit-${ts}`));
    const form = within(screen.getByTestId('aerobic-logger'));
    expect(form.getByTestId('aerobic-minutes-input')).toHaveValue('60');
    expect(form.getByTestId('aerobic-type-zumba')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(form.getByTestId('aerobic-type-spinning'));
    fireEvent.change(form.getByTestId('aerobic-minutes-input'), { target: { value: '30' } });
    fireEvent.change(form.getByTestId('aerobic-date-input'), { target: { value: '2026-06-09' } });
    fireEvent.click(form.getByTestId('aerobic-logger-save'));
    const { sessions, lastDuration } = useAerobicStore.getState();
    // Spinning 7 MET x 60 kg x 0.5 h.
    expect(sessions).toEqual([{ date: '2026-06-09', type: 'spinning', minutes: 30, kcal: 210, ts, editedAt: ts + 1 }]);
    expect(lastDuration).toBe(50);
    expect(screen.getByTestId('istoric-session-0')).toHaveTextContent('9 iun');
  });
});

describe('the streak', () => {
  it('gym plus classes: a class on the planned Monday keeps the run and counts in it', () => {
    useWorkoutStore.setState({ sessionsHistory: [gym('2026-06-05')], streak: 1, lastStreakDate: '2026-06-05' });
    expect(getStreakStats().currentStreak).toBe(0); // Monday the 8th was missed
    useAerobicStore.setState({ sessions: [cls('2026-06-08', 1)] });
    expect(getStreakStats().currentStreak).toBe(2);
  });

  it('classes only: counts the days, not the classes, and holds between two class days', () => {
    as('aerobic');
    useAerobicStore.setState({ sessions: [cls('2026-06-04', 1), cls('2026-06-04', 2), cls('2026-06-09', 3)] });
    expect(getStreakStats().currentStreak).toBe(2);
  });

  it('classes only: a week without a class ends it', () => {
    as('aerobic');
    useAerobicStore.setState({ sessions: [cls('2026-06-01', 1), cls('2026-06-03', 2)] });
    expect(getStreakStats().currentStreak).toBe(0);
  });
});
