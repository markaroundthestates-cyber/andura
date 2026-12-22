// ══ REST OVERLAY (RN port) — V2 Coach Rail 120px ring + next-set load ═════
// RN twin of src/react/components/Workout/RestOverlay.tsx. Pinned cleanly to
// bottom (12px — BottomNav is hidden in-session), 120px SVGCountdownRing,
// dynamic accent border, and next-set / next-exercise opening load preview.

import { View, Text, useWindowDimensions } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { SkipForward } from 'lucide-react-native';
import { SVGCountdownRing } from './SVGCountdownRing';
import { PressScale } from '../Press';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { SIGNATURE_FONTS, SIGNATURE_METRICS, useSignature } from '../signature';
import { t } from '../../../src/i18n/index.js';

interface RestOverlayProps {
  countdownSec: number;
  initialRestSec: number;
  onSkip: () => void;
  currentExerciseName?: string;
  nextExerciseName?: string | undefined;
  nextSetKg?: number | undefined;
  nextSetReps?: number | undefined;
  nextSetIsBodyweight?: boolean | undefined;
  nextSetPerHand?: boolean | undefined;
}

export function RestOverlay({
  countdownSec,
  initialRestSec,
  onSkip,
  currentExerciseName,
  nextExerciseName,
  nextSetKg,
  nextSetReps,
  nextSetIsBodyweight,
  nextSetPerHand,
}: RestOverlayProps): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  // Gym look: the same content on one tall centred card, the time large enough for a metre away.
  const gym = sig.shape === 'gym';
  const ring = useWindowDimensions().height < 700 ? 160 : 200;

  const hasNextSet =
    Number.isFinite(nextSetKg) && Number.isFinite(nextSetReps) && (nextSetReps as number) > 0;
  const nextSetLoad = hasNextSet
    ? nextSetIsBodyweight
      ? t('restOverlay.nextSetBodyweight', { reps: nextSetReps as number })
      : t('restOverlay.nextSetLoad', {
          kg: nextSetPerHand
            ? t('setLog.kgPerHand', { kg: nextSetKg as number })
            : `${nextSetKg as number} kg`,
          reps: nextSetReps as number,
        })
    : null;

  const textInk = isDark || gym ? colors.ink : '#f3f5fc';
  // The card stays dark in Light: the deep accent does not read on it, its bright pair does.
  const accentInk = isDark ? colors.brick : colors.ctaPair[0];

  return (
    <Animated.View
      entering={reduced ? undefined : SlideInDown.duration(280)}
      testID="rest-overlay"
      accessibilityRole="alert"
      accessibilityLabel={t('restOverlay.ariaLabel')}
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: 12,
        zIndex: 40,
        flexDirection: gym ? 'column' : 'row',
        alignItems: 'center',
        gap: 18,
        borderRadius: signed ? Math.max(sig.radius, 2) : 24,
        paddingHorizontal: 18,
        paddingVertical: 20,
        // Opaque: Android elevation on a translucent fill paints a dark frame.
        backgroundColor: colors.surface.rest,
        borderWidth: 1.5,
        borderColor: gym ? sig.edge : colors.brick,
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 8 },
        elevation: 10,
      }}
    >
      <SVGCountdownRing
        totalSec={initialRestSec}
        remainingSec={countdownSec}
        diameter={gym ? ring : 114}
        strokeWidth={gym ? 5 : 8}
        timeColor={gym && countdownSec <= 10 ? sig.accent : textInk}
        timeSize={gym ? Math.round(ring * 0.3) : undefined}
      />
      <View style={gym ? { alignSelf: 'stretch', alignItems: 'center' } : { flex: 1, minWidth: 0 }}>
        <Text
          className={signed ? undefined : 'font-mono uppercase'}
          style={
            signed
              ? { fontFamily: SIGNATURE_FONTS.label, fontSize: SIGNATURE_METRICS.label, letterSpacing: 1.4, textTransform: 'uppercase', color: sig.accent }
              : { fontSize: 11, fontWeight: '700', letterSpacing: 1.4, color: accentInk }
          }
        >
          {t('restOverlay.kicker')}
        </Text>
        {currentExerciseName ? (
          <Text
            testID="rest-context-line"
            style={{ fontStyle: 'italic', fontSize: 14.5, lineHeight: 20, marginTop: 3, color: textInk, textAlign: gym ? 'center' : undefined }}
          >
            {t('restOverlay.recovering', { name: currentExerciseName })}
          </Text>
        ) : null}
        {nextExerciseName ? (
          <Text
            testID="rest-up-next"
            style={{ fontSize: gym ? 14 : 12, fontWeight: '600', lineHeight: gym ? 20 : 17, marginTop: 5, color: textInk, textAlign: gym ? 'center' : undefined }}
          >
            {nextSetLoad
              ? t('restOverlay.upNextWithSet', { name: nextExerciseName, set: nextSetLoad })
              : t('workout.upNext', { name: nextExerciseName })}
          </Text>
        ) : null}
        {!nextExerciseName && nextSetLoad ? (
          <Text
            testID="rest-next-set"
            style={{ fontSize: gym ? 14 : 12, fontWeight: '600', lineHeight: gym ? 20 : 17, marginTop: 5, color: textInk, textAlign: gym ? 'center' : undefined }}
          >
            {t('restOverlay.nextSet', { set: nextSetLoad })}
          </Text>
        ) : null}
        <PressScale
          testID="rest-skip"
          hitSlop={{ top: 7, bottom: 7 }}
          accessibilityRole="button"
          onPress={onSkip}
          style={{
            alignSelf: gym ? 'center' : 'flex-start',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 7,
            marginTop: 12,
            borderRadius: signed ? Math.min(Math.max(sig.radius, 2), 24) : 12,
            paddingHorizontal: 14,
            paddingVertical: 9,
            minHeight: signed ? SIGNATURE_METRICS.minTouch : undefined,
            backgroundColor: gym ? withAlpha(sig.accent, 0.1) : 'rgba(255,255,255,0.12)',
            borderWidth: 1,
            borderColor: gym ? sig.edge : 'rgba(255,255,255,0.35)',
          }}
        >
          <SkipForward size={15} color={textInk} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: textInk }}>
            {t('restOverlay.skipCta')}
          </Text>
        </PressScale>
      </View>
    </Animated.View>
  );
}
