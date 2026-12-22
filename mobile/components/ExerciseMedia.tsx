// ══ EXERCISE MEDIA (RN port) — visual guidance tile (offline bundled + dual-frame) ══
// RN twin of src/react/components/ExerciseMedia.tsx. Resolves movement photos
// directly from bundled public-domain WebP assets (zero network lag, works 100%
// offline in the gym), supports dual-frame start+end side-by-side in `card`
// variant (1:1 with PWA), and degrades cleanly to the themed muscle-group
// placeholder when absent or on load error.

import { useEffect, useState } from 'react';
import { View, Text, Image, type ImageSourcePropType } from 'react-native';
import { Dumbbell } from 'lucide-react-native';
import { getExerciseMedia, getExerciseMediaAlt } from '../../src/react/lib/exerciseMedia';
import { EXERCISE_MEDIA_ASSETS } from '../lib/exerciseMediaAssets';
import { withAlpha } from '../lib/tokens';
import { useTheme } from '../lib/theme';
import { t } from '../../src/i18n/index.js';

export type ExerciseMediaVariant = 'thumbnail' | 'compact' | 'card';

interface ExerciseMediaProps {
  engineName: string;
  variant?: ExerciseMediaVariant;
  className?: string;
  testId?: string;
}

const VARIANT_STYLE: Readonly<Record<ExerciseMediaVariant, object>> = {
  thumbnail: { width: 48, height: 48, borderRadius: 999 },
  compact: { width: 64, height: 64, borderRadius: 12 },
  card: { width: '100%', aspectRatio: 16 / 9, borderRadius: 16 },
};

// The flat backdrop of the exercise pictures (#11141c): a single-picture card letterboxes
// on it so the edges vanish.
const EXERCISE_IMAGE_BACKDROP = '#11141c';

const ICON_SIZE: Readonly<Record<ExerciseMediaVariant, number>> = {
  thumbnail: 20,
  compact: 24,
  card: 48,
};

function resolveMediaSource(url: string | undefined): ImageSourcePropType | null {
  if (!url) return null;
  const bundled = EXERCISE_MEDIA_ASSETS[url];
  if (bundled !== undefined) return bundled;
  if (/^https?:\/\//i.test(url)) return { uri: url };
  return null;
}

export function ExerciseMedia({
  engineName,
  variant = 'thumbnail',
  testId = 'exercise-media',
}: ExerciseMediaProps) {
  const { colors } = useTheme();
  const media = getExerciseMedia(engineName);
  const alt = getExerciseMediaAlt(engineName);
  const sizeStyle = VARIANT_STYLE[variant];
  const isCard = variant === 'card';
  const [hadError, setHadError] = useState(false);

  useEffect(() => {
    setHadError(false);
  }, [engineName]);

  const src1 = media ? resolveMediaSource(media.url) : null;
  const src2 = media && isCard ? resolveMediaSource(media.url2) : null;

  if (!media || !src1 || hadError) {
    return (
      <View
        testID={`${testId}-placeholder`}
        accessibilityRole="image"
        accessibilityLabel={alt}
        style={[
          {
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.paper2,
            borderWidth: 1,
            borderColor: colors.line,
          },
          sizeStyle,
        ]}
      >
        <Dumbbell size={ICON_SIZE[variant]} color={colors.ink3} />
        {isCard && (
          <Text
            className="font-mono uppercase"
            style={{
              marginTop: 10,
              fontSize: 9,
              letterSpacing: 0.9,
              fontWeight: '500',
              color: colors.brick,
              backgroundColor: withAlpha(colors.brick, 0.12),
              borderWidth: 1,
              borderColor: withAlpha(colors.brick, 0.32),
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 999,
              overflow: 'hidden',
            }}
          >
            {t('common.imageSoon')}
          </Text>
        )}
      </View>
    );
  }

  if (isCard && src2) {
    return (
      <View
        testID={testId}
        accessibilityRole="image"
        accessibilityLabel={alt}
        style={[
          {
            flexDirection: 'row',
            gap: 4,
            overflow: 'hidden',
            backgroundColor: colors.paper2,
          },
          sizeStyle,
        ]}
      >
        <Image
          testID={`${testId}-img`}
          source={src1}
          resizeMode="cover"
          onError={() => setHadError(true)}
          style={{ flex: 1, height: '100%', borderRadius: 12 }}
        />
        <Image
          testID={`${testId}-img-2`}
          source={src2}
          resizeMode="cover"
          onError={() => setHadError(true)}
          style={{ flex: 1, height: '100%', borderRadius: 12 }}
        />
      </View>
    );
  }

  if (isCard) {
    // A single-picture card (static hold) shows the whole square on the pictures' own
    // backdrop instead of cropping it to 16:9. The frame carries the card size: a bundled
    // picture's own height (512) would otherwise win over the aspect ratio.
    return (
      <View
        testID={testId}
        accessibilityRole="image"
        accessibilityLabel={alt}
        style={[{ overflow: 'hidden', backgroundColor: EXERCISE_IMAGE_BACKDROP }, sizeStyle]}
      >
        <Image
          testID={`${testId}-img`}
          source={src1}
          resizeMode="contain"
          onError={() => setHadError(true)}
          style={{ width: '100%', height: '100%' }}
        />
      </View>
    );
  }

  return (
    <Image
      testID={testId}
      accessibilityLabel={alt}
      source={src1}
      resizeMode="cover"
      onError={() => setHadError(true)}
      style={[{ overflow: 'hidden', backgroundColor: colors.paper2 }, sizeStyle]}
    />
  );
}
