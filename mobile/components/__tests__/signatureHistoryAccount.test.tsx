// Signature History + Account: with a Signature pack the screens wear its cards and
// labels, and every control of the standard screens is still there and still works.
import { act, fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('../../lib/skins/packs', () => {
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
          accent: '#ff655e', background: '#13080d', surface: '#391319', onAccent: '#100d12', radius: 4, shape: 'filigree', title: 'condensed',
          recovery: { fresh: '#64efaf', easing: '#ffca62', loaded: '#ff8079' },
        },
      },
    },
  };
});

let mockSearchParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  useLocalSearchParams: () => mockSearchParams,
  usePathname: () => '/app/cont',
}));

import { router } from 'expo-router';
import { kv } from '../../../src/storage/kv';
import { DEV_FLAGS_KEY } from '../../../src/util/featureFlags.js';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { DB } from '../../../src/db.js';
import { useSkinStore } from '../../lib/skins/skinStore';
import Istoric from '../../app/app/istoric/index';
import PrWall from '../../app/app/istoric/pr-wall';
import IstoricDetail from '../../app/app/istoric/[sessionId]';
import Cont from '../../app/app/cont/index';

const push = router.push as jest.Mock;
const replace = router.replace as jest.Mock;
const hidden = { includeHiddenElements: true };

function session(ts: number) {
  return {
    title: 'Push A', meta: '3 exercitii', ts, sets: 9, durationMin: 52, volumeKg: 4200,
    exercises: [{
      exerciseId: 'bench', exerciseName: 'Impins din piept', peakOneRM: 110, totalVolume: 3000,
      sets: [
        { kg: 80, reps: 8, rating: 'greu' as const, timestamp: ts, isPR: true },
        { kg: 70, reps: 6, rating: 'potrivit' as const, timestamp: ts, isPR: false },
      ],
    }],
  };
}

beforeEach(() => {
  push.mockClear();
  replace.mockClear();
  mockSearchParams = {};
  kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ theme_engine_v1: true, classic_gym_look_v1: false }));
  act(() => {
    useSkinStore.setState({ id: null, mode: 'full' });
    useSkinStore.getState().pick('sig');
    useWorkoutStore.setState({ sessionsHistory: [], streak: 0 });
  });
});

afterEach(() => DB.set('pr-records', []));

afterAll(() => {
  act(() => useSkinStore.setState({ id: null, mode: 'full' }));
});

describe('Signature History', () => {
  it('keeps tabs, expand, records and the drill-down on Signature cards', () => {
    const now = Date.now();
    DB.set('pr-records', [{ ex: 'Barbell Bench Press', kg: 80, reps: 8, ts: now }]);
    act(() => useWorkoutStore.setState({ sessionsHistory: [0, 1, 2, 3].map((i) => session(now - i * 86_400_000)) }));
    render(<Istoric />);
    expect(screen.getAllByTestId('signature-card-body').length).toBeGreaterThan(0);
    expect(screen.getByTestId('calendar-heatmap')).toBeTruthy();
    expect(screen.queryByTestId('ratings-strip-90day')).toBeNull();
    const cell = 'cal-cell-' + new Date(now).getDate();
    fireEvent.press(screen.getByTestId(cell));
    expect(screen.queryByTestId('istoric-session-1')).toBeNull();
    fireEvent.press(screen.getByTestId(cell));

    fireEvent.press(screen.getByTestId('istoric-expand'));
    expect(screen.getByTestId('istoric-session-3')).toBeTruthy();
    fireEvent.press(screen.getByTestId('istoric-session-0'));
    fireEvent.press(screen.getByTestId('istoric-session-0-details'));
    expect(push).toHaveBeenCalledWith(`/app/istoric/${now}`);

    fireEvent.press(screen.getByTestId('istoric-tab-records'));
    expect(screen.getByTestId('istoric-tab-records').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('istoric-pr-wall')).toBeTruthy();
    fireEvent.press(screen.getByTestId('pr-row-0'));
    expect(screen.getByTestId('pr-row-detail-0')).toBeTruthy();
    // Changing month clears a day filter but never switches the tab away from Records.
    fireEvent.press(screen.getByTestId('cal-prev'));
    expect(screen.getByTestId('istoric-tab-records').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('istoric-pr-wall')).toBeTruthy();
  });

  it('standard calendar: day cells stay plain labelled views (no button, no disabled state)', () => {
    act(() => useSkinStore.setState({ id: null, mode: 'full' }));
    const now = Date.now();
    act(() => useWorkoutStore.setState({ sessionsHistory: [session(now)] }));
    render(<Istoric />);
    const cell = screen.getByTestId('cal-cell-' + new Date(now).getDate());
    expect(cell.props.accessibilityRole).toBeUndefined();
    expect(cell.props.accessibilityState).toBeUndefined();
    expect(cell.props.onClick ?? cell.props.onPress).toBeUndefined();
    expect(cell.props.accessibilityLabel).toBeTruthy();
  });

  it('PR wall keeps its stats and rows', () => {
    DB.set('pr-records', [{ ex: 'Barbell Bench Press', kg: 80, reps: 8, ts: Date.now() }]);
    act(() => useWorkoutStore.setState({ sessionsHistory: [session(Date.now())] }));
    render(<PrWall />);
    expect(screen.getByTestId('pr-wall-stat-total')).toHaveTextContent('1');
    expect(screen.getByTestId('pr-wall-row-0')).toBeTruthy();
    fireEvent.press(screen.getByTestId('pr-wall-back'));
    expect(replace).toHaveBeenCalledWith('/app/istoric');
  });

  it('session detail: stat rows, the record headline, set edit and two-tap delete', () => {
    const ts = Date.now();
    act(() => useWorkoutStore.setState({ sessionsHistory: [session(ts)] }));
    mockSearchParams = { sessionId: String(ts) };
    render(<IstoricDetail />);
    expect(screen.getByTestId('detail-sets')).toHaveTextContent(/9/);
    expect(screen.getByTestId('detail-volume')).toBeTruthy();
    expect(screen.getByTestId('istoric-detail-pr')).toHaveTextContent(/Impins din piept/);
    expect(screen.getByTestId('istoric-detail-pr')).toHaveTextContent(/80 kg × 8/);
    // Seals are decoration: hidden from screen readers.
    expect(screen.queryAllByTestId('signature-seal')).toHaveLength(0);
    expect(screen.getAllByTestId('signature-seal', hidden).length).toBeGreaterThan(0);

    fireEvent.press(screen.getByTestId('detail-set-fix-bench-1'));
    fireEvent.changeText(screen.getByTestId('detail-edit-kg-bench-1'), '72.5');
    fireEvent.press(screen.getByTestId('detail-edit-save-bench-1'));
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[1]!.kg).toBe(72.5);

    fireEvent.press(screen.getByTestId('istoric-detail-delete-cta'));
    fireEvent.press(screen.getByTestId('istoric-detail-delete-cancel'));
    fireEvent.press(screen.getByTestId('istoric-detail-delete-cta'));
    fireEvent.press(screen.getByTestId('istoric-detail-delete-accept'));
    expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(0);
    expect(replace).toHaveBeenCalledWith('/app/istoric');
  });
});

describe('Signature Account', () => {
  it('keeps every section and row; the themed avatar opens Appearance', () => {
    render(<Cont />);
    const groups = {
      cont: ['profile', 'subscription'],
      aplicatie: ['appearance', 'notifications', 'noutati'],
      'date-legal': ['datele-mele', 'confidentialitate-termeni'],
      ajutor: ['ajutor-despre', 'danger'],
      antrenament: ['prefs', 'exercitii-echipament', 'sala-mea', 'prieteni'],
    };
    expect(screen.queryByTestId('cont-row-danger')).toBeNull();
    for (const [id, rows] of Object.entries(groups)) {
      fireEvent.press(screen.getByTestId('focus-group-' + id));
      for (const row of rows) expect(screen.getByTestId('cont-row-' + row)).toBeTruthy();
    }
    fireEvent.press(screen.getByTestId('cont-row-prieteni'));
    expect(push).toHaveBeenCalledWith('/app/cont/prieteni');
    fireEvent.press(screen.getByTestId('focus-group-ajutor'));
    fireEvent.press(screen.getByTestId('cont-row-danger'));
    expect(push).toHaveBeenCalledWith('/app/cont/settings-danger');
    fireEvent.press(screen.getByTestId('cont-account-initial'));
    expect(push).toHaveBeenCalledWith('/app/cont/settings-appearance');
    expect(screen.getByTestId('cont-version')).toBeTruthy();
  });
});
