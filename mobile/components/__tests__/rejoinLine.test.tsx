// The line back into a live session he left: 48dp, labelled, one tap (useRejoin.ts).
import { StyleSheet } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockPlan = { hostName: 'Ana', startedAt: 1, workout: {} };
const mockFind = jest.fn();
const mockGoto = jest.fn();
jest.mock('../../../src/react/lib/liveSession', () => ({
  hasLeft: () => true,
  forgetLeft: jest.fn(),
  findLeftSession: () => mockFind(),
}));
jest.mock('../../lib/nav', () => ({ goto: (p: string) => mockGoto(p) }));

import { RejoinLine } from '../Antrenor/RejoinLine';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';

describe('RejoinLine', () => {
  beforeEach(() => {
    mockGoto.mockClear();
    useWorkoutStore.setState({ sessionStart: null, pausedSnapshot: null, liveSession: null });
  });

  it('one tap goes back into the live session', async () => {
    mockFind.mockResolvedValue({ host: 'ana', plan: mockPlan });
    render(<RejoinLine />);
    const line = await screen.findByTestId('live-rejoin');
    expect(StyleSheet.flatten(line.props.style).minHeight).toBeGreaterThanOrEqual(48);
    expect(line.props.accessibilityLabel).toContain('Ana');
    expect(line.props.accessibilityRole).toBe('button');
    fireEvent.press(line);
    await waitFor(() => expect(mockGoto).toHaveBeenCalledWith('workout'));
    expect(useWorkoutStore.getState().liveSession).toEqual({ host: 'ana', startedAt: 1 });
  });

  it('nothing to go back to: no line', async () => {
    mockFind.mockResolvedValue(null);
    render(<RejoinLine />);
    await waitFor(() => expect(mockFind).toHaveBeenCalled());
    expect(screen.queryByTestId('live-rejoin')).toBeNull();
  });
});
