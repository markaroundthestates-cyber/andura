// ══ W3c — ANTRENOR FRICTION screens + ScheduleDayPreviewSheet (RNTL) ═══════
// Proves the ported friction screens (ceva-nu-merge / pain-button /
// equipment-swap / aparate-lipsa / schedule-override) and the real engine-backed
// ScheduleDayPreviewSheet render under jest with the MMKV mock + dual-React
// moduleNameMapper, and that the wired handlers drive the real routing + store
// + persistence contracts. expo-router is the only framework edge — stubbed.
// The engine aggregates resolve to null fallbacks under jest with no seeded
// data, so the screens render their honest baselines.

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor',
  useLocalSearchParams: () => mockParams,
}));

import { router } from 'expo-router';
const pushMock = router.push as jest.Mock;
const backMock = router.back as jest.Mock;

import CevaNuMerge from '../ceva-nu-merge';
import PainButton from '../pain-button';
import EquipmentSwap from '../equipment-swap';
import AparateLipsa from '../aparate-lipsa';
import ScheduleOverride from '../schedule-override';
import TimeBudget from '../time-budget';
import { ScheduleDayPreviewSheet } from '../../../../components/Calendar/ScheduleDayPreviewSheet';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { isPinnedPainful, clearPainPin, pinPain } from '../../../../../src/engine/dp/painMemory.js';
import { DB } from '../../../../../src/db.js';
import { t } from '../../../../../src/i18n/index.js';
import {
  getMissingEquipmentExercises,
  setMissingEquipmentExercises,
} from '../../../../../src/engine/schedule/scheduleAdapter.js';
import { toExerciseDisplay } from '../../../../../src/react/lib/exerciseDisplay';

beforeEach(() => {
  mockParams = {};
  pushMock.mockClear();
  backMock.mockClear();
});

describe('CevaNuMerge (W3c)', () => {
  it('renders the problem picker with all 5 options', () => {
    render(<CevaNuMerge />);
    expect(screen.getByTestId('ceva-nu-merge')).toBeTruthy();
    expect(screen.getByTestId('ceva-nu-merge-option-pain')).toBeTruthy();
    expect(screen.getByTestId('ceva-nu-merge-option-equipment-busy')).toBeTruthy();
    expect(screen.getByTestId('ceva-nu-merge-option-equipment-missing')).toBeTruthy();
    expect(screen.getByTestId('ceva-nu-merge-option-override')).toBeTruthy();
    expect(screen.getByTestId('ceva-nu-merge-option-cancel')).toBeTruthy();
  });

  it('routes pain → pain-button (plain path)', () => {
    render(<CevaNuMerge />);
    fireEvent.press(screen.getByTestId('ceva-nu-merge-option-pain'));
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/pain-button');
  });

  it('routes aparate-lipsa with the from:workout origin tag', () => {
    render(<CevaNuMerge />);
    fireEvent.press(screen.getByTestId('ceva-nu-merge-option-equipment-missing'));
    expect(pushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/app/antrenor/aparate-lipsa',
        params: { from: 'workout' },
      }),
    );
  });
});

describe('PainButton (W3c)', () => {
  beforeEach(() => {
    act(() => {
      useWorkoutStore.setState({ sessionStart: null });
    });
  });

  it('renders the region grid + intensity + closing medical cue', () => {
    render(<PainButton />);
    expect(screen.getByTestId('pain-button')).toBeTruthy();
    expect(screen.getByTestId('pain-region-gat')).toBeTruthy();
    expect(screen.getByTestId('pain-intensity-1')).toBeTruthy();
    expect(screen.getByTestId('pain-medical-cue')).toBeTruthy();
  });

  it('keeps Continue inert until a region is picked, then routes to workout-preview pre-session', () => {
    render(<PainButton />);
    // No region picked → Continue does nothing.
    fireEvent.press(screen.getByTestId('pain-continue'));
    expect(pushMock).not.toHaveBeenCalled();
    // Pick a region → Continue forwards painContext + intensityMod to preview.
    fireEvent.press(screen.getByTestId('pain-region-spate'));
    fireEvent.press(screen.getByTestId('pain-continue'));
    expect(pushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/app/antrenor/workout-preview',
        params: expect.objectContaining({ intensityMod: 'minus' }),
      }),
    );
  });

  it('routes back to /workout when a live session is active (in-session adapt)', () => {
    act(() => {
      useWorkoutStore.setState({ sessionStart: Date.now() });
    });
    render(<PainButton />);
    fireEvent.press(screen.getByTestId('pain-region-spate'));
    fireEvent.press(screen.getByTestId('pain-continue'));
    expect(pushMock).toHaveBeenCalledWith('/app/antrenor/workout');
    expect(useWorkoutStore.getState().sessionContext?.intensityMod).toBe('minus');
  });

  it('pins the active exercise as painful (next session substitutes it) and offers to clear the pin', () => {
    clearPainPin('Barbell Bench Press');
    act(() => {
      useWorkoutStore.setState({ sessionStart: Date.now() });
    });
    mockParams = { from: 'workout', activeExercise: 'Barbell Bench Press' };
    const first = render(<PainButton />);
    expect(screen.queryByTestId('pain-clear-Barbell Bench Press')).toBeNull();
    fireEvent.press(screen.getByTestId('pain-region-umar-drept'));
    fireEvent.press(screen.getByTestId('pain-continue'));
    expect(isPinnedPainful('Barbell Bench Press')).toBe(true);
    expect((DB.get('pain-cdl') as { ex?: string }[])[0]).toMatchObject({ type: 'pain', ex: 'Barbell Bench Press' });
    first.unmount();

    render(<PainButton />);
    fireEvent.press(screen.getByTestId('pain-clear-Barbell Bench Press'));
    expect(isPinnedPainful('Barbell Bench Press')).toBe(false);
  });

  it('lists every exercise with pain recorded, each cleared on its own, then the empty state', () => {
    const cdl = DB.get('pain-cdl');
    DB.set('pain-cdl', []); // the clearing above would close these older pins
    pinPain('Barbell Bench Press', { region: 'umar-drept', intensity: 2, nowMs: 1 });
    pinPain('Leg Press', { region: 'genunchi-stang', intensity: 1, nowMs: 2 });
    // Opened with no active exercise: both were replaced in the plan.
    render(<PainButton />);
    expect(screen.getAllByTestId(/^pain-row-/).map((r) => r.props.testID)).toEqual(['pain-row-Leg Press', 'pain-row-Barbell Bench Press']);
    expect(screen.queryByTestId('pain-list-empty')).toBeNull();

    const clear = screen.getByTestId('pain-clear-Barbell Bench Press');
    expect(clear.props.accessibilityLabel).toBe(t('painButton.clearPinAria', { name: toExerciseDisplay('Barbell Bench Press').name }));
    expect(StyleSheet.flatten(clear.props.style).minHeight).toBeGreaterThanOrEqual(48);
    fireEvent.press(clear);
    expect(isPinnedPainful('Barbell Bench Press')).toBe(false);
    expect(isPinnedPainful('Leg Press')).toBe(true);
    // The same clearing as before: the region's report stops counting too.
    expect((DB.get('pain-cdl') as { type: string; region: string }[])[0]).toMatchObject({ type: 'pain-cleared', region: 'umar-drept' });
    expect(pushMock).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('pain-clear-Leg Press'));
    expect(screen.getByTestId('pain-list-empty')).toBeTruthy();
    DB.set('pain-cdl', cdl ?? []);
  });
});

describe('EquipmentSwap (W3c)', () => {
  it('renders the equipment list + continue forwards busyCoarseTypes', async () => {
    render(<EquipmentSwap />);
    expect(screen.getByTestId('equipment-swap')).toBeTruthy();
    expect(screen.getByTestId('equipment-item-bench')).toBeTruthy();
    // Mark a station busy → continue forwards an equipmentContext param.
    fireEvent.press(screen.getByTestId('equipment-item-bench'));
    fireEvent.press(screen.getByTestId('equipment-continue'));
    expect(pushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/app/antrenor/workout-preview',
        params: expect.objectContaining({ equipmentContext: expect.any(String) }),
      }),
    );
    const arg = pushMock.mock.calls[0]![0] as { params: { equipmentContext: string } };
    const ctx = JSON.parse(arg.params.equipmentContext);
    expect(ctx.busyCoarseTypes).toContain('barbell');
    // Flush the async getTodayWorkout().then setExercises so its state update
    // settles inside act() (the list is static; this only quiets the warning).
    await waitFor(() => expect(screen.getByTestId('equipment-item-bench')).toBeTruthy());
  });
});

describe('AparateLipsa (W3c)', () => {
  it('renders the 10-item checklist + saves to Cont (no workout origin)', () => {
    render(<AparateLipsa />);
    expect(screen.getByTestId('aparate-lipsa')).toBeTruthy();
    expect(screen.getByTestId('aparate-lipsa-item-gantere')).toBeTruthy();
    fireEvent.press(screen.getByTestId('aparate-lipsa-item-gantere'));
    fireEvent.press(screen.getByTestId('aparate-save'));
    // No from:workout origin → returns to Cont.
    expect(pushMock).toHaveBeenCalledWith('/app/cont');
  });

  it('offers Smith in the checklist like the web (11 items)', () => {
    render(<AparateLipsa />);
    expect(screen.getByTestId('aparate-lipsa-item-smith')).toBeTruthy();
    expect(screen.getByText(t('equipmentList.items.smith'))).toBeTruthy();
  });

  it('lists the exercises already excluded and "Scoate" makes one available again', () => {
    setMissingEquipmentExercises(['Pendulum Squat', 'Leg Press']);
    render(<AparateLipsa />);
    expect(screen.getByTestId('equip-missing-exercises')).toBeTruthy();
    expect(screen.getByText(toExerciseDisplay('Pendulum Squat').name)).toBeTruthy();
    fireEvent.press(screen.getByTestId('equip-missing-remove-Pendulum Squat'));
    expect(screen.queryByTestId('equip-missing-row-Pendulum Squat')).toBeNull();
    expect(getMissingEquipmentExercises()).toEqual(['Leg Press']);
    fireEvent.press(screen.getByTestId('equip-missing-remove-Leg Press'));
    // Nothing left → no empty section.
    expect(screen.queryByTestId('equip-missing-exercises')).toBeNull();
    expect(getMissingEquipmentExercises()).toEqual([]);
  });

  it('adds an exercise from the search and remembers it as missing', () => {
    setMissingEquipmentExercises([]);
    render(<AparateLipsa />);
    expect(screen.queryByTestId('equip-missing-add-results')).toBeNull();
    fireEvent.changeText(screen.getByTestId('equip-missing-add-input'), 'pendulum');
    expect(screen.getByTestId('equip-missing-add-results')).toBeTruthy();
    fireEvent.press(screen.getByTestId('equip-missing-add-option-Pendulum Squat'));
    expect(getMissingEquipmentExercises()).toEqual(['Pendulum Squat']);
    expect(screen.getByTestId('equip-missing-row-Pendulum Squat')).toBeTruthy();
    // The query clears and the remembered exercise is not offered again.
    expect(screen.getByTestId('equip-missing-add-input').props.value).toBe('');
    fireEvent.changeText(screen.getByTestId('equip-missing-add-input'), 'pendulum');
    expect(screen.queryByTestId('equip-missing-add-option-Pendulum Squat')).toBeNull();
    setMissingEquipmentExercises([]);
  });
});

describe('ScheduleOverride (W3c)', () => {
  it('renders the 3 override options + routes a pick to workout-preview', () => {
    render(<ScheduleOverride />);
    expect(screen.getByTestId('schedule-override')).toBeTruthy();
    expect(screen.getByTestId('schedule-override-option-easier')).toBeTruthy();
    expect(screen.getByTestId('schedule-override-option-harder')).toBeTruthy();
    expect(screen.getByTestId('schedule-override-option-different-muscle')).toBeTruthy();
    fireEvent.press(screen.getByTestId('schedule-override-option-easier'));
    expect(pushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/app/antrenor/time-budget',
        params: { overrideKind: 'easier', intensityMod: 'minus' },
      }),
    );
  });

  // Founder 2026-12-24, at the gym: after "something else today" there was no way to invite his
  // friend, because the friends (and the minutes) are picked on the time screen it jumped over.
  it('the time and friends screen passes the picked group on to the preview', () => {
    mockParams = { overrideKind: 'different-muscle', intensityMod: 'normal', differentMuscleCluster: 'push' };
    render(<TimeBudget />);
    fireEvent.press(screen.getByTestId('time-budget-continue'));
    expect(pushMock).toHaveBeenCalledWith({ pathname: '/app/antrenor/workout-preview', params: mockParams });
  });

  it('with a session under way, straight to the preview', () => {
    useWorkoutStore.setState({ sessionStart: 1700000000000 });
    render(<ScheduleOverride />);
    fireEvent.press(screen.getByTestId('schedule-override-option-easier'));
    expect(pushMock).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/app/antrenor/workout-preview' }));
    useWorkoutStore.setState({ sessionStart: null });
  });
});

describe('ScheduleDayPreviewSheet (W3c)', () => {
  // Saturday 2026-12-19 (weekday idx 5): Mon..Fri are PAST, Sat is TODAY, Sun FUTURE.
  // Only Date is faked — the engine's async work keeps real timers.
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date(2026, 11, 19, 10, 0),
      doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'hrtime', 'performance'],
    });
    useWorkoutStore.setState({ sessionsHistory: [] });
  });
  afterEach(() => {
    jest.useRealTimers();
    useWorkoutStore.setState({ sessionsHistory: [] });
  });

  it('renders nothing when closed', () => {
    render(
      <ScheduleDayPreviewSheet open={false} dayIdx={null} dayKind="rest" onClose={() => {}} />,
    );
    expect(screen.queryByTestId('schedule-day-preview-sheet')).toBeNull();
  });

  it('shows the honest rest copy for a rest day (engine not invoked)', () => {
    render(
      <ScheduleDayPreviewSheet open dayIdx={2} dayKind="rest" onClose={() => {}} />,
    );
    expect(screen.getByTestId('schedule-day-preview-sheet')).toBeTruthy();
    expect(screen.getByTestId('schedule-day-preview-rest')).toBeTruthy();
    expect(screen.getByText(t('calendar.dayPreview.restBody'))).toBeTruthy();
  });

  it('reaches an honest state on a training day (loading → empty/list, engine-null safe)', async () => {
    const onClose = jest.fn();
    render(
      <ScheduleDayPreviewSheet open dayIdx={5} dayKind="training" onClose={onClose} />,
    );
    expect(screen.getByTestId('schedule-day-preview-sheet')).toBeTruthy();
    // Engine resolves async; under jest with no seeded data it settles to the
    // honest empty state (no fabricated session) — never throws.
    await waitFor(
      () =>
        expect(
          screen.queryByTestId('schedule-day-preview-empty') ||
            screen.queryByTestId('schedule-day-preview-list'),
        ).toBeTruthy(),
      { timeout: 5000 },
    );
    fireEvent.press(screen.getByTestId('schedule-day-preview-close'));
    expect(onClose).toHaveBeenCalled();
  });
it('a past day with a logged session shows what was done (no engine proposal)', () => {
    useWorkoutStore.setState({
      sessionsHistory: [
        {
          ts: new Date(2026, 11, 14, 19, 30).getTime(),
          title: 'Pull',
          exercises: [{ exerciseId: 'row', exerciseName: 'Chest-Supported Row', sets: [{ kg: 80, reps: 8 }, { kg: 70, reps: 7 }] }],
        } as never,
      ],
    });
    render(<ScheduleDayPreviewSheet open dayIdx={0} dayKind="training" onClose={() => {}} />);
    expect(screen.getByTestId('schedule-day-preview-done-title')).toBeTruthy();
    expect(screen.getByText('Pull')).toBeTruthy();
    expect(screen.getAllByTestId('schedule-day-preview-logged-set')).toHaveLength(2);
    expect(screen.queryByTestId('schedule-day-preview-loading')).toBeNull();
    expect(screen.queryByTestId('schedule-day-preview-list')).toBeNull();
  });

  it('a past training day without a session is honestly missed', () => {
    render(<ScheduleDayPreviewSheet open dayIdx={1} dayKind="training" onClose={() => {}} />);
    expect(screen.getByTestId('schedule-day-preview-missed')).toBeTruthy();
    expect(screen.queryByTestId('schedule-day-preview-loading')).toBeNull();
  });
});

