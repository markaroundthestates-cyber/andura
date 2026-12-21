// Small controls keep their look and reach 48 dp through hitSlop.
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { SetHistoryChips } from '../Workout/SetHistoryChips';
import { SetRatingButtons } from '../Workout/SetRatingButtons';
import { Toggle } from '../Toggle';

it('the small controls reach 48 dp without looking bigger', () => {
  const size = (id: string): { w: number; h: number } => {
    const p = screen.getByTestId(id).props as { style: unknown; hitSlop?: number | { top?: number; bottom?: number; left?: number; right?: number } };
    const s = StyleSheet.flatten(p.style as never) as { width?: number; minWidth?: number; height?: number; minHeight?: number };
    const h = typeof p.hitSlop === 'number' ? { top: p.hitSlop, bottom: p.hitSlop, left: p.hitSlop, right: p.hitSlop } : p.hitSlop ?? {};
    return {
      w: (s.width ?? s.minWidth ?? 0) + (h.left ?? 0) + (h.right ?? 0),
      h: (s.height ?? s.minHeight ?? 0) + (h.top ?? 0) + (h.bottom ?? 0),
    };
  };
  render(
    <>
      <SetHistoryChips totalSets={1} loggedSets={[{ kg: 60, reps: 10, rating: 'potrivit' } as never]} currentSetIdx={1} isBodyweight={false} onEditDone={() => {}} />
      <Toggle checked={false} onToggle={() => {}} ariaLabel="x" testId="toggle" />
      <SetRatingButtons onRate={() => {}} />
    </>,
  );
  expect(size('set-history-0')).toEqual({ w: 48, h: 48 });
  expect(size('toggle').h).toBe(48);
  expect(size('setrating-greu').h).toBeGreaterThanOrEqual(48);
});
