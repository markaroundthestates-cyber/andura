// ══ ISTORIC WAVE (W5) — store-connected screen + component tests ═══════════
// Proves the ported Istoric tab renders against the SAME web stores (workoutStore
// kv-backed via the MMKV mock) with no native bridge: empty state, populated
// list (FlatList rows + drill-down nav to the original index), PR-wall preview +
// "see all" nav, the CalendarHeatmap month nav, the RatingsStrip90Day buckets +
// empty state, the PrWall screen stats, and the IstoricDetail breakdown + delete.
// expo-router is stubbed (router.push/replace + useLocalSearchParams) — the only
// framework edge; the store/aggregate logic is what these prove.

import { StyleSheet } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

let mockSearchParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockSearchParams,
}));

// Pull the mocked router so the asserts read the same jest.fn instances the
// screens call. mockSearchParams stays mutable per test (used by the factory's
// useLocalSearchParams closure).
import { router } from 'expo-router';
const push = router.push as jest.Mock;
const replace = router.replace as jest.Mock;

import Istoric from '../../app/app/istoric/index';
import PrWall from '../../app/app/istoric/pr-wall';
import IstoricDetail from '../../app/app/istoric/[sessionId]';
import { computeBuckets } from '../Istoric/RatingsStrip90Day';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { DB } from '../../../src/db.js';
import type { SessionRating } from '../../../src/react/lib/sessionRating';
import { t } from '../../../src/i18n/index.js';
import { kv } from '../../../src/storage/kv';

const DAY = 86_400_000;

// A populated session WITH a per-exercise breakdown (drives rating chip + PR +
// the detail table + the PR-wall aggregate). `ts` recent so it lands in the
// 90-day ratings window.
function seededSession(ts: number, rating: SessionRating = 'greu') {
  return {
    title: 'Push A',
    meta: '3 exercitii',
    ts,
    sets: 9,
    durationMin: 52,
    volumeKg: 4200,
    exercises: [
      {
        exerciseId: 'bench',
        exerciseName: 'Impins din piept',
        peakOneRM: 110,
        totalVolume: 3000,
        sets: [
          { kg: 80, reps: 8, rating, timestamp: ts, isPR: true },
          { kg: 80, reps: 6, rating, timestamp: ts, isPR: false },
        ],
      },
    ],
  };
}

// The plain classic look, kept behind classic_gym_look_v1 (the gym look: gymLook.test).
beforeEach(() => kv.setItem('_devFlags', JSON.stringify({ classic_gym_look_v1: false })));

beforeEach(() => {
  push.mockClear();
  replace.mockClear();
  mockSearchParams = {};
  act(() => {
    useWorkoutStore.setState({ sessionsHistory: [], streak: 0 });
  });
});

describe('Istoric landing (RN)', () => {
  it('renders the honest empty state with zero sessions', () => {
    render(<Istoric />);
    expect(screen.getByTestId('istoric-home')).toBeTruthy();
    expect(screen.getByTestId('istoric-empty')).toBeTruthy();
    expect(screen.getByTestId('istoric-stats-grid')).toBeTruthy();
    // Stat trio reads 0 with no data.
    expect(screen.getByTestId('stats-total')).toHaveTextContent('0');
  });

  it('renders the session list + drills to the session ts on tap (PWA route key)', () => {
    const ts = Date.now() - 2 * DAY;
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(ts)], streak: 3 });
    });
    render(<Istoric />);

    expect(screen.getByTestId('istoric-list')).toBeTruthy();
    const row = screen.getByTestId('istoric-session-0');
    expect(row).toBeTruthy();
    // PR trophy present (the seeded set isPR=true).
    expect(screen.getByTestId('istoric-session-0-pr')).toBeTruthy();

    expect(screen.queryByTestId('istoric-session-0-detail')).toBeNull();
    fireEvent.press(row);
    expect(push).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('istoric-session-0-details'));
    // Detail route keyed by session ts, as on the PWA.
    expect(push).toHaveBeenCalledWith(`/app/istoric/${ts}`);
  });

  it('opens and closes record details in the Records tab', () => {
    const ts = Date.now() - DAY;
    DB.set('pr-records', [{ ex: 'Barbell Bench Press', kg: 80, reps: 8, ts }]);
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(ts)] });
    });
    render(<Istoric />);
    expect(screen.queryByTestId('istoric-pr-wall')).toBeNull();
    fireEvent.press(screen.getByTestId('istoric-tab-records'));
    expect(screen.queryByTestId('istoric-list')).toBeNull();
    expect(screen.getByTestId('istoric-pr-wall')).toBeTruthy();
    expect(screen.getByTestId('pr-row-0')).toBeTruthy();

    expect(screen.queryByTestId('pr-row-detail-0')).toBeNull();
    fireEvent.press(screen.getByTestId('pr-row-0'));
    expect(screen.getByTestId('pr-row-detail-0')).toBeTruthy();
    fireEvent.press(screen.getByTestId('pr-row-0'));
    expect(screen.queryByTestId('pr-row-detail-0')).toBeNull();
    DB.set('pr-records', []);
  });

  it('previews three sessions and expands or collapses the list', () => {
    const ts = Date.now();
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [1, 2, 3, 4].map((n) => seededSession(ts - n * DAY)) });
    });
    render(<Istoric />);
    expect(screen.getByTestId('istoric-session-2')).toBeTruthy();
    expect(screen.queryByTestId('istoric-session-3')).toBeNull();
    fireEvent.press(screen.getByTestId('istoric-expand'));
    expect(screen.getByTestId('istoric-session-3')).toBeTruthy();
    fireEvent.press(screen.getByTestId('istoric-expand'));
    expect(screen.queryByTestId('istoric-session-3')).toBeNull();
  });

  it('renders the calendar heatmap + steps months via the chevrons', () => {
    render(<Istoric />);
    expect(screen.getByTestId('calendar-heatmap')).toBeTruthy();
    const label = screen.getByTestId('cal-month-label').props.children.join('');
    fireEvent.press(screen.getByTestId('cal-prev'));
    const prevLabel = screen.getByTestId('cal-month-label').props.children.join('');
    expect(prevLabel).not.toBe(label);
    fireEvent.press(screen.getByTestId('cal-next'));
    expect(screen.getByTestId('cal-month-label').props.children.join('')).toBe(label);
  });
});

describe('RatingsStrip90Day (RN)', () => {
  it('renders the empty card when no sessions fall in the window', () => {
    render(<Istoric />);
    expect(screen.getByTestId('ratings-empty')).toBeTruthy();
  });

  it('renders bucket bars + counts when sessions land in the window', () => {
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(Date.now() - DAY, 'greu')] });
    });
    render(<Istoric />);
    expect(screen.getByTestId('rh-strip')).toBeTruthy();
    // One 'greu' session → count-greu === 1.
    expect(screen.getByTestId('count-greu')).toHaveTextContent('1');
  });

  it('computeBuckets places a session into the newest column + counts it', () => {
    const now = 1_700_000_000_000;
    const { weeks, counts } = computeBuckets([{ ts: now - DAY, exercises: [{ sets: [{ rating: 'usor' }] }] }], now);
    expect(counts.usor).toBe(1);
    expect(counts.total).toBe(1);
    // Newest week = last column (index 12).
    expect(weeks[12]).toHaveLength(1);
  });
});

describe('PrWall (RN)', () => {
  it('renders the empty state with no PRs', () => {
    render(<PrWall />);
    expect(screen.getByTestId('pr-wall')).toBeTruthy();
    expect(screen.getByTestId('pr-wall-empty')).toBeTruthy();
    expect(screen.getByTestId('pr-wall-stat-total')).toHaveTextContent('0');
  });

  it('renders the PR list + stats from a session with PR sets', () => {
    const ts = Date.now() - DAY;
    DB.set('pr-records', [{ ex: 'Barbell Bench Press', kg: 80, reps: 8, ts }]);
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(ts)] });
    });
    render(<PrWall />);
    expect(screen.getByTestId('pr-wall-list')).toBeTruthy();
    expect(screen.getByTestId('pr-wall-row-0')).toBeTruthy();
    expect(screen.getByTestId('pr-wall-stat-total')).toHaveTextContent('1');
    expect(screen.getByTestId('pr-wall-stat-exercises')).toHaveTextContent('1');
    DB.set('pr-records', []);
  });

  it('navigates back to the istoric tab', () => {
    render(<PrWall />);
    fireEvent.press(screen.getByTestId('pr-wall-back'));
    expect(replace).toHaveBeenCalledWith('/app/istoric');
  });
});

describe('IstoricDetail (RN)', () => {
  it('renders the missing state for an out-of-range id', () => {
    mockSearchParams = { sessionId: '99' };
    render(<IstoricDetail />);
    expect(screen.getByTestId('istoric-detail-missing')).toBeTruthy();
  });

  it('renders the session detail + breakdown table for a valid id', () => {
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(Date.now() - DAY)] });
    });
    mockSearchParams = { sessionId: '0' };
    render(<IstoricDetail />);
    expect(screen.getByTestId('istoric-detail')).toBeTruthy();
    expect(screen.getByTestId('istoric-detail-breakdown')).toBeTruthy();
    expect(screen.getByTestId('detail-ex-bench')).toBeTruthy();
    expect(screen.getByTestId('detail-set-bench-0')).toBeTruthy();
    expect(screen.getByTestId('detail-sets')).toBeTruthy();
  });

  it('fixing a set: 0 kg on a loaded lift or empty reps says why, stays open and saves nothing', () => {
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(Date.now() - DAY)] });
    });
    mockSearchParams = { sessionId: '0' };
    render(<IstoricDetail />);
    const set0 = () => useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0];
    fireEvent.press(screen.getByTestId('detail-set-fix-bench-0'));
    fireEvent.changeText(screen.getByTestId('detail-edit-kg-bench-0'), '0');
    fireEvent.press(screen.getByTestId('detail-edit-save-bench-0'));
    expect(screen.getByTestId('detail-set-edit-error')).toHaveTextContent(t('setLog.kgError'));
    fireEvent.changeText(screen.getByTestId('detail-edit-kg-bench-0'), '75');
    fireEvent.changeText(screen.getByTestId('detail-edit-reps-bench-0'), '');
    fireEvent.press(screen.getByTestId('detail-edit-save-bench-0'));
    expect(screen.getByTestId('detail-set-edit-error')).toHaveTextContent(t('setLog.repsError'));
    expect(set0()).toMatchObject({ kg: 80, reps: 8 });
    fireEvent.changeText(screen.getByTestId('detail-edit-reps-bench-0'), '9');
    fireEvent.press(screen.getByTestId('detail-edit-save-bench-0'));
    expect(set0()).toMatchObject({ kg: 75, reps: 9 });
  });

  it('deletes one set via the two-tap confirm, on 48 dp targets', () => {
    const ts = Date.now() - DAY;
    const s = seededSession(ts);
    const first = s.exercises[0]!.sets[0]!;
    s.exercises[0]!.sets = [first, { ...first, kg: 82.5, timestamp: first.timestamp + 150_000 }];
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [s] });
    });
    mockSearchParams = { sessionId: String(ts) };
    render(<IstoricDetail />);
    fireEvent.press(screen.getByTestId('detail-set-fix-bench-0'));
    const cta = screen.getByTestId('set-delete-cta');
    expect(cta.props.accessibilityLabel).toBe(t('setDelete.ctaAria', { n: 1 }));
    expect(StyleSheet.flatten(cta.props.style).minHeight).toBeGreaterThanOrEqual(48);
    fireEvent.press(cta);
    expect(StyleSheet.flatten(screen.getByTestId('set-delete-accept').props.style).minHeight).toBeGreaterThanOrEqual(48);
    fireEvent.press(screen.getByTestId('set-delete-accept'));
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets.map((x) => x.kg)).toEqual([82.5]);
    expect(screen.queryByTestId('detail-set-bench-1')).toBeNull();
  });

  it('deletes the session via the two-tap confirm + returns to the tab', () => {
    const ts = Date.now() - DAY;
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(ts)] });
    });
    mockSearchParams = { sessionId: '0' };
    render(<IstoricDetail />);

    fireEvent.press(screen.getByTestId('istoric-detail-delete-cta'));
    expect(screen.getByTestId('istoric-detail-delete-question')).toBeTruthy();
    fireEvent.press(screen.getByTestId('istoric-detail-delete-accept'));

    expect(replace).toHaveBeenCalledWith('/app/istoric');
    expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(0);
  });
});

describe('Istoric parity (RN)', () => {
  it('records tab shows the PWA empty state with no PRs', () => {
    DB.set('pr-records', []);
    render(<Istoric />);
    fireEvent.press(screen.getByTestId('istoric-tab-records'));
    expect(screen.getByTestId('istoric-records-empty')).toBeTruthy();
  });

  it('detail shows seconds for a timed set, no 1RM, no edit, and the metric summary', () => {
    const ts = Date.now() - DAY;
    act(() => {
      useWorkoutStore.setState({
        sessionsHistory: [
          {
            title: 'Core',
            meta: '1 exercitiu',
            ts,
            exercises: [
              {
                exerciseId: 'plank',
                exerciseName: 'Plank',
                peakOneRM: 0,
                totalVolume: 0,
                sets: [
                  { kg: 0, reps: 0, durationSec: 60, rating: 'potrivit', timestamp: ts },
                  { kg: 0, reps: 0, durationSec: 45, rating: 'greu', timestamp: ts },
                ],
              },
            ],
          },
        ] as never,
      });
    });
    mockSearchParams = { sessionId: String(ts) };
    render(<IstoricDetail />);
    expect(screen.getByText('60 s')).toBeTruthy();
    expect(screen.queryByTestId('detail-ex-1rm')).toBeNull();
    expect(screen.queryByTestId('detail-set-fix-plank-0')).toBeNull();
    expect(screen.getByTestId('detail-ex-volume').props.children).toContain('60');
  });

  it('detail labels a reps PR by type and shows the training partner', () => {
    const ts = Date.now() - DAY;
    const s = seededSession(ts);
    (s.exercises[0]!.sets[0] as Record<string, unknown>).prType = 'reps';
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [{ ...s, fromPartner: 'Alex' }] as never });
    });
    mockSearchParams = { sessionId: String(ts) };
    render(<IstoricDetail />);
    expect(screen.getByTestId('istoric-detail-from-partner')).toBeTruthy();
    expect(screen.getByText(new RegExp(t('istoric.detail.prBadge.reps')))).toBeTruthy();
  });
});

describe('Istoric lifetime total includes the archived overflow (PWA parity)', () => {
  it('adds sessions past the 500 cap to the Total Sessions tile', async () => {
    const { archiveSession, clearArchive } = require('../../../src/react/lib/dexieMigration');
    const { waitFor } = require('@testing-library/react-native');
    await clearArchive();
    await archiveSession({ ts: 1000, title: 'Old A', sets: 1, exercises: [] });
    await archiveSession({ ts: 2000, title: 'Old B', sets: 1, exercises: [] });
    act(() => {
      useWorkoutStore.setState({ sessionsHistory: [seededSession(Date.now() - 2 * DAY)] });
    });
    render(<Istoric />);
    await waitFor(() => expect(screen.getByTestId('stats-total')).toHaveTextContent('3'));
    await clearArchive();
  });
});
