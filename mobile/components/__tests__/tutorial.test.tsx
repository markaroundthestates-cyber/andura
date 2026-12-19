// ══ FIRST-SESSION COACH-MARKS (RN port of the PWA tutorial) ═════════════════
// The gate shows the 5-step walk once for a never-trained user who has not seen
// it; "Gata" and "sari peste" both persist tutorialSeen. The spotlight follows
// the measured anchor (registry stand-in for the web's querySelector), and an
// absent / off-screen anchor degrades to a centered bubble, as on the web.

import { render, screen, fireEvent, act, waitFor, renderHook } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

const mockMeasure: {
  root: { x: number; y: number; width: number; height: number } | null;
  anchors: Record<string, { x: number; y: number; width: number; height: number }>;
} = { root: null, anchors: {} };

jest.mock('../Tutorial/anchors', () => {
  const actual = jest.requireActual('../Tutorial/anchors');
  return {
    ...actual,
    measureNode: (node: unknown) =>
      mockMeasure.root ? Promise.resolve(mockMeasure.root) : actual.measureNode(node),
    measureAnchor: (id: string | null) =>
      mockMeasure.root ? Promise.resolve(id ? (mockMeasure.anchors[id] ?? null) : null) : actual.measureAnchor(id),
  };
});

import { TutorialGate } from '../Tutorial/TutorialGate';
import { CoachMarks, layoutCoachMark } from '../Tutorial/CoachMarks';
import { useTutorialAnchor, measureAnchor } from '../Tutorial/anchors';
import { TUTORIAL_STEPS } from '../../../src/react/components/Tutorial/steps';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { t } from '../../../src/i18n/index.js';

beforeEach(() => {
  mockMeasure.root = null;
  mockMeasure.anchors = {};
  act(() => {
    useSettingsStore.setState({ tutorialSeen: false });
    useWorkoutStore.setState({ sessionsHistory: [] });
  });
});

describe('TutorialGate', () => {
  it('walks the 5 steps for a never-trained user and remembers "Gata"', () => {
    render(<TutorialGate />);
    expect(screen.getByTestId('tutorial-overlay')).toBeTruthy();
    expect(screen.getByText(t('tutorial.stepCounter', { current: 1, total: 5 }))).toBeTruthy();
    expect(screen.getByText(t('tutorial.steps.energy.title'))).toBeTruthy();
    for (let i = 2; i <= 5; i += 1) {
      fireEvent.press(screen.getByTestId('tutorial-next'));
      expect(screen.getByText(t('tutorial.stepCounter', { current: i, total: 5 }))).toBeTruthy();
    }
    expect(screen.getByText(t('tutorial.steps.done.title'))).toBeTruthy();
    // Last step: no skip, the button reads "Gata".
    expect(screen.queryByTestId('tutorial-skip')).toBeNull();
    expect(screen.getByText(t('tutorial.controls.done'))).toBeTruthy();
    fireEvent.press(screen.getByTestId('tutorial-next'));
    expect(screen.queryByTestId('tutorial-overlay')).toBeNull();
    expect(useSettingsStore.getState().tutorialSeen).toBe(true);
  });

  it('"sari peste" closes it for good', () => {
    render(<TutorialGate />);
    fireEvent.press(screen.getByTestId('tutorial-skip'));
    expect(screen.queryByTestId('tutorial-overlay')).toBeNull();
    expect(useSettingsStore.getState().tutorialSeen).toBe(true);
  });

  it('stays hidden once seen, or for a user who already trained', () => {
    act(() => useSettingsStore.setState({ tutorialSeen: true }));
    const a = render(<TutorialGate />);
    expect(screen.queryByTestId('tutorial-overlay')).toBeNull();
    a.unmount();

    act(() => {
      useSettingsStore.setState({ tutorialSeen: false });
      useWorkoutStore.setState({ sessionsHistory: [{ ts: Date.now() - 86_400_000 }] as never });
    });
    render(<TutorialGate />);
    expect(screen.queryByTestId('tutorial-overlay')).toBeNull();
  });
});

describe('CoachMarks spotlight', () => {
  it('spotlights the measured anchor (relative to the overlay) and drops it on an anchorless step', async () => {
    mockMeasure.root = { x: 0, y: 24, width: 360, height: 740 };
    mockMeasure.anchors = { 'readiness-energy-check-cta': { x: 20, y: 224, width: 200, height: 40 } };
    render(<CoachMarks steps={TUTORIAL_STEPS} onComplete={jest.fn()} onSkip={jest.fn()} />);
    // The dim + ring sit beside the modal bubble, so they are hidden from accessibility.
    const spot = await screen.findByTestId('tutorial-spotlight', { includeHiddenElements: true });
    expect(StyleSheet.flatten(spot.props.style)).toMatchObject({ left: 12, top: 192, width: 216, height: 56 });

    // Step 2's anchor (the start CTA) is not registered → centered, no spotlight.
    fireEvent.press(screen.getByTestId('tutorial-next'));
    await waitFor(() => expect(screen.queryByTestId('tutorial-spotlight', { includeHiddenElements: true })).toBeNull());
  });

  it('falls back to the centered bubble when nothing can be measured', () => {
    render(<CoachMarks steps={TUTORIAL_STEPS} onComplete={jest.fn()} onSkip={jest.fn()} />);
    expect(screen.queryByTestId('tutorial-spotlight', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('tutorial-bubble')).toBeTruthy();
  });
});

describe('layoutCoachMark', () => {
  it('centers the bubble without an anchor or for an off-screen one', () => {
    expect(layoutCoachMark(null, 360, 640, 'top')).toEqual({ spot: null, top: 230, left: 40, width: 280 });
    expect(layoutCoachMark({ x: 20, y: 900, width: 200, height: 40 }, 360, 640, 'top').spot).toBeNull();
  });

  it('places the bubble on the preferred side, flipping when it would clip, clamped to the edges', () => {
    // bottom wanted, fits below.
    const below = layoutCoachMark({ x: 20, y: 100, width: 200, height: 40 }, 360, 640, 'bottom');
    expect(below.spot).toEqual({ x: 12, y: 92, width: 216, height: 56 });
    expect(below.top).toBe(160);
    expect(below.left).toBe(12);
    // top wanted, fits above.
    const above = layoutCoachMark({ x: 100, y: 500, width: 200, height: 40 }, 360, 640, 'top');
    expect(above.top).toBe(492 - 12 - 150);
    expect(above.left).toBe(60);
    // top wanted but no room above → below.
    const flipped = layoutCoachMark({ x: 100, y: 60, width: 200, height: 40 }, 360, 640, 'top');
    expect(flipped.top).toBe(52 + 56 + 12);
    // a narrow screen shrinks the bubble to fit.
    expect(layoutCoachMark(null, 280, 640, undefined).width).toBe(256);
  });
});

describe('tutorial anchors', () => {
  it('registers a node while mounted and measures it; zero-area or gone → null', async () => {
    const { result } = renderHook(() => useTutorialAnchor('x-anchor'));
    result.current({ measureInWindow: (cb) => cb(4, 8, 120, 44) });
    await expect(measureAnchor('x-anchor')).resolves.toEqual({ x: 4, y: 8, width: 120, height: 44 });
    result.current({ measureInWindow: (cb) => cb(4, 8, 0, 0) });
    await expect(measureAnchor('x-anchor')).resolves.toBeNull();
    result.current(null);
    await expect(measureAnchor('x-anchor')).resolves.toBeNull();
    await expect(measureAnchor(null)).resolves.toBeNull();
  });
});
