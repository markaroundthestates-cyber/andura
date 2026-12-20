// ══ PULSE · READINESS ORB (RN port) — hero readiness indicator ════════════
// RN twin of src/react/components/pulse/ReadinessOrb.tsx. A living hero gauge:
// the volt→aqua `Ring` wraps two counter-rotating blurred conic auras + a
// breathing core, with an animated count-up score + centered label. Same props
// (score / label / canPR) + testIDs (readiness-orb / -score / -label). Honest
// empty state preserved: null/undefined score → em-dash, ring 0, dimmed.
//
// The web conic gradients are drawn as thin SVG pie sectors whose alpha follows
// the same stops, softened with FeGaussianBlur. Each aura layer is rasterized
// once (hardware texture) and only its rotation animates on the UI thread.

import { useEffect, useMemo } from 'react';
import { View, Text } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Circle, Path, Filter, FeGaussianBlur, G } from 'react-native-svg';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
  cancelAnimation,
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

const STEP_DEG = 4;

/** Conic stops as (deg, alpha); alpha is linearly interpolated, 0 outside. */
type ConicStop = readonly [number, number];

function sectorPath(c: number, r: number, a0: number, a1: number): string {
  const rad = (d: number): number => (d * Math.PI) / 180;
  const x0 = c + r * Math.sin(rad(a0));
  const y0 = c - r * Math.cos(rad(a0));
  const x1 = c + r * Math.sin(rad(a1));
  const y1 = c - r * Math.cos(rad(a1));
  return `M${c} ${c} L${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

function alphaAt(stops: ReadonlyArray<ConicStop>, deg: number): number {
  for (let i = 0; i < stops.length - 1; i++) {
    const [d0, a0] = stops[i]!;
    const [d1, a1] = stops[i + 1]!;
    if (deg >= d0 && deg <= d1) return a0 + ((a1 - a0) * (deg - d0)) / (d1 - d0);
  }
  return 0;
}

/** One blurred conic aura (web `.orb-aura` / `.orb-aura2`) as a static SVG. */
function ConicAura({ size, blur, color, stops, id }: {
  size: number;
  blur: number;
  color: string;
  stops: ReadonlyArray<ConicStop>;
  id: string;
}) {
  const pad = blur * 3;
  const box = size + pad * 2;
  const c = box / 2;
  const r = size / 2;
  const sectors = useMemo(() => {
    const out: { d: string; a: number }[] = [];
    const from = stops[0]![0];
    const to = stops[stops.length - 1]![0];
    for (let a = from; a < to; a += STEP_DEG) {
      const alpha = alphaAt(stops, a + STEP_DEG / 2);
      // +0.6deg overlap hides hairline seams between adjacent sectors.
      if (alpha > 0.004) out.push({ d: sectorPath(c, r, a, Math.min(a + STEP_DEG + 0.6, to)), a: alpha });
    }
    return out;
  }, [c, r, stops]);
  return (
    <Svg width={box} height={box} viewBox={`0 0 ${box} ${box}`}>
      <Defs>
        <Filter id={id} x="0" y="0" width={box} height={box} filterUnits="userSpaceOnUse">
          <FeGaussianBlur stdDeviation={blur} />
        </Filter>
      </Defs>
      <G filter={`url(#${id})`}>
        {sectors.map((s, i) => (
          <Path key={i} d={s.d} fill={color} fillOpacity={s.a} />
        ))}
      </G>
    </Svg>
  );
}

// conic-gradient(from 0deg, transparent 0, aqua 45% 90deg, transparent 200deg)
const AURA1_STOPS: ReadonlyArray<ConicStop> = [[0, 0], [90, 0.45], [200, 0]];
// conic-gradient(from 180deg, transparent 0, volt 40% 70deg, transparent 160deg)
const AURA2_STOPS: ReadonlyArray<ConicStop> = [[180, 0], [250, 0.4], [340, 0]];

export function ReadinessOrb({ score = 80, label = '' }: ReadinessOrbProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const isEmpty = score === null || score === undefined;
  const display = useCountUp(isEmpty ? 0 : score);
  const pct = isEmpty ? 0 : Math.min(100, Math.max(0, score));

  const spin = useSharedValue(0);
  const spinRev = useSharedValue(0);
  const breath = useSharedValue(0.45);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(spin);
      cancelAnimation(spinRev);
      cancelAnimation(breath);
      breath.value = 0.8;
      return;
    }
    // One turn that settles, and three breaths: endless loops kept Coach redrawing at
    // 60 fps at idle on a Galaxy A13 (2026-12-21).
    spin.value = withTiming(360, { duration: 8000, easing: Easing.out(Easing.cubic) });
    spinRev.value = withTiming(-360, { duration: 11000, easing: Easing.out(Easing.cubic) });
    breath.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.ease) }), 3, true);
  }, [reduced, spin, spinRev, breath]);

  const aura1Style = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  const aura2Style = useAnimatedStyle(() => ({ transform: [{ rotate: `${spinRev.value}deg` }] }));
  const coreStyle = useAnimatedStyle(() => ({ opacity: breath.value }));

  // Aura boxes include the blur padding (blur*3 each side) so the glow is not clipped.
  const a1Box = 182 + 7 * 6;
  const a2Box = 160 + 6 * 6;

  return (
    <View
      testID="readiness-orb"
      style={{
        position: 'relative',
        width: 168,
        height: 168,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: isEmpty ? 0.7 : 1,
      }}
    >
      <Animated.View
        pointerEvents="none"
        renderToHardwareTextureAndroid
        shouldRasterizeIOS
        style={[{ position: 'absolute', width: a1Box, height: a1Box, opacity: 0.55 }, aura1Style]}
      >
        <ConicAura size={182} blur={7} color={colors.aquaInk} stops={AURA1_STOPS} id="orb-aura1-blur" />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        renderToHardwareTextureAndroid
        shouldRasterizeIOS
        style={[{ position: 'absolute', width: a2Box, height: a2Box, opacity: 0.4 }, aura2Style]}
      >
        <ConicAura size={160} blur={6} color={colors.olive} stops={AURA2_STOPS} id="orb-aura2-blur" />
      </Animated.View>
      {/* Breathing core: radial-gradient(circle, aqua 24%, transparent 70%), opacity .45↔1. */}
      <Animated.View
        pointerEvents="none"
        renderToHardwareTextureAndroid
        style={[{ position: 'absolute', width: 118, height: 118 }, coreStyle]}
      >
        <Svg width={118} height={118} viewBox="0 0 118 118">
          <Defs>
            <RadialGradient id="orb-core" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={colors.accent.aqua} stopOpacity={0.24} />
              <Stop offset="70%" stopColor={colors.accent.aqua} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={59} cy={59} r={59} fill="url(#orb-core)" />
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
