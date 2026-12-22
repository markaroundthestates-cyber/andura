// ══ COACH-MARKS (RN port) — first-session guided bubbles ═══════════════════
// RN twin of src/react/components/Tutorial/CoachMarks.tsx: walks the declared
// steps, spotlights the step's anchor and floats a short bubble next to it.
//
// Native specifics:
//   - Renders through OverlayModal (the app-root overlay layer, never RN <Modal>).
//   - The anchor is found through the tutorial anchor registry (the web's
//     querySelector by data-testid) and measured in window coordinates, minus the
//     overlay's own window origin. Re-measured every 500 ms while open (the home
//     still loads and shifts under it); state changes only when the rect moves.
//   - The cutout is four dim rects around the spot + a volt ring (no box-shadow /
//     elevation on Android). An anchor that is absent, not laid out, or off screen
//     degrades to a centered bubble on a full dim, as on the web.
//   - The overlay absorbs every tap (no mis-taps on the spotlighted element);
//     Android back = skip (the web's Escape).

import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { t } from '../../../src/i18n/index.js';
import type { Placement, TutorialStep } from '../../../src/react/components/Tutorial/steps';
import { OverlayModal } from '../OverlayModal';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { measureAnchor, measureNode, type WindowRect } from './anchors';

// Same geometry constants as the web.
const SPOT_PAD = 8;
const BUBBLE_W = 280;
const BUBBLE_GAP = 12;
const EDGE = 12;
const EST_BUBBLE_H = 150;
const DIM = 'rgba(5,6,10,0.74)';
const REMEASURE_MS = 500;

export interface CoachMarkLayout {
  spot: WindowRect | null;
  top: number;
  left: number;
  width: number;
}

/**
 * Where the spotlight and the bubble go (web CoachMarks math). `anchor` is
 * relative to the overlay; null, or a rect that is not on screen, centers the
 * bubble with no spotlight.
 */
export function layoutCoachMark(
  anchor: WindowRect | null,
  vw: number,
  vh: number,
  placement: Placement | undefined,
): CoachMarkLayout {
  const width = Math.min(BUBBLE_W, vw - EDGE * 2);
  const onScreen =
    anchor !== null && anchor.y + anchor.height > 0 && anchor.y < vh && anchor.x + anchor.width > 0 && anchor.x < vw;
  if (!anchor || !onScreen) {
    return { spot: null, top: Math.round(vh / 2 - 90), left: Math.round(vw / 2 - width / 2), width };
  }
  const spot = {
    x: anchor.x - SPOT_PAD,
    y: anchor.y - SPOT_PAD,
    width: anchor.width + SPOT_PAD * 2,
    height: anchor.height + SPOT_PAD * 2,
  };
  const wantTop = placement === 'top';
  const belowTop = spot.y + spot.height + BUBBLE_GAP;
  const aboveBottom = spot.y - BUBBLE_GAP;
  const fitsBelow = belowTop + EST_BUBBLE_H <= vh - EDGE;
  const fitsAbove = aboveBottom - EST_BUBBLE_H >= EDGE;
  const placeBelow = wantTop ? !fitsAbove && fitsBelow : fitsBelow || !fitsAbove;
  let top = placeBelow ? belowTop : aboveBottom - EST_BUBBLE_H;
  top = Math.max(EDGE, Math.min(top, vh - EDGE - EST_BUBBLE_H));
  let left = spot.x + spot.width / 2 - width / 2;
  left = Math.max(EDGE, Math.min(left, vw - EDGE - width));
  return { spot, top, left, width };
}

function sameRect(a: WindowRect | null, b: WindowRect | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

interface CoachMarksProps {
  steps: readonly TutorialStep[];
  /** User finished the last step ("Gata"). */
  onComplete: () => void;
  /** User bailed (back / "sari peste tutorial"). */
  onSkip: () => void;
}

export function CoachMarks({ steps, onComplete, onSkip }: CoachMarksProps): React.JSX.Element | null {
  const { colors } = useTheme();
  const win = useWindowDimensions();
  const [idx, setIdx] = useState(0);
  const [rect, setRect] = useState<WindowRect | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const rootRef = useRef<View>(null);
  // The overlay mounts in the app-root layer a beat after this component, so the
  // first measure may find no root yet: its onLayout measures again.
  const measureRef = useRef<(() => void) | null>(null);

  const total = steps.length;
  const step = steps[idx];
  const isLast = idx === total - 1;
  const anchor = step?.anchor ?? null;

  useEffect(() => {
    setRect(null);
    if (!anchor) return undefined;
    let alive = true;
    const run = (): void => {
      void Promise.all([measureNode(rootRef.current), measureAnchor(anchor)]).then(([root, a]) => {
        if (!alive) return;
        const next = root && a ? { x: a.x - root.x, y: a.y - root.y, width: a.width, height: a.height } : null;
        setRect((prev) => (sameRect(prev, next) ? prev : next));
      });
    };
    measureRef.current = run;
    run();
    const id = setInterval(run, REMEASURE_MS);
    return () => {
      alive = false;
      measureRef.current = null;
      clearInterval(id);
    };
  }, [anchor]);

  if (!step) return null;

  const vw = size?.w ?? win.width;
  const vh = size?.h ?? win.height;
  const { spot, top, left, width } = layoutCoachMark(rect, vw, vh, step.placement);
  const volt = colors.varColor('--volt');

  const next = (): void => {
    if (isLast) onComplete();
    else setIdx((i) => i + 1);
  };

  const onLayout = (e: LayoutChangeEvent): void => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    measureRef.current?.();
  };

  const title = t(`${step.key}.title`);
  const body = t(`${step.key}.body`);

  return (
    <OverlayModal onRequestClose={onSkip}>
      <View
        ref={rootRef}
        testID="tutorial-overlay"
        collapsable={false}
        onLayout={onLayout}
        onStartShouldSetResponder={() => true}
        style={StyleSheet.absoluteFill}
      >
        <View testID="tutorial-dim" pointerEvents="none" style={StyleSheet.absoluteFill}>
          {spot ? (
            <>
              <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: Math.max(0, spot.y), backgroundColor: DIM }} />
              <View style={{ position: 'absolute', left: 0, right: 0, top: spot.y + spot.height, bottom: 0, backgroundColor: DIM }} />
              <View style={{ position: 'absolute', left: 0, top: spot.y, width: Math.max(0, spot.x), height: spot.height, backgroundColor: DIM }} />
              <View
                style={{ position: 'absolute', left: spot.x + spot.width, right: 0, top: spot.y, height: spot.height, backgroundColor: DIM }}
              />
              <View
                testID="tutorial-spotlight"
                style={{
                  position: 'absolute',
                  left: spot.x,
                  top: spot.y,
                  width: spot.width,
                  height: spot.height,
                  borderRadius: 16,
                  borderWidth: 3,
                  borderColor: volt,
                }}
              />
            </>
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: DIM }]} />
          )}
        </View>

        <View
          testID="tutorial-bubble"
          accessibilityViewIsModal
          accessibilityLabel={title}
          style={{
            position: 'absolute',
            top,
            left,
            width,
            backgroundColor: colors.paper2,
            borderWidth: 1,
            borderColor: withAlpha(volt, 0.35),
            borderRadius: 14,
            paddingVertical: 14,
            paddingHorizontal: 15,
          }}
        >
          <Text
            testID="tutorial-step-counter"
            style={{ fontFamily: 'SpaceMono', fontSize: 9, letterSpacing: 1.3, textTransform: 'uppercase', color: colors.brick }}
          >
            {t('tutorial.stepCounter', { current: idx + 1, total })}
          </Text>
          <View testID="tutorial-step-text" accessibilityLiveRegion="polite">
            <Text
              testID="tutorial-title"
              style={{ fontFamily: 'SpaceGrotesk-Bold', fontSize: 15, lineHeight: 20, color: colors.ink, marginTop: 4 }}
            >
              {title}
            </Text>
            <Text testID="tutorial-body" style={{ fontFamily: 'Manrope', fontSize: 13, lineHeight: 19, color: colors.ink2, marginTop: 6 }}>
              {body}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 }}>
            <View style={{ flexDirection: 'row', gap: 4 }} importantForAccessibility="no-hide-descendants">
              {steps.map((s, i) => (
                <View
                  key={s.id}
                  style={{
                    width: i === idx ? 14 : 5,
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: i === idx ? volt : colors.ink3,
                  }}
                />
              ))}
            </View>
            <PressScale
              testID="tutorial-next"
              hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
              accessibilityRole="button"
              onPress={next}
              style={{ backgroundColor: volt, paddingVertical: 6, paddingHorizontal: 13, borderRadius: 999 }}
            >
              <Text
                style={{ fontFamily: 'SpaceMono-Bold', fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase', color: colors.onAccent }}
              >
                {isLast ? t('tutorial.controls.done') : t('tutorial.controls.next')}
              </Text>
            </PressScale>
          </View>

          {!isLast && (
            <PressScale
              testID="tutorial-skip"
              hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
              accessibilityRole="button"
              onPress={onSkip}
              style={{ alignSelf: 'center', marginTop: 8, paddingVertical: 4, paddingHorizontal: 8 }}
            >
              <Text style={{ fontSize: 11, color: colors.ink3, textDecorationLine: 'underline' }}>{t('tutorial.controls.skip')}</Text>
            </PressScale>
          )}
        </View>
      </View>
    </OverlayModal>
  );
}
