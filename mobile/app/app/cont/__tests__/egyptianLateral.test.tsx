// Native twin of the library case in src/react/__tests__/lib/egyptianLateral.test.tsx.
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/cont',
  useLocalSearchParams: () => ({}),
}));

import ExerciseLibrary from '../exercise-library';

it('the library shows the Egyptian lateral raise under shoulders', () => {
  render(<ExerciseLibrary />);
  fireEvent.press(screen.getByTestId('exercise-library-group-umeri'));
  expect(screen.getByTestId('exercise-library-item-Egyptian Lateral Raise')).toBeTruthy();
});
