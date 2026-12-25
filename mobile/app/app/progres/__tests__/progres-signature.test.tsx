// ══ PROGRES · SIGNATURE — the Progress tab under a Signature skin ═══════════
// Same controls as the standard theme (testIDs, presses, conditional zones), drawn with
// the Signature primitives; the body map gains tap-to-isolate on compact rows. The standard
// theme (no skin) keeps the old map: no isolation, no hint.

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';

jest.mock('expo-router', () => ({
  __esModule: true,
  useLocalSearchParams: () => ({}),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => {
      cb();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, like a focus
    }, []);
  },
}));

// An invented pack with a Signature (cut shape) and an emblem.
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
          recovery: { fresh: '#64efaf', easing: '#ffca62', loaded: '#ff8079' },
        },
      },
    },
  };
});

import Progres from '../index';
import WeightTimeline from '../weight-timeline';
import LogWeight from '../log-weight';
import { MuscleBodyMap } from '../../../../components/Progres/MuscleBodyMap';
import { useMuscleRecoveryGroups } from '../../../../components/Progres/MuscleRecoveryGrid';
import { useSkinStore } from '../../../../lib/skins/skinStore';
import { kv } from '../../../../../src/storage/kv';
import { DEV_FLAGS_KEY } from '../../../../../src/util/featureFlags.js';
import { useProgresStore } from '../../../../../src/react/stores/progresStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { todDate } from '../../../../../src/db.js';
import { t } from '../../../../../src/i18n/index.js';

const mockPush = router.push as jest.Mock;
const hidden = { includeHiddenElements: true };

function useSkin(on: boolean): void {
  kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ theme_engine_v1: true, classic_gym_look_v1: false }));
  act(() => {
    useSkinStore.setState({ id: null, mode: 'full' });
    if (on) useSkinStore.getState().pick('sig');
  });
}

function seed(): void {
  const now = Date.now();
  const day = (n: number): string => todDate(new Date(now - n * 86400000));
  act(() => {
    useProgresStore.setState({
      weightLog: [
        { kg: 80, date: day(3), ts: now - 3 * 86400000 },
        { kg: 79, date: day(0), ts: now },
      ],
      bodyData: [],
      targetObiectiv: { weightKg: null, month: null },
    });
    useOnboardingStore.setState((s) => ({ data: { ...s.data, trainingType: 'gym', sex: 'm' } }));
    useWorkoutStore.setState({ sessionsHistory: [] });
  });
}

let groupKeys: string[] = [];
function GroupProbe() {
  groupKeys = useMuscleRecoveryGroups().map((g) => g.group);
  return null;
}

const opacityOf = (testID: string, i = 0): unknown =>
  (screen.getAllByTestId(testID, hidden)[i]!.props as { opacity?: number }).opacity;

beforeEach(() => {
  mockPush.mockClear();
  seed();
});

describe('Progres tab with a Signature skin', () => {
  beforeEach(() => useSkin(true));

  it('keeps every zone and action, and the actions still navigate', async () => {
    render(<Progres />);
    await act(async () => {});
    for (const id of ['progres-home', 'progres-zone-recovery', 'muscle-body-map', 'progres-zone-actiuni']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    expect(screen.queryByTestId('tdee-strip')).toBeNull();
    fireEvent.press(screen.getByTestId('cta-log-weight'));
    fireEvent.press(screen.getByTestId('focus-nutrition'));
    expect(screen.getByTestId('progres-zone-azi')).toBeTruthy();
    expect(screen.getByTestId('tdee-strip')).toBeTruthy();
    fireEvent.press(screen.getByTestId('focus-strength'));
    expect(screen.getByTestId('progres-zone-compozitie')).toBeTruthy();
    fireEvent.press(screen.getByTestId('focus-body'));
    for (const id of ['progres-zone-obiectiv','progres-zone-compozitie','progres-zone-tendinta','progres-trend-sparkline']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    fireEvent.press(screen.getByTestId('cta-weight-timeline'));
    expect(mockPush).toHaveBeenCalledTimes(2);
  });

  it('body map: all groups as compact rows; a tap isolates, turns the view, a second tap clears', () => {
    render(<><GroupProbe /><MuscleBodyMap /></>);
    expect(groupKeys).toHaveLength(11);
    for (const g of groupKeys) {
      const row = screen.getByTestId(`body-readout-${g}`);
      expect(StyleSheet.flatten(row.props.style).minHeight).toBeGreaterThanOrEqual(30);
    }
    expect(screen.getByTestId('body-map-hint')).toHaveTextContent(t('progres.recovery.bodyMap.locateHint'));
    // Glutes are only on the back: the map turns to the back and dims the rest.
    expect(screen.queryByTestId('body-region-fese', hidden)).toBeNull();
    fireEvent.press(screen.getByTestId('body-readout-fese'));
    expect(screen.getByTestId('body-map-figure').props.accessibilityLabel).toBe(t('progres.recovery.bodyMap.figureAltBack'));
    expect(opacityOf('body-region-fese')).toBeUndefined();
    expect(opacityOf('body-region-spate')).toBe(0.1);
    expect(screen.getByTestId('body-readout-fese').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(screen.getByTestId('body-map-hint')).not.toHaveTextContent(t('progres.recovery.bodyMap.locateHint'));
    // Second tap clears.
    fireEvent.press(screen.getByTestId('body-readout-fese'));
    expect(opacityOf('body-region-spate')).toBeUndefined();
    expect(screen.getByTestId('body-map-hint')).toHaveTextContent(t('progres.recovery.bodyMap.locateHint'));
  });

  it('body map: Front / Back switches the view and clears the pick', () => {
    render(<MuscleBodyMap />);
    fireEvent.press(screen.getByTestId('body-readout-umeri'));
    // Shoulders are on the front already: the view stays.
    expect(screen.getByTestId('body-map-figure').props.accessibilityLabel).toBe(t('progres.recovery.bodyMap.figureAlt'));
    expect(opacityOf('body-region-piept')).toBe(0.1);
    fireEvent.press(screen.getByTestId('body-map-view-back'));
    expect(screen.getByTestId('body-map-figure').props.accessibilityLabel).toBe(t('progres.recovery.bodyMap.figureAltBack'));
    expect(opacityOf('body-region-spate')).toBeUndefined();
    expect(screen.getByTestId('body-map-empty')).toBeTruthy();
  });

  it('the seal is decoration: hidden from screen readers, no touches', () => {
    render(<MuscleBodyMap />);
    const seal = screen.getByTestId('signature-seal', hidden);
    expect(seal.props.pointerEvents).toBe('none');
    expect(seal.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('weight timeline: the range pill still filters', () => {
    render(<WeightTimeline />);
    expect(screen.getByTestId('weight-timeline-range-tabs')).toBeTruthy();
    fireEvent.press(screen.getByTestId('weight-timeline-range-all'));
    expect(screen.getByTestId('weight-timeline-range-all').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(screen.getByTestId('weight-timeline-range-label', hidden)).toHaveTextContent(t('progres.weightTimeline.rangeLabelAll'));
    fireEvent.press(screen.getByTestId('weight-timeline-logs-cta'));
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('log weight: save stays disabled until valid, cancel navigates', () => {
    render(<LogWeight />);
    expect(screen.getByTestId('weight-save').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    fireEvent.press(screen.getByTestId('weight-cancel'));
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});

describe('Progres tab without a skin (standard theme)', () => {
  beforeEach(() => useSkin(false));

  it('keeps the standard body map: no isolation rows, no hint', () => {
    render(<MuscleBodyMap />);
    expect(screen.queryByTestId('body-map-hint')).toBeNull();
    expect(screen.getByTestId('body-readout-piept').props.onPress).toBeUndefined();
    expect(screen.queryByTestId('signature-seal', hidden)).toBeNull();
  });
});
