// ══ PULSE · AURORA BACKGROUND (RN port) — living ambient backdrop ══════════
// Signature Andura Pulse ambient layer mounted behind authenticated routes.
// Uses smooth SVG RadialGradient orbs (true 0-alpha feathered falloff — no
// hard circle edges) animated on the native UI thread via Reanimated 3, plus a
// readability scrim and subtle vignette. Respects reduced motion.
import { useEffect } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Circle, Pattern, Path, Rect } from 'react-native-svg';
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
  { id: 'volt', color: accent.volt, opacity: 0.56, size: 0.94, top: -0.20, left: -0.20, dx: 64, dy: 52, scaleTo: 1.08, durationMs: 9500 },
  { id: 'aqua', color: accent.aqua, opacity: 0.48, size: 0.98, bottom: -0.22, right: -0.22, dx: -70, dy: -48, scaleTo: 1.06, durationMs: 11500 },
  { id: 'ember', color: accent.ember, opacity: 0.30, size: 0.72, top: 0.24, left: 0.24, dx: 52, dy: -60, scaleTo: 1.05, durationMs: 8500 },
  { id: 'violet', color: accent.violet, opacity: 0.32, size: 0.70, top: -0.08, right: -0.14, dx: -56, dy: 62, scaleTo: 1.07, durationMs: 10800 },
  { id: 'aqua-mid', color: accent.aqua, opacity: 0.34, size: 0.66, top: 0.14, left: -0.18, dx: 48, dy: 40, scaleTo: 1.05, durationMs: 12200 },
];

function Blob({ spec, reduced, isDark }: { spec: BlobSpec; reduced: boolean; isDark: boolean }) {
  const { width, height } = useWindowDimensions();
  const base = Math.max(width, height);
  const targetDim = Math.round(base * spec.size);
  // Rasterize SVG at <=360px and GPU-scale to targetDim (4x less GPU texture
  // memory & instant startup on mid-range Android devices like Galaxy A13).
  const svgDim = Math.min(360, targetDim);
  const baseScale = targetDim / svgDim;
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
      { scale: baseScale * (1 + t.value * (spec.scaleTo - 1)) },
    ],
  }));

  const pos: Record<string, number> = {};
  if (spec.top !== undefined) pos.top = spec.top * height + (targetDim - svgDim) / 2;
  if (spec.bottom !== undefined) pos.bottom = spec.bottom * height + (targetDim - svgDim) / 2;
  if (spec.left !== undefined) pos.left = spec.left * width + (targetDim - svgDim) / 2;
  if (spec.right !== undefined) pos.right = spec.right * width + (targetDim - svgDim) / 2;

  const peakOpacity = isDark ? spec.opacity : spec.opacity * 0.65;
  const gradId = `aurora-${spec.id}`;

  return (
    <Animated.View
      pointerEvents="none"
      renderToHardwareTextureAndroid
      shouldRasterizeIOS
      style={[{ position: 'absolute', width: svgDim, height: svgDim, ...pos }, style]}
    >
      <Svg width={svgDim} height={svgDim} viewBox="0 0 200 200">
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
  const { width, height } = useWindowDimensions();

  return (
    <View
      testID="pulse-aurora"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper, overflow: 'hidden' }]}
    >
      {/* Signature 48x48px aqua grid texture (PWA .t-grid twin), GPU-cached once. */}
      <View
        pointerEvents="none"
        renderToHardwareTextureAndroid
        shouldRasterizeIOS
        style={StyleSheet.absoluteFill}
      >
        <Svg
          pointerEvents="none"
          width={width}
          height={height}
          style={StyleSheet.absoluteFill}
        >
          <Defs>
            <Pattern id="pulse-grid" width={48} height={48} patternUnits="userSpaceOnUse">
              <Path
                d="M 48 0 L 0 0 0 48"
                fill="none"
                stroke={accent.aqua}
                strokeWidth={1}
                strokeOpacity={isDark ? 0.14 : 0.08}
              />
            </Pattern>
          </Defs>
          <Rect x={0} y={0} width={width} height={height} fill="url(#pulse-grid)" />
        </Svg>
      </View>

      {BLOBS.map((spec) => (
        <Blob key={spec.id} spec={spec} reduced={reduced} isDark={isDark} />
      ))}

      {/* Corona diagonal accent wash (volt top-left -> aqua bottom-right). */}
      <LinearGradient
        pointerEvents="none"
        colors={[
          withAlpha(colors.brick, isDark ? 0.16 : 0.08),
          'transparent',
          withAlpha(accent.aqua, isDark ? 0.14 : 0.07),
        ]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Light readability scrim — preserves aurora vibrancy behind translucent glass cards. */}
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', withAlpha(colors.paper, isDark ? 0.22 : 0.15)]}
        style={StyleSheet.absoluteFill}
      />
      {/* Subtle bottom vignette — frames the aurora near the bottom nav. */}
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', isDark ? 'rgba(5,7,14,0.38)' : 'rgba(238,240,246,0.28)']}
        start={{ x: 0.5, y: 0.55 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
