// ══ PULSE · CARD (RN port) — glass surface chrome + top sheen + glow ═══════
// Mirrors `.pulse-card` + `.pulse-card-glow` from src/styles/global.css:
// translucent glass fill over AuroraBackground, crisp hairline border, subtle
// top-edge glass sheen, and optional volt/aqua corner ambient glow.
import type { ReactNode } from 'react';
import { View, StyleSheet, type ViewStyle, type StyleProp } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { accent, radius, withAlpha } from '../../lib/tokens';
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
  const cardBg = isDark ? 'rgba(16, 20, 34, 0.76)' : 'rgba(255, 255, 255, 0.86)';
  const topSheen = isDark
    ? ['rgba(255,255,255,0.08)', 'rgba(255,255,255,0.0)']
    : ['rgba(255,255,255,0.6)', 'rgba(255,255,255,0.0)'];

  const glowColors: [string, string, string] | null = (() => {
    if (!glow) return null;
    if (glow === 'aqua') {
      return [
        withAlpha(accent.aqua, isDark ? 0.22 : 0.14),
        withAlpha(colors.brick, isDark ? 0.05 : 0.03),
        'transparent',
      ];
    }
    if (glow === 'ember') {
      return [
        withAlpha(accent.ember, isDark ? 0.22 : 0.14),
        withAlpha(accent.ember, isDark ? 0.06 : 0.03),
        'transparent',
      ];
    }
    return [
      withAlpha(colors.brick, isDark ? 0.22 : 0.12),
      withAlpha(accent.aqua, isDark ? 0.07 : 0.04),
      'transparent',
    ];
  })();

  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      style={[
        {
          position: 'relative',
          overflow: 'hidden',
          backgroundColor: cardBg,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: tight ? radius.sm : radius.DEFAULT,
        },
        style,
      ]}
    >
      {/* Top glass sheen highlight (web ::before twin). */}
      <LinearGradient
        pointerEvents="none"
        colors={topSheen as [string, string]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.35 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Optional Pulse corner wash (web .pulse-card-glow / .coach-today-gradient twin). */}
      {glowColors && (
        <LinearGradient
          pointerEvents="none"
          colors={glowColors}
          start={{ x: 1, y: 0 }}
          end={{ x: 0.15, y: 0.85 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {children}
    </View>
  );
}
