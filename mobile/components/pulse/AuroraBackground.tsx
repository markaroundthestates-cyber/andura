// ══ PULSE · AURORA BACKGROUND (RN port) — living ambient backdrop ══════════
// Signature Andura Pulse ambient layer mounted behind authenticated routes.
// Uses smooth SVG RadialGradient orbs (true 0-alpha feathered falloff — no
// hard circle edges), plus a readability scrim and subtle vignette. The orbs stand
// still: drifting kept the whole screen redrawing at 60 fps with nothing else moving,
// ~85% of a core on a Galaxy A13 at idle (measured 2026-12-21).
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Circle, Path } from 'react-native-svg';
import { withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';
import { useSignature } from '../../lib/skins/signature';

interface BlobSpec {
  id: string;
  color: 'volt' | 'aqua' | 'ember' | 'violet';
  opacity: number;
  w: number;
  h: number;
  top?: number;
  left?: number;
  bottom?: number;
  right?: number;
}

const BLOBS: readonly BlobSpec[] = [
  { id: 'volt', color: 'volt', opacity: 0.55, w: 0.72, h: 0.56, top: -0.18, left: -0.18 },
  { id: 'aqua', color: 'aqua', opacity: 0.48, w: 0.82, h: 0.62, bottom: -0.22, right: -0.20 },
  { id: 'ember', color: 'ember', opacity: 0.29, w: 0.60, h: 0.55, top: 0.24, left: 0.26 },
  { id: 'violet', color: 'violet', opacity: 0.30, w: 0.55, h: 0.50, top: -0.10, right: -0.10 },
  { id: 'aqua-low', color: 'aqua', opacity: 0.29, w: 0.58, h: 0.52, bottom: -0.12, left: -0.08 },
];

function Blob({ spec, isDark }: { spec: BlobSpec; isDark: boolean }) {
  const { colors } = useTheme();
  const stop = colors.accent[spec.color];
  const { width, height } = useWindowDimensions();
  // Approximate the CSS blur with a feathered gradient around the same centre.
  const w = width * spec.w;
  const h = height * spec.h;
  const svgDim = Math.min(360, Math.round(Math.max(w, h)));
  const style = { transform: [{ scaleX: (w + 104) / svgDim }, { scaleY: (h + 104) / svgDim }] };

  const pos: Record<string, number> = {};
  if (spec.top !== undefined) pos.top = spec.top * height + (h - svgDim) / 2;
  if (spec.bottom !== undefined) pos.bottom = spec.bottom * height + (h - svgDim) / 2;
  if (spec.left !== undefined) pos.left = spec.left * width + (w - svgDim) / 2;
  if (spec.right !== undefined) pos.right = spec.right * width + (w - svgDim) / 2;

  const peakOpacity = isDark ? spec.opacity : spec.opacity * 0.65;
  const gradId = `aurora-${spec.id}`;

  return (
    <View
      pointerEvents="none"
      renderToHardwareTextureAndroid
      shouldRasterizeIOS
      style={[{ position: 'absolute', width: svgDim, height: svgDim, ...pos }, style]}
    >
      <Svg width={svgDim} height={svgDim} viewBox="0 0 200 200">
        <Defs>
          <RadialGradient id={gradId} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={stop} stopOpacity={peakOpacity} />
            <Stop offset="26%" stopColor={stop} stopOpacity={peakOpacity * 0.72} />
            <Stop offset="54%" stopColor={stop} stopOpacity={peakOpacity * 0.34} />
            <Stop offset="78%" stopColor={stop} stopOpacity={peakOpacity * 0.09} />
            <Stop offset="100%" stopColor={stop} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx="100" cy="100" r="100" fill={`url(#${gradId})`} />
      </Svg>
    </View>
  );
}

export function AuroraBackground() {
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const sig = useSignature();

  // Signature: the pack's own near-black page with a faint surface wash on top —
  // no Pulse orbs or grid (they tinted every screen warm brown under a skin).
  if (sig.shape !== 'plain') {
    return (
      <View
        testID="signature-backdrop"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: sig.background }]}
      >
        <LinearGradient
          pointerEvents="none"
          colors={[withAlpha(sig.surface, 0.55), withAlpha(sig.surface, 0)]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 0.6 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
    );
  }

  return (
    <View
      testID="pulse-aurora"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper, overflow: 'hidden' }]}
    >
      {/* Top radial page depth (--bg-grad: radial-gradient(120% 80% at 50% -10%, #131830 0%, #090b13 60%)). */}
      <LinearGradient
        pointerEvents="none"
        colors={isDark ? [colors.surface.glow, colors.paper] : ['#ffffff', colors.paper]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.62 }}
        style={StyleSheet.absoluteFill}
      />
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
          <Path
            d={Array.from({ length: Math.ceil(width / 48) }, (_, i) => 'M' + (i * 48 + 0.5) + ' 0V' + height).join(' ')
              + ' ' + Array.from({ length: Math.ceil(height / 48) }, (_, i) => 'M0 ' + (i * 48 + 0.5) + 'H' + width).join(' ')}
            fill="none" stroke={colors.accent.aqua} strokeWidth={1} strokeOpacity={isDark ? 0.072 : 0.08}
          />
        </Svg>
      </View>

      {BLOBS.map((spec) => (
        <Blob key={spec.id} spec={spec} isDark={isDark} />
      ))}

      {/* Corona diagonal accent wash (volt top-left -> aqua bottom-right). */}
      <LinearGradient
        pointerEvents="none"
        colors={[
          withAlpha(colors.accent.volt, isDark ? 0.08 : 0.08),
          'transparent',
          withAlpha(colors.accent.aqua, isDark ? 0.07 : 0.04),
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
        colors={['transparent', colors.surface.vignette]}
        start={{ x: 0.5, y: 0.55 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
