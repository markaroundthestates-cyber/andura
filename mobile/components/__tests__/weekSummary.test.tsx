import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { WeekSummaryCard } from '../Progres/WeekSummaryCard';
import { DB, todDate } from '../../../src/db.js';

// The real reader over a real log: three weeks of the same two lifts, the last one finished.
const lastSunday = (() => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay(), 12);
})();
const day = (back: number): Date => new Date(lastSunday.getFullYear(), lastSunday.getMonth(), lastSunday.getDate() - back, 18);
const sets = (ex: string, back: number, w: number, reps: number) =>
  [1, 2].map((i) => ({ ex, w, reps, date: todDate(day(back)), session: day(back).getTime(), ts: day(back).getTime() + i }));
const seed = (rows: unknown[]) => act(() => { DB.set('logs', rows); });

afterEach(() => seed([]));

it('one folded line; the best lift and the held count on tap', () => {
  seed([17, 10, 3].flatMap((back, i) => [...sets('Lat Pulldown', back, 50, 8 + i), ...sets('Leg Press', back, 100, 10)]));
  render(<WeekSummaryCard />);
  expect(screen.queryByTestId('week-summary-detail')).toBeNull();
  const toggle = screen.getByTestId('week-summary-toggle');
  expect(toggle.props.accessibilityLabel).toContain(screen.getByTestId('week-summary-line').props.children);
  fireEvent.press(toggle);
  expect(screen.getAllByTestId('week-summary-best')).toHaveLength(1);
  expect(screen.getByTestId('week-summary-best').props.children).toMatch(/50 kg × 10/);
});

it('a first week, or a week with only a lift under its usual: no card', () => {
  seed(sets('Lat Pulldown', 3, 50, 10));
  const { unmount } = render(<WeekSummaryCard />);
  expect(screen.queryByTestId('week-summary')).toBeNull();
  unmount();
  seed([...sets('Lat Pulldown', 17, 50, 10), ...sets('Lat Pulldown', 10, 50, 10), ...sets('Lat Pulldown', 3, 40, 10)]);
  render(<WeekSummaryCard />);
  expect(screen.queryByTestId('week-summary')).toBeNull();
});
