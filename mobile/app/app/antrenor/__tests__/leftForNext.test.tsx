// dp_picked_time_rotates_v1: the native preview says which groups the picked minutes left for next time.
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout-preview',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

import WorkoutPreview from '../workout-preview';
import { leftForNextText } from '../../../../../src/react/lib/leftForNext';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';

const LEFT = { leftForNext: ['umeri'], pickedMin: 30 };

async function show(more: object): Promise<void> {
  useWorkoutStore.setState({ sessionTrainWith: [], sessionTimeBudgetMin: null, sessionsHistory: [] });
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({
    workoutTitle: 'Upper', sessionType: 'UPPER', exerciseCount: 1, estimatedDuration: 28, intensityMod: 'normal', volumeKg: 500,
    exercises: [{ id: 'x-0', name: 'Flat DB Press', engineName: 'Flat DB Press', sets: 3, targetReps: 10, targetKg: 20, restSec: 90 }],
    ...more,
  } as never);
  render(<WorkoutPreview />);
  await screen.findByText(/28 min/);
}

it('says it when something was left out, else not', async () => {
  await show(LEFT);
  expect(screen.getByTestId('preview-left-for-next')).toHaveTextContent(leftForNextText(LEFT)!);
  screen.unmount();
  await show({});
  expect(screen.queryByTestId('preview-left-for-next')).toBeNull();
});
