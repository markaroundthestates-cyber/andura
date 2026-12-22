// A friend starts a live session while my last workout sits paused: I am still asked, and
// told that its sets are kept.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

jest.mock('expo-router', () => ({
  __esModule: true,
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));
jest.mock('../../../src/react/lib/partner', () => ({
  ...jest.requireActual('../../../src/react/lib/partner'),
  checkPartnerInbox: jest.fn(async () => ({ sessions: [], requests: [] })),
}));
const mockInvite = {
  host: 'ana',
  plan: { host: 'ana', hostName: 'Ana', title: '', startedAt: 1_766_000_000_000, exercises: [{ engineName: 'Leg Press', sets: 3 }] },
};
jest.mock('../../../src/react/lib/liveSession', () => ({
  ...jest.requireActual('../../../src/react/lib/liveSession'),
  findLiveInvites: jest.fn(async () => [mockInvite]),
}));

import { PartnerInbox } from '../PartnerInbox';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';

const START = Date.now() - 4 * 86_400_000;
beforeEach(() => {
  act(() => {
    useWorkoutStore.getState().reset();
    useWorkoutStore.getState().startSession(START);
  });
});
afterEach(() => act(() => { useWorkoutStore.getState().reset(); }));

it('a paused workout with sets: the invite comes with the note, and Join keeps the pause until Start', async () => {
  act(() => {
    useWorkoutStore.getState().logSet(0, { kg: 62.5, reps: 8, rating: 'potrivit', timestamp: START + 300_000 });
    useWorkoutStore.getState().pauseSession('Picioare');
  });
  render(<PartnerInbox />);
  expect(await screen.findByTestId('live-invite-paused')).toBeTruthy();
  fireEvent.press(screen.getByTestId('live-invite-join'));
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(useWorkoutStore.getState().pausedSnapshot?.sessionStart).toBe(START);
});

it('in the middle of a workout nobody is asked', async () => {
  render(<PartnerInbox />);
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  expect(screen.queryByTestId('live-invite')).toBeNull();
});
