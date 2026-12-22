// The one-line lift proposal on the workout preview (dp_lift_proposal_v1).

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { PlannedWorkoutOutput } from '../../../lib/engineWrappers';

vi.mock('../../../lib/engineWrappers', () => ({
  getReadiness: vi.fn(() => null),
  getFatigue: vi.fn(() => null),
  getPRDelta: vi.fn(() => null),
  getTodayWorkout: vi.fn(async () => null),
  resolveSessionTitle: vi.fn((s?: string | null) => s ?? 'Antrenamentul tau'),
}));

import * as engineWrappers from '../../../lib/engineWrappers';
import { WorkoutPreview } from '../../../routes/screens/antrenor/WorkoutPreview';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { readProposals } from '../../../../engine/liftProposalStorage.js';

const FROM = 'Overhead Triceps';
const TO = 'Cable Overhead Triceps Extension Rope';
const PLAN = {
  workoutTitle: 'Push', sessionType: 'PUSH', exerciseCount: 1, estimatedDuration: 45, intensityMod: 'normal', volumeKg: 740,
  exercises: [{ id: 'x-0', name: FROM, engineName: FROM, sets: 3, targetReps: 11, targetKg: 22.5 }],
  liftProposal: { from: FROM, to: TO, reason: 'better' },
} as unknown as PlannedWorkoutOutput;

async function open(state: Record<string, unknown> = {}) {
  render(<MemoryRouter initialEntries={[{ pathname: '/app/antrenor/workout-preview', state }]}><WorkoutPreview /></MemoryRouter>);
  await screen.findByTestId('preview-start-cta');
}

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({ sessionTrainWith: [] });
  vi.mocked(engineWrappers.getTodayWorkout).mockReset().mockResolvedValue(PLAN);
});

it('yes saves the swap and rebuilds the plan', async () => {
  await open();
  fireEvent.click(await screen.findByTestId('preview-proposal-yes'));
  expect(readProposals().swaps).toMatchObject([{ from: FROM, to: TO }]);
  await waitFor(() => expect(engineWrappers.getTodayWorkout).toHaveBeenCalledTimes(2));
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
});

it('no is quiet: the line goes, the plan stays', async () => {
  await open();
  fireEvent.click(await screen.findByTestId('preview-proposal-no'));
  expect(readProposals()).toMatchObject({ swaps: [], refusals: 1 });
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
  expect(engineWrappers.getTodayWorkout).toHaveBeenCalledTimes(1);
});

it('started without an answer: asked, so quiet after the session, and no refusal', async () => {
  await open();
  await screen.findByTestId('preview-proposal');
  fireEvent.click(screen.getByTestId('preview-start-cta'));
  expect(localStorage.getItem('dp-lift-proposals')).toBeNull();
  useWorkoutStore.getState().finishSession({ title: 'Push', meta: '', ts: Date.now(), exercises: [] });
  expect(readProposals()).toMatchObject({ swaps: [], refused: [], refusals: 0 });
  expect(readProposals().lastAt).toBeGreaterThan(0);
});

it('not with friends picked for today', async () => {
  useWorkoutStore.setState({ sessionTrainWith: ['uid-friend'] as never });
  await open();
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
});

it('waits when the lift it would replace is not in the list today, and is not counted as asked', async () => {
  // The cable station is taken: the preview shows another triceps lift in its place.
  await open({ equipmentContext: { busyCoarseTypes: ['cable'] } });
  expect(screen.getByTestId('preview-exercise-list').textContent).not.toMatch(/^Overhead Triceps/);
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
  fireEvent.click(screen.getByTestId('preview-start-cta'));
  useWorkoutStore.getState().finishSession({ title: 'Push', meta: '', ts: Date.now(), exercises: [] });
  expect(readProposals().lastAt).toBe(0);
});

it('not on a pain day', async () => {
  await open({ painContext: { region: 'umar', intensity: 2 } });
  expect(screen.queryByTestId('preview-proposal')).toBeNull();
});
