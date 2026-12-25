// dp_picked_time_rotates_v1: one short line on the preview and at the start of the workout, only when
// the picked minutes really left a group out.
import type { JSX } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/engineWrappers', async (load) => ({
  ...(await load<typeof import('../../lib/engineWrappers')>()),
  getTodayWorkout: vi.fn(async () => null),
}));

import { getTodayWorkout } from '../../lib/engineWrappers';
import { leftForNextText } from '../../lib/leftForNext';
import { Workout } from '../../routes/screens/antrenor/Workout';
import { WorkoutPreview } from '../../routes/screens/antrenor/WorkoutPreview';
import { useWorkoutStore } from '../../stores/workoutStore';
import { setLocale } from '../../../i18n/index.js';

const plan = (left?: string[]) => ({
  workoutTitle: 'Upper', sessionType: 'UPPER', exerciseCount: 1, estimatedDuration: 28, intensityMod: 'normal', volumeKg: 500,
  exercises: [{ id: 'x-0', name: 'Machine Shoulder Press', engineName: 'Machine Shoulder Press', sets: 3, targetReps: 10, targetKg: 20, restSec: 90 }],
  ...(left ? { leftForNext: left, pickedMin: 30 } : {}),
});
const Flow = (): JSX.Element => (
  <MemoryRouter initialEntries={['/app/antrenor/workout-preview']}>
    <Routes>
      <Route path="/app/antrenor/workout-preview" element={<WorkoutPreview />} />
      <Route path="/app/antrenor/workout" element={<Workout />} />
    </Routes>
  </MemoryRouter>
);
async function open(left?: string[]): Promise<void> {
  vi.mocked(getTodayWorkout).mockResolvedValue(plan(left) as never);
  render(<Flow />);
  await screen.findByText(/28 min/);
}

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'idle', history: {}, sessionStart: null, pausedSnapshot: null, sessionsHistory: [],
    sessionContext: null, sessionPlanOptions: null, sessionTimeBudgetMin: null, sessionEnergy: null, sessionTrainWith: [],
  });
});

describe('what the picked minutes left for next time', () => {
  it('in both languages, three names at most', () => {
    expect(leftForNextText(plan(['umeri']))).toBe('Azi, in 30 de minute, raman pe data viitoare: umerii.');
    expect(leftForNextText(plan(['umeri', 'biceps', 'gambe', 'fese', 'triceps']))).toBe('Azi, in 30 de minute, raman pe data viitoare: umerii, bicepsul, gambele si inca 2.');
    setLocale('en');
    expect(leftForNextText(plan(['umeri', 'biceps']))).toBe('With 30 minutes today, these wait for next time: shoulders, biceps.');
    expect(leftForNextText(plan())).toBeNull();
    expect(leftForNextText(null)).toBeNull();
  });

  it('muscles that rest for the pain are named as such, beside the ones left by the minutes', () => {
    expect(leftForNextText({ painLeftOut: ['triceps'] })).toBe('Azi las in pace, ca te doare: tricepsul. Spune-mi cand nu te mai doare.');
    expect(leftForNextText({ ...plan(['gambe']), painLeftOut: ['umeri', 'biceps'] } as never)).toBe(
      'Azi las in pace, ca te doare: umerii, bicepsul. Spune-mi cand nu te mai doare. Azi, in 30 de minute, raman pe data viitoare: gambele.');
    setLocale('en');
    expect(leftForNextText({ painLeftOut: ['triceps'] })).toBe('Leaving these alone today, because it hurts: triceps. Tell me when it stops hurting.');
  });

  it('on the preview and at the start of the workout, gone after the first set', async () => {
    await open(['umeri']);
    expect(screen.getByTestId('preview-left-for-next')).toHaveTextContent('umerii');
    fireEvent.click(screen.getByTestId('preview-start-cta'));
    await waitFor(() => expect(screen.getByTestId('workout-left-for-next')).toHaveTextContent('umerii'));
    act(() => useWorkoutStore.setState({ history: { 0: [{ kg: 20, reps: 10, rating: 'potrivit', timestamp: Date.now() }] } as never }));
    expect(screen.queryByTestId('workout-left-for-next')).toBeNull();
  });

  it.each([['Cable Triceps Pushdown Rope', 'umerii'], ['Machine Shoulder Press', 'tricepsul']])(
    'the workout goes on with its own list: %s is in it, so its muscle is not named as resting', async (lift, rests) => {
      const start = Date.now() - 60000;
      const list = [{ id: 'k-0', name: lift, engineName: lift, sets: 3, targetReps: 10, targetKg: 20, restSec: 90 }];
      useWorkoutStore.setState({ sessionStart: start, phase: 'logging', sessionExercises: { sessionStart: start, list } } as never);
      vi.mocked(getTodayWorkout).mockResolvedValue({ ...plan(), painLeftOut: ['umeri', 'triceps'] } as never);
      render(<MemoryRouter><Workout /></MemoryRouter>);
      expect(await screen.findByTestId('workout-left-for-next')).toHaveTextContent(`Azi las in pace, ca te doare: ${rests}. Spune-mi cand nu te mai doare.`);
    });

  it('nothing left out: no line', async () => {
    await open();
    expect(screen.queryByTestId('preview-left-for-next')).toBeNull();
    fireEvent.click(screen.getByTestId('preview-start-cta'));
    await screen.findByTestId('wv2-exname');
    expect(screen.queryByTestId('workout-left-for-next')).toBeNull();
  });
});
