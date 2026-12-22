// ══ SET RATING BUTTONS (RN port) — "how did it feel?" card ════════════════
// RN twin of src/react/components/Workout/SetRatingButtons.tsx.

import { View, Text } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { WorkoutCard, useSigned } from './SignatureSurface';
import { SIGNATURE_METRICS } from '../signature';
import { Kicker } from '../pulse/Kicker';
import { PressScale } from '../Press';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { withAlpha } from '../../lib/tokens';
import { useTheme, ratingHue } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

type SetRating = 'usor' | 'potrivit' | 'greu';

interface SetRatingButtonsProps {
  onRate: (rating: SetRating) => void;
}

interface RatingMeta {
  rating: SetRating;
  accent: 'volt' | 'aqua' | 'ember';
  labelKey: string;
}

const RATING_META: readonly RatingMeta[] = [
  { rating: 'usor', accent: 'volt', labelKey: 'setRating.options.usor' },
  { rating: 'potrivit', accent: 'aqua', labelKey: 'setRating.options.potrivit' },
  { rating: 'greu', accent: 'ember', labelKey: 'setRating.options.greu' },
];

export function SetRatingButtons({ onRate }: SetRatingButtonsProps): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const signed = useSigned();
  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(220)}>
      <WorkoutCard testID="setrating-feel-card" style={{ padding: 14, marginBottom: 4 }} outerStyle={{ marginBottom: 4 }} padding={14}>
        <View style={{ alignItems: 'center', marginBottom: 10 }}>
          <Kicker>{t('setRating.prompt')}</Kicker>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {RATING_META.map((opt) => (
            <PressScale
              key={opt.rating}
              testID={`setrating-${opt.rating}`}
              hitSlop={{ top: 2, bottom: 2 }}
              accessibilityRole="button"
              accessibilityLabel={t(opt.labelKey)}
              onPress={() => onRate(opt.rating)}
              style={{
                flex: 1,
                alignItems: 'center',
                gap: 5,
                paddingVertical: 13,
                minHeight: signed ? SIGNATURE_METRICS.minTouch : 44,
                borderRadius: 15,
                backgroundColor: isDark ? withAlpha(ratingHue(colors, opt.accent).fill, 0.10) : colors.paper,
                borderWidth: 1,
                borderColor: withAlpha(ratingHue(colors, opt.accent).fill, 0.35),
              }}
            >
              <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: ratingHue(colors, opt.accent).fill }} />
              <Text className="font-display" style={{ fontSize: 15, fontFamily: 'SpaceGrotesk-Bold', color: ratingHue(colors, opt.accent).ink }}>
                {t(opt.labelKey)}
              </Text>
            </PressScale>
          ))}
        </View>
      </WorkoutCard>
    </Animated.View>
  );
}
