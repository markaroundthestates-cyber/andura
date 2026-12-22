// The record moment of the classic gym look: the light in the hall swells once behind the
// trophy and settles. Lite and reduced motion get the settled frame. Decorative.
import { useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../../lib/theme';
import { decorProps } from '../signature';
import { useStill } from './GymScene';

/** Strength of the light once it has settled. */
const SETTLED = 0.4;

export function GymBurst(): React.JSX.Element {
  const { colors } = useTheme();
  const still = useStill();
  const { width } = useWindowDimensions();
  const size = width * 1.3;
  const light = useSharedValue(still ? SETTLED : 0);
  useEffect(() => {
    if (still) return undefined;
    light.value = withSequence(
      withTiming(1, { duration: 260, easing: Easing.out(Easing.quad) }),
      withTiming(SETTLED, { duration: 640, easing: Easing.inOut(Easing.quad) }),
    );
    return () => cancelAnimation(light);
  }, [still, light]);
  const style = useAnimatedStyle(() => ({ opacity: light.value }));
  return (
    <Animated.View {...decorProps} testID="gym-burst" style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="gym-burst" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={colors.brick} stopOpacity={0.55} />
            <Stop offset="45%" stopColor={colors.brick} stopOpacity={0.2} />
            <Stop offset="100%" stopColor={colors.brick} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={size} height={size} fill="url(#gym-burst)" />
      </Svg>
    </Animated.View>
  );
}
