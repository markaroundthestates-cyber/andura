// Signature Coach tab: with a Signature pack the hero carries the day title and the 96 dp
// readiness ring over the REAL score (no score: dash + Energy Check still reachable), the
// cards / calendar / nav take the Signature look and every control keeps its testID and
// destination. The standard theme keeps the Pulse layout.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => {
      cb();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, like a focus
    }, []);
  },
}));

// Invented pack with a Signature, ring art and an emblem.
jest.mock('../../../../lib/skins/packs', () => {
  const img = { src: 7, x: 0, y: 0, width: 100, height: 100 };
  const palette = {
    background: '#05070c', surface: '#101622', surface2: '#243046', text: '#ffffff', textMuted: '#8a90a0',
    line: '#50607a', accent: '#3355ff', accentText: '#ffffff', success: '#22aa55', warning: '#cc8800', danger: '#aa2233',
  };
  return {
    PACKS: {
      sig: {
        id: 'sig', name: 'sig', palette, images: { face: img }, decor: [],
        layers: { home: ['face'], rest: ['face'], win: ['face'], pr: ['face'], avatar: ['face'], emblem: ['face'] },
        pr: { title: 'X', tracks: [] },
        signature: {
          accent: '#ff655e', background: '#13080d', surface: '#391319', onAccent: '#100d12', radius: 4, shape: 'cut', title: 'condensed',
        },
        ring: { src: 9, size: 580, center: [290, 290], radius: 194, band: 25, neutral: '#391924', progress: '#ff697d' },
      },
    },
  };
});

import { router } from 'expo-router';
import Antrenor from '../index';
import WorkoutPreview from '../workout-preview';
import { BottomNav } from '../../../../components/BottomNav';
import { weekDates } from '../../../../components/Calendar7Day';
import { useSkinStore } from '../../../../lib/skins/skinStore';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { useCoachStore } from '../../../../../src/react/stores/coachStore';
import { useScheduleStore, weekStartIso } from '../../../../../src/react/stores/scheduleStore';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { DB, tod } from '../../../../../src/db.js';
import { kv } from '../../../../../src/storage/kv';
import { DEV_FLAGS_KEY } from '../../../../../src/util/featureFlags.js';
import { t } from '../../../../../src/i18n/index.js';

const coachMod = require('../../../../../src/react/lib/coachDirectorAggregate');
const pushMock = router.push as jest.Mock;
const hidden = { includeHiddenElements: true };
const todayIdx = (new Date().getDay() + 6) % 7;

function coachOut(readinessScore: number | null, over: Record<string, unknown> = {}) {
  return {
    readiness: readinessScore === null ? null : { score: readinessScore, key: 'SOLID', label: 'Solid', canPR: false },
    fatigue: null,
    plannedWorkout: { workoutTitle: 'Pull', sessionType: 'PULL', exerciseCount: 5, estimatedDuration: 48, intensityMod: 'normal', exercises: [], volumeKg: 0, warmup: null },
    isRestDay: false,
    patternsBanner: [],
    prWallRecent: [],
    alerts: [],
    restReason: null,
    source: 'engine',
    ...over,
  };
}

function setup(skin: boolean, days?: ('training' | 'rest')[]): void {
  kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ theme_engine_v1: true, classic_gym_look_v1: false }));
  useSkinStore.setState({ id: skin ? 'sig' : null, mode: 'full' });
  useWorkoutStore.setState({
    phase: 'idle', sessionStart: null, pausedSnapshot: null, lastSession: null, exIdx: 0, prHit: false, sessionsHistory: [], sessionTimeBudgetMin: null,
  });
  useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym' } }));
  useCoachStore.setState({ schedContext: 'workout', reactivateDismissed: false });
  useScheduleStore.setState({ days: (days ?? Array(7).fill('training')) as never, editMode: false, weekStartISO: weekStartIso() });
  DB.set('readiness', {});
}

beforeEach(() => pushMock.mockClear());
afterEach(() => {
  jest.restoreAllMocks();
  act(() => useSkinStore.setState({ id: null, mode: 'full' }));
});

describe('Signature Coach hero', () => {
  it('draws the real score on the ring, the day title once, and keeps the avatar + rerun', async () => {
    setup(true);
    DB.set('readiness', { [tod()]: 85 });
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    await waitFor(() => expect(screen.getByTestId('readiness-orb-rerun-value', hidden).props.children).toBe('85'));
    expect(screen.getByTestId('readiness-orb-rerun-arc', hidden)).toBeTruthy();
    expect(screen.getByTestId('antrenor-day-title').props.children).toBe('Pull');
    // The card does not repeat the title; its Start / override stay.
    expect(screen.queryByTestId('coach-today-title')).toBeNull();
    expect(screen.getByTestId('coach-today-start-cta')).toBeTruthy();
    expect(screen.getByTestId('coach-today-override')).toBeTruthy();
    // Energy check done today: no CTA, the ring still re-runs it.
    expect(screen.queryByTestId('readiness-energy-check-cta')).toBeNull();
    fireEvent.press(screen.getByTestId('readiness-orb-rerun'));
    expect(pushMock).toHaveBeenLastCalledWith('/app/antrenor/energy-check');
    fireEvent.press(screen.getByTestId('antrenor-header-avatar'));
    expect(pushMock).toHaveBeenLastCalledWith('/app/cont');
    // The Pulse readiness card is not drawn twice.
    expect(screen.getAllByTestId('readiness-hero')).toHaveLength(1);
  });

  it('no score: a dash, no arc, and Energy Check stays reachable', async () => {
    setup(true);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(null));
    render(<Antrenor />);
    await screen.findByTestId('antrenor-day-title');
    expect(screen.getByTestId('readiness-orb-rerun-value', hidden).props.children).toBe('—');
    expect(screen.queryByTestId('readiness-orb-rerun-arc', hidden)).toBeNull();
    expect(screen.getByTestId('readiness-empty-microcopy')).toBeTruthy();
    fireEvent.press(screen.getByTestId('readiness-energy-check-cta'));
    expect(pushMock).toHaveBeenLastCalledWith('/app/antrenor/energy-check');
    // Start goes through the energy check, never straight into a workout.
    fireEvent.press(screen.getByTestId('coach-today-start-cta'));
    expect(pushMock).toHaveBeenLastCalledWith('/app/antrenor/energy-check');
  });

  it('before the session the card shows three numbers and one line, never empty', async () => {
    setup(true);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    expect((await screen.findByTestId('coach-today-lead')).props.children).toBeTruthy();
    expect(screen.getByTestId('coach-today-duration').props.accessibilityLabel).toBe('38-58 minutes');
    expect(screen.getByTestId('coach-today-exercises').props.accessibilityLabel).toBe('5 exercises');
    expect(screen.getByTestId('coach-today-intensity').props.accessibilityLabel).toBe('Standard intensity');
  });

  it('leads with the lighter week and opens the other notes on demand', async () => {
    setup(true);
    const base = coachOut(85);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue({
      ...base,
      plannedWorkout: { ...base.plannedWorkout, coachAdaptations: [{ kind: 'recovery-cut', group: 'spate' }, { kind: 'deload' }] },
    });
    render(<Antrenor />);
    expect((await screen.findByTestId('coach-today-lead')).props.children).toBe(t('coachInsight.clause.deload'));
    expect(screen.queryByTestId('coach-why-line')).toBeNull();
    fireEvent.press(screen.getByLabelText(t('coachToday.decisionTrace.ariaLabel')));
    expect(screen.getByTestId('coach-why-line')).toBeTruthy();
  });

  it('names a generic logged workout from its sets even when the plan says Pull', async () => {
    setup(true);
    useWorkoutStore.setState({ sessionsHistory: [{
      ts: Date.now(), title: 'Workout', exercises: [{ engineName: 'Flat Chest Press Machine', sets: [{}] }],
    } as never] });
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    await screen.findByTestId('focus-summary');
    // The card and the big title: what he did, not the optional second session of the plan.
    expect(screen.getAllByText('Push')).toHaveLength(2);
    expect(screen.queryByText('Pull')).toBeNull();
    expect(screen.queryByText('Workout')).toBeNull();
  });

  it('opens the logged session and keeps its options instead of recommending it again', async () => {
    setup(true);
    const ts = Date.now();
    useWorkoutStore.setState({ sessionsHistory: [{ ts, title: 'Pull', meta: '18 sets' } as never] });
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    fireEvent.press(await screen.findByTestId('focus-summary'));
    expect(pushMock).toHaveBeenCalledWith(`/app/istoric/${ts}?from=antrenor`);
    expect(screen.queryByTestId('coach-today-duration')).toBeNull();
    fireEvent.press(screen.getByTestId('coach-session-logged'));
    expect(screen.getByTestId('coach-session-delete')).toBeTruthy();
    expect(screen.getByTestId('coach-session-add-second')).toBeTruthy();
  });

  it('a paused session outranks the ring: resume sits under the title, above readiness', async () => {
    setup(true);
    useWorkoutStore.setState({
      pausedSnapshot: { title: 'Push', meta: 'ex 1', exIdx: 0, setIdx: 1, phase: 'active', history: {}, sessionStart: Date.now() - 60_000, restEndsAt: null, restInitialSec: 90, pendingAdvance: false } as never,
    });
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    await screen.findByTestId('resume-session-resume');
    const ids: string[] = [];
    const walk = (n: unknown): void => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      const node = n as { props?: { testID?: string }; children?: unknown };
      if (node.props?.testID) ids.push(node.props.testID);
      walk(node.children);
    };
    walk(screen.toJSON());
    const title = ids.indexOf('antrenor-header-date');
    const resume = ids.indexOf('resume-session-resume');
    const ring = ids.indexOf('readiness-hero');
    expect(title).toBeGreaterThan(-1);
    expect(resume).toBeGreaterThan(title);
    expect(ring).toBeGreaterThan(resume);
    expect(screen.getAllByTestId('resume-session-resume')).toHaveLength(1);
  });

  it('a "Name (muscles)" title splits into the display word and the line under it', async () => {
    setup(true);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85, {
      plannedWorkout: { workoutTitle: 'Pull (back and biceps)', sessionType: 'PULL', exerciseCount: 5, estimatedDuration: 48, intensityMod: 'normal', exercises: [], volumeKg: 0, warmup: null },
    }));
    render(<Antrenor />);
    const title = await screen.findByTestId('antrenor-day-title');
    expect(title.props.children).toBe('Pull');
    expect(screen.getByText('Back and biceps')).toBeTruthy();
  });

  it('no provisional title while the plan loads', () => {
    setup(true);
    jest.spyOn(coachMod, 'getCoachToday').mockImplementation(() => new Promise(() => {}));
    render(<Antrenor />);
    expect(screen.getByTestId('antrenor-signature-hero')).toBeTruthy();
    expect(screen.queryByTestId('antrenor-day-title')).toBeNull();
    // The card keeps its own title meanwhile.
    expect(screen.getByTestId('coach-today-title')).toBeTruthy();
  });

  it('energy check done today, plan still loading: a neutral line, never "run the energy check"', () => {
    setup(true);
    DB.set('readiness', { [tod()]: 85 });
    jest.spyOn(coachMod, 'getCoachToday').mockImplementation(() => new Promise(() => {}));
    render(<Antrenor />);
    expect(screen.getByTestId('readiness-loading')).toBeTruthy();
    expect(screen.queryByTestId('readiness-empty-microcopy')).toBeNull();
    expect(screen.queryByTestId('readiness-energy-check-cta')).toBeNull();
  });

  it('standard theme: the same loading line while today\'s check is done and the plan loads', () => {
    setup(false);
    DB.set('readiness', { [tod()]: 85 });
    jest.spyOn(coachMod, 'getCoachToday').mockImplementation(() => new Promise(() => {}));
    render(<Antrenor />);
    expect(screen.getByTestId('readiness-loading')).toBeTruthy();
    expect(screen.queryByTestId('readiness-empty-microcopy')).toBeNull();
  });

  it('no check today, plan loading: the energy-check prompt stays', () => {
    setup(true);
    jest.spyOn(coachMod, 'getCoachToday').mockImplementation(() => new Promise(() => {}));
    render(<Antrenor />);
    expect(screen.queryByTestId('readiness-loading')).toBeNull();
    expect(screen.getByTestId('readiness-empty-microcopy')).toBeTruthy();
  });

  it('rest day before any session: no recovery claim in the hero or the card', async () => {
    const days: ('training' | 'rest')[] = Array(7).fill('training');
    days[todayIdx] = 'rest';
    setup(true, days);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(95, { isRestDay: true, restReason: { fatiguedGroups: [], readinessScore: 95 } }));
    render(<Antrenor />);
    expect(screen.getByTestId('antrenor-day-title').props.children).toBe(t('coachRest.firstTitle'));
    expect(await screen.findByText(new RegExp(t('coachRest.firstLine')))).toBeTruthy();
  });

  it('rest day: the recovery title in the hero, the card keeps its actions', async () => {
    const days: ('training' | 'rest')[] = Array(7).fill('training');
    days[todayIdx] = 'rest';
    setup(true, days);
    useWorkoutStore.setState({ sessionsHistory: [{ ts: Date.now() - 86_400_000, title: 'Pull', meta: '18 sets' } as never] });
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(70, { isRestDay: true }));
    render(<Antrenor />);
    expect(screen.getByTestId('antrenor-day-title').props.children).toBe(t('coachRest.title'));
    expect(screen.getAllByText(t('coachRest.title'))).toHaveLength(1);
    fireEvent.press(await screen.findByText(t('coachRest.overrideCta')));
    expect(useScheduleStore.getState().editMode).toBe(true);
    act(() => useScheduleStore.setState({ editMode: false }));
  });

  it('decorations stay out of touches and screen readers', async () => {
    setup(true);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    await screen.findByTestId('antrenor-day-title');
    for (const id of ['antrenor-crest', 'antrenor-signature-crest']) {
      const el = screen.getByTestId(id, hidden);
      expect(el.props.pointerEvents).toBe('none');
      expect(el.props.importantForAccessibility).toBe('no-hide-descendants');
    }
  });
});

describe('standard theme keeps the Pulse Coach', () => {
  it('no Signature hero, the Pulse readiness card and the card title', async () => {
    setup(false);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    await waitFor(() => expect(screen.getByTestId('readiness-orb-score')).toBeTruthy());
    expect(screen.queryByTestId('antrenor-signature-hero')).toBeNull();
    expect(screen.queryByTestId('antrenor-day-title')).toBeNull();
    expect(screen.getByTestId('coach-today-title')).toBeTruthy();
    expect(screen.queryByTestId('calendar-date-0')).toBeNull();
  });
});

describe('Signature week calendar', () => {
  it('dates of the week from its Monday', () => {
    expect(weekDates('2026-12-28')).toEqual([28, 29, 30, 31, 1, 2, 3]);
    expect(weekDates('bad')).toEqual([null, null, null, null, null, null, null]);
  });

  it('edit, toggle a day, save: the same store actions', async () => {
    setup(true);
    jest.spyOn(coachMod, 'getCoachToday').mockResolvedValue(coachOut(85));
    render(<Antrenor />);
    await screen.findByTestId('antrenor-day-title');
    expect(screen.getByTestId('calendar-date-0')).toBeTruthy();
    const toggle = screen.getByTestId('calendar-edit-toggle');
    expect(toggle.props.style).toEqual(expect.objectContaining({ width: 48, height: 48 }));
    fireEvent.press(toggle);
    expect(useScheduleStore.getState().editMode).toBe(true);
    fireEvent.press(screen.getByTestId('calendar-day-0'));
    expect(useScheduleStore.getState().days[0]).toBe('rest');
    fireEvent.press(screen.getByTestId('calendar-save'));
    expect(useScheduleStore.getState().editMode).toBe(false);
  });
});

describe('Signature bottom nav', () => {
  it('keeps the four tabs and their destinations', () => {
    setup(true);
    render(<BottomNav />);
    for (const id of ['antrenor', 'progres', 'istoric', 'cont']) expect(screen.getByTestId(`bottom-nav-${id}`)).toBeTruthy();
    expect(screen.getByTestId('bottom-nav-antrenor').props.accessibilityState).toEqual({ selected: true });
    fireEvent.press(screen.getByTestId('bottom-nav-progres'));
    expect(router.navigate).toHaveBeenCalledWith('/app/progres');
  });
});

describe('Signature workout preview', () => {
  it('display title, the plan list and Start through the original handler', async () => {
    setup(true);
    jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue({
      workoutTitle: 'Pull', sessionType: 'PULL', estimatedDuration: 45, exerciseCount: 1, volumeKg: 1800, intensityMod: 'normal',
      exercises: [{ id: 'ex-1', name: 'Tractiuni', engineName: 'Wide-Grip Lat Pulldown', sets: 3, targetKg: 60, targetReps: 10, restSec: 90 }],
    } as never);
    render(<WorkoutPreview />);
    await screen.findByText(/45 min/);
    expect(screen.getByTestId('preview-title').props.children).toBe('Pull');
    expect(screen.getByTestId('preview-exercise-list')).toBeTruthy();
    expect(screen.getByTestId('preview-start-cta')).toBeTruthy();
    expect(screen.getByTestId('workout-preview-back')).toBeTruthy();
  });
});
