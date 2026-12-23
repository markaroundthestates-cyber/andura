// A plank on the web: start, hold, stop, and the seconds are in the field.
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const PLAN = {
  workoutTitle: 'Core', exerciseCount: 1, estimatedDuration: 20, intensityMod: 'normal' as const, volumeKg: 0,
  exercises: [{ id: 'p', name: 'Plank', engineName: 'Plank', sets: 3, targetKg: 0, targetReps: 0, restSec: 60, isBodyweight: true, metricType: 'time' as const, targetSec: 40 }],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const settle = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const tap = async (id: string) => { fireEvent.click(screen.getByTestId(id)); await settle(); };
let clock = 0;
const realNow = Date.now.bind(Date);

beforeEach(async () => {
  clock = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + clock);
  localStorage.clear();
  _resetI18nCache(); setLocale('ro');
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: Date.now() - 600_000, phase: 'logging' });
  render(<MemoryRouter><Workout /></MemoryRouter>);
  await screen.findByTestId('hold-start');
});
afterEach(() => { vi.restoreAllMocks(); _resetI18nCache(); });

it('down to the target, past it, stop', async () => {
  expect(screen.getByTestId('hold-start').textContent).toBe('Porneste cronometrul');
  await tap('hold-start');
  clock = 30_000;
  await settle(300);
  expect(screen.getByTestId('hold-clock').textContent).toMatch(/^(10|9)secunde ramaseStop$/);
  clock = 47_000;
  await settle(300);
  expect(screen.getByTestId('hold-clock').textContent).toMatch(/^4[78]secunde tinuteStop$/);
  await tap('hold-stop');
  expect((screen.getByTestId('setlog-seconds-input') as HTMLInputElement).value).toMatch(/^4[78]$/);
  expect(useWorkoutStore.getState().history).toEqual({});
});
