// The search of the exercise library on the native screen (twin of ExerciseLibrary.test.tsx).
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/cont',
  useLocalSearchParams: () => ({}),
}));

import ExerciseLibrary from '../exercise-library';

const find = (q: string): string[] => {
  fireEvent.changeText(screen.getByTestId('exercise-library-search'), q);
  return screen.queryAllByTestId(/^exercise-library-item-/).map((r) => String(r.props.testID).replace('exercise-library-item-', ''));
};

it('finds a lift by its Romanian words, with or without diacritics, and by its English name', () => {
  render(<ExerciseLibrary />);
  expect(find('fluturări')).toContain('Pec Deck / Cable Fly');
  expect(find('fluturari')).toEqual(find('fluturări'));
  expect(find('pulldown lat')).toContain('Lat Pulldown');
  expect(find('zzzz')).toEqual([]);
  expect(screen.getByTestId('exercise-library-search-empty')).toHaveTextContent('No exercise found with that name.');
  find('');
  expect(screen.getByTestId('exercise-library-group-piept')).toBeTruthy();
});
