// ══ PULSE · CARD (RN port) — glass surface chrome + top sheen + glow ═══════
// Mirrors `.pulse-card` + `.pulse-card-glow` from src/styles/global.css:
// translucent glass fill over AuroraBackground, crisp hairline border, subtle
// top-edge glass sheen, and optional volt/aqua corner ambient glow.
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { View, StyleSheet, type ViewStyle, type StyleProp, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Rect } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { radius } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';

export type PulseGlowVariant = boolean | 'volt' | 'aqua' | 'ember';

interface PulseCardProps {
  children: ReactNode;
  /** Nested/stat tiles use the smaller 14px radius (`.pulse-card-tight`). */
  tight?: boolean;
  /** Optional Pulse corner accent wash (`.pulse-card-glow` / colored stat wash). */
  glow?: PulseGlowVariant;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityRole?: 'none' | 'button' | 'summary' | 'header' | 'image' | 'text';
}

export function PulseCard({
  children,
  tight = false,
  glow = false,
  style,
  testID,
  accessibilityLabel,
  accessibilityRole,
}: PulseCardProps) {
  const { colors, isDark } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const cardBg = isDark ? 'rgba(24, 29, 46, 0.74)' : 'rgba(255, 255, 255, 0.88)';
  const topSheen = isDark
    ? ['rgba(255,255,255,0.055)', 'rgba(255,255,255,0.0)']
    : ['rgba(255,255,255,0.65)', 'rgba(255,255,255,0.0)'];

  const washColor: string | null = !glow
    ? null
    : glow === 'volt'
      ? colors.accent.volt
      : glow === 'ember'
        ? colors.accent.ember
        : glow === 'aqua'
          ? colors.accent.aqua
          : colors.accent.aqua;
  const washPeak = isDark ? (glow === 'volt' ? 0.24 : 0.22) : 0.14;
  const gradId = `pulse-card-wash-${uid}`;
  // Measured card size for the wash: Svg width/height '100%' did not track the card on
  // Android (it stopped short as a hard-edged strip on the right, A13 2026-12-18).
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent): void => {
    const { width, height } = e.nativeEvent.layout;
    if (!box || box.w !== width || box.h !== height) setBox({ w: width, h: height });
  };

  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      onLayout={washColor ? onLayout : undefined}
      style={[
        {
          position: 'relative',
          overflow: 'hidden',
          backgroundColor: cardBg,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: tight ? radius.sm : radius.DEFAULT,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 10 },
          shadowOpacity: isDark ? 0.42 : 0.14,
          shadowRadius: 18,
          // No Android elevation: its native shadow is drawn UNDER the translucent glass
          // fill and showed through as a hard dark frame inside every card (A13 2026-12-19).
          // The iOS shadow props above keep the web depth there.
        },
        style,
      ]}
    >
      {/* Top glass sheen highlight (web .pulse-card::before twin: 180deg rgba(255,255,255,0.05) -> transparent 30%). */}
      <LinearGradient
        pointerEvents="none"
        colors={topSheen as [string, string]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.30 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Inset top 1px specular rim (--shadow-card: 0 1px 0 rgba(255,255,255,0.04) inset). */}
      {isDark && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 1,
            right: 1,
            height: 1,
            backgroundColor: 'rgba(255,255,255,0.045)',
          }}
        />
      )}
      {/* Optional Pulse radial corner wash (web .pulse-card-glow::after: circle at 82% 6%, 22% -> transparent 64%). */}
      {washColor && box && (
        <Svg
          pointerEvents="none"
          width={box.w}
          height={box.h}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{ position: 'absolute', top: 0, left: 0 }}
        >
          <Defs>
            <RadialGradient id={gradId} cx="82%" cy="6%" rx="64%" ry="64%">
              <Stop offset="0%" stopColor={washColor} stopOpacity={washPeak} />
              <Stop offset="52%" stopColor={washColor} stopOpacity={washPeak * 0.36} />
              <Stop offset="100%" stopColor={washColor} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradId})`} />
        </Svg>
      )}
      {children}
    </View>
  );
}
