// "Ce s-a schimbat fata de data trecuta?" on the native preview (what_changed_v1).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

// Invented character pack.
jest.mock('../../../../lib/skins/packs', () => {
  const img = { src: 7, x: 0, y: 0, width: 100, height: 100 };
  return {
    PACKS: {
      sig: {
        id: 'sig', name: 'sig', images: { face: img }, decor: [],
        palette: {
          background: '#05070c', surface: '#101622', surface2: '#243046', text: '#ffffff', textMuted: '#8a90a0',
          line: '#50607a', accent: '#3355ff', accentText: '#ffffff', success: '#22aa55', warning: '#cc8800', danger: '#aa2233',
        },
        layers: { home: ['face'], rest: ['face'], win: ['face'], pr: ['face'], avatar: ['face'], emblem: ['face'] },
        pr: { title: 'X', tracks: [] },
        signature: { accent: '#ff655e', background: '#13080d', surface: '#391319', onAccent: '#100d12', radius: 4, shape: 'cut', title: 'condensed' },
      },
    },
  };
});

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/workout-preview',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

import WorkoutPreview from '../workout-preview';
import { contrast } from '../../../../lib/skins/skinColors';
import { useSkinStore } from '../../../../lib/skins/skinStore';
import { t } from '../../../../../src/i18n/index.js';
import { useSettingsStore } from '../../../../../src/react/stores/settingsStore';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';

const NAMES = ['Flat DB Press', 'Overhead Triceps'];

async function show(kg: number): Promise<void> {
  const ts = Date.now() - 7 * 864e5;
  useWorkoutStore.setState({
    sessionTrainWith: [], sessionTimeBudgetMin: null,
    sessionsHistory: [{ title: 'Push', meta: '', ts, exercises: NAMES.map((name, i) => ({
      exerciseId: `x-${i}`, exerciseName: name, engineName: name, totalVolume: 0, peakOneRM: 0,
      sets: [0, 1, 2].map((k) => ({ kg: i === 0 ? 30 : 22.5, reps: 10, rating: 'potrivit' as const, timestamp: ts + k })),
    })) }],
  });
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({
    workoutTitle: 'Push', sessionType: 'PUSH', exerciseCount: 2, estimatedDuration: 45, intensityMod: 'normal', volumeKg: 740,
    exercises: NAMES.map((name, i) => ({ id: `x-${i}`, name, engineName: name, sets: 3, targetReps: 10, targetKg: i === 0 ? kg : 22.5, restSec: 90 })),
  } as never);
  render(<WorkoutPreview />);
  await screen.findByText(/45 min/);
}

afterEach(() => {
  useWorkoutStore.setState({ sessionsHistory: [] });
  act(() => useSkinStore.setState({ id: null, mode: 'full' }));
  act(() => useSettingsStore.setState({ theme: 'dark' }));
});

it('nothing changed: no line at all', async () => {
  await show(30);
  expect(screen.queryByTestId('preview-changed')).toBeNull();
});

it('something changed: one line, the details only after a tap', async () => {
  await show(35);
  expect(screen.getByText(t('workout.preview.changed.cta'))).toBeTruthy();
  expect(screen.queryByTestId('preview-changed-details')).toBeNull();
  fireEvent.press(screen.getByTestId('preview-changed'));
  expect(screen.getAllByTestId('preview-changed-line')).toHaveLength(1);
  expect(screen.getByText(t('workout.preview.changed.loadPerHand', { name: 'Flat DB Press', now: 35, was: 30 }))).toBeTruthy();
  fireEvent.press(screen.getByTestId('preview-changed'));
  expect(screen.queryByTestId('preview-changed-details')).toBeNull();
});

it.each([
  ['classic, dark', null, 'dark', '#0b0b0d'],
  ['classic, light', null, 'light', '#ffffff'],
  ['a character', 'sig', 'dark', '#13080d'],
] as const)('reads on %s', async (_name, id, scheme, page) => {
  useSettingsStore.setState({ theme: scheme });
  useSkinStore.setState({ id: id as never, mode: 'full' });
  await show(35);
  const { color } = StyleSheet.flatten(screen.getByText(t('workout.preview.changed.cta')).props.style) as { color: string };
  expect(contrast(color, page)).toBeGreaterThan(4.5);
  fireEvent.press(screen.getByTestId('preview-changed'));
  expect(screen.getAllByTestId('preview-changed-line')).toHaveLength(1);
});
