// ══ PULSE · GRADIENT SHIMMER CTA BUTTON (RN port of .btn-grad + .pulse-shine) ═
// Signature Andura Pulse primary CTA: volt → aqua gradient fill, periodic
// diagonal white shine sweep on the UI thread (Reanimated 3), subtle colored
// elevation glow, spring press scale, and optional light haptic feedback.
import { useEffect } from 'react';
import { Text, View, StyleSheet, type ViewStyle, type StyleProp } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { useReducedMotion } from '../../lib/useReducedMotion';

interface PulseButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  shine?: boolean;
}

export function PulseButton({
  label,
  onPress,
  disabled = false,
  icon,
  trailingIcon,
  testID,
  accessibilityLabel,
  style,
  shine = true,
}: PulseButtonProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const sweep = useSharedValue(-160);

  useEffect(() => {
    if (!shine || reduced || disabled) {
      sweep.value = -160;
      return;
    }
    sweep.value = withRepeat(
      withSequence(
        withDelay(2400, withTiming(380, { duration: 760, easing: Easing.inOut(Easing.ease) })),
        withTiming(-160, { duration: 0 }),
      ),
      -1,
      false,
    );
  }, [shine, reduced, disabled, sweep]);

  const shineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sweep.value }, { skewX: '-20deg' }],
  }));

  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={() => {
        if (disabled) return;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={[
        {
          borderRadius: 16,
          overflow: 'hidden',
          opacity: disabled ? 0.5 : 1,
          shadowColor: colors.brick,
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.32,
          shadowRadius: 14,
          elevation: 6,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={[colors.brick, colors.accent.aqua]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          minHeight: 52,
          paddingHorizontal: 20,
          paddingVertical: 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
        }}
      >
        {shine && !reduced && !disabled && (
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: -10,
                bottom: -10,
                width: 72,
              },
              shineStyle,
            ]}
          >
            <LinearGradient
              colors={['transparent', 'rgba(255,255,255,0.34)', 'transparent']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}
        {icon}
        <Text
          className="font-display font-bold"
          style={{ fontSize: 16, color: colors.onAccent, letterSpacing: 0.2 }}
        >
          {label}
        </Text>
        {trailingIcon}
      </LinearGradient>
    </PressScale>
  );
}
