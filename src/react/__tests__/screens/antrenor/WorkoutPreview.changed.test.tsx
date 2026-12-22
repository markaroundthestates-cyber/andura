// "Ce s-a schimbat fata de data trecuta?" on the workout preview (what_changed_v1).

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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
import { setLocale } from '../../../../i18n/index.js';

const NAMES = ['Flat DB Press', 'Overhead Triceps'];
const plan = (kg: number) => ({
  workoutTitle: 'Push', sessionType: 'PUSH', exerciseCount: 2, estimatedDuration: 45, intensityMod: 'normal', volumeKg: 740,
  exercises: NAMES.map((name, i) => ({ id: `x-${i}`, name, engineName: name, sets: 3, targetReps: 10, targetKg: i === 0 ? kg : 22.5, restSec: 90 })),
}) as unknown as PlannedWorkoutOutput;

async function open(kg: number) {
  vi.mocked(engineWrappers.getTodayWorkout).mockReset().mockResolvedValue(plan(kg));
  render(<MemoryRouter initialEntries={['/app/antrenor/workout-preview']}><WorkoutPreview /></MemoryRouter>);
  await screen.findByText(/45 min/);
}

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  const ts = Date.now() - 7 * 864e5;
  useWorkoutStore.setState({
    sessionTrainWith: [], sessionTimeBudgetMin: null,
    sessionsHistory: [{ title: 'Push', meta: '', ts, exercises: NAMES.map((name, i) => ({
      exerciseId: `x-${i}`, exerciseName: name, engineName: name, totalVolume: 0, peakOneRM: 0,
      sets: [0, 1, 2].map((k) => ({ kg: i === 0 ? 30 : 22.5, reps: 10, rating: 'potrivit' as const, timestamp: ts + k })),
    })) }],
  });
});

it('nothing changed: no line at all', async () => {
  await open(30);
  expect(screen.queryByTestId('preview-changed')).toBeNull();
});

it('something changed: one line, the details only after a tap', async () => {
  await open(35);
  const line = screen.getByTestId('preview-changed');
  expect(line).toHaveTextContent('Ce s-a schimbat fata de data trecuta?');
  expect(screen.queryByTestId('preview-changed-details')).toBeNull();
  fireEvent.click(line);
  expect(screen.getAllByTestId('preview-changed-line').map((l) => l.textContent)).toEqual(['Flat DB Press: 35 kg pe mana azi, 30 kg data trecuta.']);
  fireEvent.click(line);
  expect(screen.queryByTestId('preview-changed-details')).toBeNull();
});
