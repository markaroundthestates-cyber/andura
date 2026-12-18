// ══ PULSE · PULSE MARK (RN port) — animated brand logo ════════════════════
// RN twin of src/react/components/pulse/PulseMark.tsx via react-native-svg. A
// faint outer ring + a volt→aqua ECG-style waveform stroke. Same props (size /
// animated) + testIDs (pulse-mark / -wave). `animated={false}` renders the
// static mark (header logo). Decorative (no a11y).
//
// A soft radial glow follows the draw entrance on the native UI thread.

import { useEffect } from 'react';
import { View } from 'react-native';
import Svg, {
  Path,
  Circle,
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
} from 'react-native-svg';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  withDelay,
  withRepeat,
  useSharedValue,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useTheme } from '../../lib/theme';
import { useReducedMotion } from '../../lib/useReducedMotion';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const MARK_GRAD_ID = 'pulse-mark-grad';
const WAVE_D = 'M8 32 H20 L25 18 L33 46 L39 26 L43 36 H56';

interface PulseMarkProps {
  size?: number;
  /** Run the waveform draw entrance (default true). */
  animated?: boolean;
}

export function PulseMark({ size = 64, animated = true }: PulseMarkProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const shouldAnimate = animated && !reduced;
  const glow = useSharedValue(0);
  const offset = useSharedValue(shouldAnimate ? 120 : 0);

  useEffect(() => {
    glow.value = shouldAnimate
      ? withDelay(2200, withRepeat(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.ease) }), -1, true))
      : 0;
    offset.value = shouldAnimate
      ? withTiming(0, { duration: 2200, easing: Easing.bezier(0.2, 0.8, 0.2, 1) })
      : 0;
  }, [shouldAnimate, offset, glow]);

  const glowStyle = useAnimatedStyle(() => ({
    opacity: 0.45 + glow.value * 0.2,
    transform: [{ scale: 0.9 + glow.value * 0.35 }],
  }));

  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: offset.value }));

  return (
    <View
      testID="pulse-mark"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      {shouldAnimate && (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute' }, glowStyle]}>
          <Svg width={size} height={size} viewBox="0 0 64 64">
            <Defs>
              <RadialGradient id="pulse-mark-glow" cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor={colors.aquaInk} stopOpacity={0.65} />
                <Stop offset="100%" stopColor={colors.olive} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={32} cy={32} r={32} fill="url(#pulse-mark-glow)" />
          </Svg>
        </Animated.View>
      )}
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Defs>
          <LinearGradient id={MARK_GRAD_ID} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={colors.olive} />
            <Stop offset="100%" stopColor={colors.aquaInk} />
          </LinearGradient>
        </Defs>
        <Circle
          cx={32}
          cy={32}
          r={29}
          fill="none"
          stroke={`url(#${MARK_GRAD_ID})`}
          strokeWidth={2.5}
          opacity={0.5}
        />
        <AnimatedPath
          d={WAVE_D}
          fill="none"
          stroke={`url(#${MARK_GRAD_ID})`}
          strokeWidth={3.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={[120, 120]}
          animatedProps={animatedProps}
          testID="pulse-mark-wave"
        />
      </Svg>
    </View>
  );
}
