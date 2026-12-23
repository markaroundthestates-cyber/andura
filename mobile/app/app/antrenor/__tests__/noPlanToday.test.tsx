// Finding 2026-12-23: a planned day with no workout behind it showed a normal card with made-up
// minutes and exercises, and Start ended at a "Reincearca" that could never work.
import { render, screen, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => cb(), [cb]);
  },
}));

import Antrenor from '../index';
import WorkoutPreview from '../workout-preview';
import * as coachDirector from '../../../../../src/react/lib/coachDirectorAggregate';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { useScheduleStore } from '../../../../../src/react/stores/scheduleStore';

beforeEach(() => useScheduleStore.setState({ days: Array(7).fill('training') as never, editMode: false }));

it('no workout from the engine on a planned day: the rest card, no made-up numbers', async () => {
  let answer: (c: never) => void = () => {};
  jest.spyOn(coachDirector, 'getCoachToday').mockReturnValue(new Promise((r) => { answer = r; }));
  render(<Antrenor />);
  expect(screen.queryByTestId('coach-today-duration')).toBeNull(); // still composing
  await waitFor(() => expect(coachDirector.getCoachToday).toHaveBeenCalled());
  answer({ isRestDay: true, plannedWorkout: null, readiness: null, restReason: null, patternsBanner: [], alerts: [] } as never);
  expect(await screen.findByTestId('coach-rest-duration')).toBeTruthy();
});

it('Start on such a day asks for a workout as on a rest day', async () => {
  const plan = { workoutTitle: 'Pull', sessionType: 'PULL', estimatedDuration: 25, exerciseCount: 1, volumeKg: 0, intensityMod: 'normal',
    exercises: [{ id: 'a', name: 'Lat Pulldown', engineName: 'Lat Pulldown', sets: 3, targetKg: 40, targetReps: 10, restSec: 90 }] };
  const ask = jest.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(async (o) => (o?.trainOnRestDay ? plan as never : null));
  render(<WorkoutPreview />);
  await screen.findByText(/25 min/);
  expect(screen.queryByTestId('preview-empty-plan')).toBeNull();
  expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ trainOnRestDay: true }));
});
