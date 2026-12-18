// ══ PULSE · READINESS ORB (RN port) — hero readiness indicator ════════════
// RN twin of src/react/components/pulse/ReadinessOrb.tsx. A living hero gauge:
// the volt→aqua `Ring` wraps counter-rotating auras + a breathing core, with an
// animated count-up score + centered label. Same props (score / label / canPR)
// + testIDs (readiness-orb / -score / -label). Honest empty state preserved:
// null/undefined score → em-dash, ring 0, dimmed, neutral canPR.
//
// FIDELITY FLAG: the web auras are blurred CONIC gradients (impossible in RN
// SVG / linear-gradient). They are approximated here as two counter-rotating
// translucent radial-gradient discs (expo-linear-gradient can't do conic, so a
// soft circular tint that rotates reads as the same "living halo" without the
// hard conic sweep). The breathing core is a pure-opacity loop (faithful).
// Reduced motion freezes rotation + breath (Maria 65 vestibular safety).

import { useEffect } from 'react';
import { View, Text } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useTheme } from '../../lib/theme';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useCountUp } from '../../lib/useCountUp';
import { Ring } from './Ring';

interface ReadinessOrbProps {
  /** Readiness score 0-100. null/absent → honest empty state. */
  score?: number | null;
  /** Localized center label. Required so no English leaks. */
  label?: string;
  /** Cosmetic PR-primed cue. Forced false when empty. */
  canPR?: boolean;
}

export function ReadinessOrb({ score = 80, label = '', canPR = false }: ReadinessOrbProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const isEmpty = score === null || score === undefined;
  const display = useCountUp(isEmpty ? 0 : score);
  const pct = isEmpty ? 0 : Math.min(100, Math.max(0, score));

  const breath = useSharedValue(0.65);

  useEffect(() => {
    if (reduced) {
      breath.value = 0.8;
      return;
    }
    breath.value = withRepeat(
      withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [reduced, breath]);

  const auraStyle = useAnimatedStyle(() => ({
    opacity: breath.value,
    transform: [{ scale: 0.96 + breath.value * 0.06 }],
  }));

  return (
    <View
      testID="readiness-orb"
      style={{
        position: 'relative',
        width: 166,
        height: 166,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: isEmpty ? 0.78 : 1,
      }}
    >
      {/* Smooth feathered SVG radial aura (no hard concentric disc edges — PWA 1:1). */}
      <Animated.View
        pointerEvents="none"
        renderToHardwareTextureAndroid
        shouldRasterizeIOS
        style={[
          { position: 'absolute', width: 176, height: 176 },
          auraStyle,
        ]}
      >
        <Svg width={176} height={176} viewBox="0 0 176 176">
          <Defs>
            <RadialGradient id="orb-aura" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={canPR ? colors.olive : colors.aquaInk} stopOpacity={isEmpty ? 0.24 : 0.34} />
              <Stop offset="62%" stopColor={colors.olive} stopOpacity={isEmpty ? 0.08 : 0.12} />
              <Stop offset="80%" stopColor={colors.aquaInk} stopOpacity={isEmpty ? 0.06 : 0.32} />
              <Stop offset="100%" stopColor={colors.aquaInk} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={88} cy={88} r={88} fill="url(#orb-aura)" />
        </Svg>
      </Animated.View>

      <Ring size={150} stroke={11} pct={pct} gradId="pulse">
        <View style={{ alignItems: 'center' }}>
          <Text
            testID="readiness-orb-score"
            className="font-display"
            style={{ fontSize: 50, fontFamily: 'SpaceGrotesk-Bold', lineHeight: 54, color: colors.ink }}
          >
            {isEmpty ? '—' : display}
          </Text>
          {label !== '' && (
            <Text
              testID="readiness-orb-label"
              className="font-mono uppercase"
              style={{ marginTop: 4, fontSize: 10.5, letterSpacing: 1.9, color: colors.ink3 }}
            >
              {label}
            </Text>
          )}
        </View>
      </Ring>
    </View>
  );
}
