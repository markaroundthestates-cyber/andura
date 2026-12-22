import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeekSummaryCard } from '../../../components/Progres/WeekSummaryCard';
import { DB } from '../../../../db.js';
import { DEV_FLAGS_KEY } from '../../../../util/featureFlags.js';

const off = () => localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ progres_week_summary_v1: false }));
const set = (ex: string, date: string, w: number, reps: number, i: number) => ({ ex, w, reps, date, session: Date.parse(date), ts: Date.parse(date) + i });

describe('WeekSummaryCard', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 20, 20) });
    DB.set('logs', (['2026-12-01', '2026-12-08', '2026-12-15'] as const).flatMap((d, i) => [
      set('Lat Pulldown', d, 50, 8 + i, 1), set('Lat Pulldown', d, 50, 8 + i, 2),
      set('Leg Press', d, 100, 10, 3), set('Leg Press', d, 100, 10, 4),
    ]));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('renders nothing when the flag is off', () => {
    off();
    const { container } = render(<WeekSummaryCard />);
    expect(container.innerHTML).toBe('');
  });

  it('one folded line, the lifts on tap', () => {
    render(<WeekSummaryCard />);
    expect(screen.getByTestId('week-summary-line').textContent).toMatch(/1/);
    expect(screen.queryByTestId('week-summary-detail')).toBeNull();
    fireEvent.click(screen.getByTestId('week-summary-toggle'));
    expect(screen.getByTestId('week-summary-best').textContent).toMatch(/50 kg × 10/);
  });

  it('a lift under its usual is not mentioned', () => {
    DB.set('logs', [...(DB.get('logs') as unknown[]), ...(['2026-12-01', '2026-12-08'] as const).flatMap((d) => [set('Chest Press', d, 60, 10, 5), set('Chest Press', d, 60, 10, 6)]),
      set('Chest Press', '2026-12-15', 50, 10, 5), set('Chest Press', '2026-12-15', 50, 10, 6)]);
    const { container } = render(<WeekSummaryCard />);
    fireEvent.click(screen.getByTestId('week-summary-toggle'));
    expect(screen.getAllByTestId('week-summary-best')).toHaveLength(1);
    expect(container.textContent).not.toMatch(/Chest Press/);
  });

  it('a first week, with nothing before it to compare: no card', () => {
    DB.set('logs', [set('Lat Pulldown', '2026-12-15', 50, 10, 1), set('Lat Pulldown', '2026-12-15', 50, 10, 2)]);
    const { container } = render(<WeekSummaryCard />);
    expect(container.innerHTML).toBe('');
  });

  it('a week without training shows nothing', () => {
    DB.set('logs', []);
    const { container } = render(<WeekSummaryCard />);
    expect(container.innerHTML).toBe('');
  });
});
