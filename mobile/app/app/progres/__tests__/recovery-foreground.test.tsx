// Back from the background two days later (RN): the recovery map shows today's state.
import { render, screen, act, within } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { MuscleRecoveryGrid } from '../../../../components/Progres/MuscleRecoveryGrid';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';

const START = new Date(2027, 2, 10, 20, 0).getTime();

it('a muscle trained two days ago is not still shown as tired when the app returns', async () => {
  jest.useFakeTimers({ now: START, doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
  const handlers: Array<(s: string) => void> = [];
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, h: (s: string) => void) => {
    handlers.push(h);
    return { remove: () => handlers.splice(handlers.indexOf(h), 1) };
  }) as never);
  const sets = (n: number) => Array.from({ length: n }, (_, i) => ({ kg: 80, reps: 8, rating: 'greu', timestamp: START - i * 180_000 }));
  useWorkoutStore.setState({
    sessionsHistory: [{ ts: START, title: 'Push', meta: '', exercises: [
      { exerciseId: 'b', exerciseName: 'Bench', engineName: 'Flat Barbell Bench', sets: sets(4), totalVolume: 0, peakOneRM: 0 },
      { exerciseId: 'i', exerciseName: 'Incline', engineName: 'Incline DB Press', sets: sets(4), totalVolume: 0, peakOneRM: 0 },
    ] }] as never,
  });
  const view = render(<MuscleRecoveryGrid />);
  const cell = (): string =>
    within(screen.getByTestId('recovery-cell-piept')).queryByText(/^(Odihnit|Fresh)$/) ? 'rested' : 'tired';
  expect(cell()).toBe('tired');
  jest.setSystemTime(START + 6 * 86_400_000);
  await act(async () => handlers.forEach((h) => h('active')));
  expect(cell()).toBe('rested');
  view.unmount();
  expect(handlers).toHaveLength(0);
  spy.mockRestore();
  jest.useRealTimers();
});
