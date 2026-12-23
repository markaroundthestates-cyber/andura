// Finding 2026-12-23: a planned day with no workout behind it showed a normal card with made-up
// minutes and exercises, and Start ended at a "Try again" that could never work.
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Antrenor } from '../../../routes/screens/antrenor/Antrenor';
import { WorkoutPreview } from '../../../routes/screens/antrenor/WorkoutPreview';
import { CoachTodayCard } from '../../../components/Antrenor/CoachTodayCard';
import { getCoachToday } from '../../../lib/coachDirectorAggregate';
import * as engineWrappers from '../../../lib/engineWrappers';
import { useScheduleStore } from '../../../stores/scheduleStore';
import { useWorkoutStore } from '../../../stores/workoutStore';

vi.mock('../../../lib/coachDirectorAggregate', () => ({ getCoachToday: vi.fn() }));
const nothing = { readiness: null, fatigue: null, plannedWorkout: null, isRestDay: true, patternsBanner: [], prWallRecent: [], alerts: [], restReason: null, source: 'engine' } as never;

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({ sessionsHistory: [] });
  useScheduleStore.setState({ days: Array(7).fill('training') as never, editMode: false });
});

it('no workout from the engine on a planned day: the rest card, not a workout card', async () => {
  vi.mocked(getCoachToday).mockResolvedValue(nothing);
  render(<MemoryRouter><Antrenor /></MemoryRouter>);
  expect(await screen.findByText(/No workout today/i)).toBeInTheDocument();
  expect(screen.queryByTestId('coach-today-intensity')).toBeNull();
});

it('the workout card has no numbers before there is a plan', () => {
  const { container } = render(<MemoryRouter><CoachTodayCard onStart={() => {}} workout={null} /></MemoryRouter>);
  expect(container.textContent).not.toMatch(/\d+ ?(min|exercises)/);
});

it('Start on such a day asks for a workout as on a rest day', async () => {
  const plan = { workoutTitle: 'Pull', sessionType: 'PULL', estimatedDuration: 25, exerciseCount: 1, volumeKg: 0, intensityMod: 'normal',
    exercises: [{ id: 'a', name: 'Lat Pulldown', engineName: 'Lat Pulldown', sets: 3, targetKg: 40, targetReps: 10, restSec: 90 }] };
  const ask = vi.spyOn(engineWrappers, 'getTodayWorkout').mockImplementation(async (o) => (o?.trainOnRestDay ? plan as never : null));
  render(<MemoryRouter><WorkoutPreview /></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('preview-duration')).toHaveTextContent('25'));
  expect(screen.queryByTestId('preview-empty-plan')).toBeNull();
  expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ trainOnRestDay: true }));
});
