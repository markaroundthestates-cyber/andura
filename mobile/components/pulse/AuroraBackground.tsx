// ══ PULSE · AURORA BACKGROUND (RN port) — living ambient backdrop ══════════
// Signature Andura Pulse ambient layer mounted behind authenticated routes.
// Uses smooth SVG RadialGradient orbs (true 0-alpha feathered falloff — no
// hard circle edges) animated on the native UI thread via Reanimated 3, plus a
// readability scrim and subtle vignette. Respects reduced motion.
import { useEffect } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { accent, withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';
import { useReducedMotion } from '../../lib/useReducedMotion';

interface BlobSpec {
  id: string;
  color: string;
  opacity: number;
  size: number; // fraction of the larger screen dimension
  top?: number;
  left?: number;
  bottom?: number;
  right?: number;
  dx: number;
  dy: number;
  scaleTo: number;
  durationMs: number;
}

const BLOBS: readonly BlobSpec[] = [
  { id: 'volt', color: accent.volt, opacity: 0.34, size: 0.85, top: -0.22, left: -0.22, dx: 64, dy: 52, scaleTo: 1.08, durationMs: 9500 },
  { id: 'aqua', color: accent.aqua, opacity: 0.30, size: 0.92, bottom: -0.26, right: -0.24, dx: -70, dy: -48, scaleTo: 1.06, durationMs: 11500 },
  { id: 'ember', color: accent.ember, opacity: 0.22, size: 0.68, top: 0.22, left: 0.28, dx: 52, dy: -60, scaleTo: 1.05, durationMs: 8500 },
  { id: 'violet', color: accent.violet, opacity: 0.24, size: 0.66, top: -0.10, right: -0.14, dx: -56, dy: 62, scaleTo: 1.07, durationMs: 10800 },
];

function Blob({ spec, reduced, isDark }: { spec: BlobSpec; reduced: boolean; isDark: boolean }) {
  const { width, height } = useWindowDimensions();
  const base = Math.max(width, height);
  const dim = Math.round(base * spec.size);
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      t.value = 0;
      return;
    }
    t.value = withRepeat(
      withTiming(1, { duration: spec.durationMs, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [reduced, spec.durationMs, t]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: t.value * spec.dx },
      { translateY: t.value * spec.dy },
      { scale: 1 + t.value * (spec.scaleTo - 1) },
    ],
  }));

  const pos: Record<string, number> = {};
  if (spec.top !== undefined) pos.top = spec.top * height;
  if (spec.bottom !== undefined) pos.bottom = spec.bottom * height;
  if (spec.left !== undefined) pos.left = spec.left * width;
  if (spec.right !== undefined) pos.right = spec.right * width;

  const peakOpacity = isDark ? spec.opacity : spec.opacity * 0.65;
  const gradId = `aurora-${spec.id}`;

  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', width: dim, height: dim, ...pos }, style]}
    >
      <Svg width={dim} height={dim} viewBox="0 0 200 200">
        <Defs>
          <RadialGradient id={gradId} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={spec.color} stopOpacity={peakOpacity} />
            <Stop offset="45%" stopColor={spec.color} stopOpacity={peakOpacity * 0.45} />
            <Stop offset="78%" stopColor={spec.color} stopOpacity={peakOpacity * 0.1} />
            <Stop offset="100%" stopColor={spec.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx="100" cy="100" r="100" fill={`url(#${gradId})`} />
      </Svg>
    </Animated.View>
  );
}

export function AuroraBackground() {
  const reduced = useReducedMotion();
  const { colors, isDark } = useTheme();

  return (
    <View
      testID="pulse-aurora"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper, overflow: 'hidden' }]}
    >
      {BLOBS.map((spec) => (
        <Blob key={spec.id} spec={spec} reduced={reduced} isDark={isDark} />
      ))}

      {/* Readability scrim — keeps cards and typography crisp over the aurora. */}
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', withAlpha(colors.paper, isDark ? 0.35 : 0.2)]}
        style={StyleSheet.absoluteFill}
      />
      {/* Subtle bottom vignette — frames the aurora without muddying the top. */}
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', isDark ? 'rgba(5,7,14,0.52)' : 'rgba(238,240,246,0.35)']}
        start={{ x: 0.5, y: 0.4 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
