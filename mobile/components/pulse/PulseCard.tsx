// ══ PULSE · CARD (RN port) — glass surface chrome + top sheen + glow ═══════
// Mirrors `.pulse-card` + `.pulse-card-glow` from src/styles/global.css:
// translucent glass fill over AuroraBackground, crisp hairline border, subtle
// top-edge glass sheen, and optional volt/aqua corner ambient glow.
import type { ReactNode } from 'react';
import { View, StyleSheet, type ViewStyle, type StyleProp } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { accent, radius, withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';

interface PulseCardProps {
  children: ReactNode;
  /** Nested/stat tiles use the smaller 14px radius (`.pulse-card-tight`). */
  tight?: boolean;
  /** Optional Pulse corner accent wash (`.pulse-card-glow`). */
  glow?: boolean;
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
  const cardBg = isDark ? 'rgba(18, 22, 36, 0.80)' : 'rgba(255, 255, 255, 0.86)';
  const topSheen = isDark
    ? ['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.0)']
    : ['rgba(255,255,255,0.6)', 'rgba(255,255,255,0.0)'];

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
      {/* Optional Pulse corner wash (web .pulse-card-glow ::after twin). */}
      {glow && (
        <LinearGradient
          pointerEvents="none"
          colors={[withAlpha(accent.volt, isDark ? 0.14 : 0.1), withAlpha(accent.aqua, isDark ? 0.06 : 0.04), 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.9, y: 0.85 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {children}
    </View>
  );
}
