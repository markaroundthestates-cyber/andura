// Native twin of src/react/__tests__/lib/excludeExercise.test.tsx: the message with "Anuleaza"
// from the library, Aparate lipsa and the calendar's day preview, and the note on the list.
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/cont',
  useLocalSearchParams: () => ({}),
}));
const mockGetWorkoutForDay = jest.fn();
jest.mock('../../../src/react/lib/engineWrappers', () => ({
  ...jest.requireActual('../../../src/react/lib/engineWrappers'),
  getWorkoutForDay: (i: number) => mockGetWorkoutForDay(i),
}));

import ExerciseLibrary from '../../app/app/cont/exercise-library';
import AparateLipsa from '../../app/app/antrenor/aparate-lipsa';
import { ScheduleDayPreviewSheet } from '../Calendar/ScheduleDayPreviewSheet';
import { OverlayHost } from '../OverlayModal';
import { ToastViewport } from '../Toast';
import { toast } from '../../../src/react/lib/toast';
import { t } from '../../../src/i18n/index.js';
import {
  getExclusionInfo,
  getMissingEquipmentExercises,
  setMissingEquipmentExercises,
} from '../../../src/engine/schedule/scheduleAdapter.js';

const undo = () => screen.getByRole('button', { name: t('exclusions.undo') });

beforeEach(() => { setMissingEquipmentExercises([]); });
afterEach(() => { act(() => { toast.clear(); }); });

it('library: the message has a 48 dp button that puts the exercise back', () => {
  render(<><ExerciseLibrary /><ToastViewport /></>);
  fireEvent.press(screen.getByTestId('exercise-library-group-piept'));
  fireEvent.press(screen.getByTestId('exercise-library-item-Flat DB Press'));
  fireEvent.press(screen.getByTestId('exercise-library-cantdo-Flat DB Press'));
  expect(getExclusionInfo()['Flat DB Press']!.src).toBe('library');
  expect(StyleSheet.flatten(undo().props.style)).toMatchObject({ minHeight: 48, minWidth: 48 });
  fireEvent.press(undo());
  expect(getMissingEquipmentExercises()).toEqual([]);
  expect(screen.queryByText(t('exerciseLibrary.detail.excludedTag'))).toBeNull();
  expect(screen.queryByTestId('toast-viewport')).toBeNull();
});

it('Aparate lipsa: the new row says from where, one from before says nothing', () => {
  setMissingEquipmentExercises(['Leg Press']);
  render(<><AparateLipsa /><ToastViewport /></>);
  fireEvent.changeText(screen.getByTestId('equip-missing-add-input'), 'pendulum');
  fireEvent.press(screen.getByTestId('equip-missing-add-option-Pendulum Squat'));
  expect(screen.getByTestId('equip-missing-note-Pendulum Squat').props.children).toContain(t('exclusions.source.equipment'));
  expect(screen.queryByTestId('equip-missing-note-Leg Press')).toBeNull();
  fireEvent.press(undo());
  expect(screen.queryByTestId('equip-missing-row-Pendulum Squat')).toBeNull();
  expect(getMissingEquipmentExercises()).toEqual(['Leg Press']);
});

it('calendar: the message sits above the open sheet and its Anuleaza recomputes the day', async () => {
  mockGetWorkoutForDay.mockResolvedValue({
    workoutTitle: 'x', sessionType: 'PUSH', exerciseCount: 1, estimatedDuration: 20, intensityMod: 'normal', volumeKg: 0, warmup: null,
    exercises: [{ id: 'a', name: 'Impins', engineName: 'Flat DB Press', sets: 3, targetReps: 10, targetKg: 20, restSec: 90 }],
  });
  const today = (new Date().getDay() + 6) % 7;
  render(<><ScheduleDayPreviewSheet open dayIdx={today} dayKind="training" dayLabel="Luni" onClose={() => {}} /><OverlayHost /><ToastViewport /></>);
  fireEvent.press(await screen.findByTestId('schedule-day-preview-exercise-toggle-0'));
  fireEvent.press(await screen.findByTestId('schedule-day-preview-cantdo-0'));
  expect(getExclusionInfo()['Flat DB Press']!.src).toBe('calendar');
  expect(StyleSheet.flatten(screen.getByTestId('toast-viewport').props.style).zIndex).toBeGreaterThan(1000);
  const calls = mockGetWorkoutForDay.mock.calls.length;
  fireEvent.press(undo());
  expect(getMissingEquipmentExercises()).toEqual([]);
  await waitFor(() => expect(mockGetWorkoutForDay.mock.calls.length).toBeGreaterThan(calls));
  expect(screen.queryByTestId('schedule-day-preview-swapped')).toBeNull();
});
