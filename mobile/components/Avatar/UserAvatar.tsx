// ══ USER AVATAR (RN port) — illustrated presets + gradient initials fallback ═
import { View, Text, Image, type ImageSourcePropType } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../lib/theme';

export const AVATAR_IMAGE_MAP: Record<string, ImageSourcePropType> = {
  'ai-01': require('../../assets/avatars/ai-01.webp'),
  'ai-02': require('../../assets/avatars/ai-02.webp'),
  'ai-03': require('../../assets/avatars/ai-03.webp'),
  'ai-04': require('../../assets/avatars/ai-04.webp'),
  'ai-05': require('../../assets/avatars/ai-05.webp'),
  'ai-06': require('../../assets/avatars/ai-06.webp'),
  'ai-07': require('../../assets/avatars/ai-07.webp'),
  'ai-08': require('../../assets/avatars/ai-08.webp'),
  'ai-09': require('../../assets/avatars/ai-09.webp'),
  'ai-10': require('../../assets/avatars/ai-10.webp'),
  'ai-11': require('../../assets/avatars/ai-11.webp'),
  'ai-12': require('../../assets/avatars/ai-12.webp'),
  'ai-13': require('../../assets/avatars/ai-13.webp'),
  'ai-14': require('../../assets/avatars/ai-14.webp'),
  'ai-15': require('../../assets/avatars/ai-15.webp'),
  'ai-16': require('../../assets/avatars/ai-16.webp'),
};

export const AVATAR_IDS = Object.keys(AVATAR_IMAGE_MAP);

interface UserAvatarProps {
  avatarId?: string | null;
  initial?: string;
  size?: number;
  halo?: boolean;
  testID?: string;
}

export function UserAvatar({
  avatarId,
  initial = 'A',
  size = 44,
  halo = false,
  testID,
}: UserAvatarProps) {
  const { colors } = useTheme();
  const imgSrc = avatarId ? AVATAR_IMAGE_MAP[avatarId] : undefined;

  return (
    <View
      testID={testID}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          overflow: 'hidden',
          borderWidth: 1.5,
          borderColor: halo ? colors.accent.aqua : colors.line,
          backgroundColor: colors.paper2,
        },
        halo && {
          shadowColor: colors.accent.aqua,
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 0.55,
          shadowRadius: 12,
          elevation: 6,
        },
      ]}
    >
      {imgSrc ? (
        <Image
          source={imgSrc}
          style={{ width: '100%', height: '100%' }}
          resizeMode="cover"
        />
      ) : (
        <LinearGradient
          colors={[colors.brick, colors.accent.aqua]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text
            className="font-display font-bold"
            style={{ fontSize: Math.round(size * 0.44), color: colors.onAccent }}
          >
            {initial.slice(0, 1).toUpperCase()}
          </Text>
        </LinearGradient>
      )}
    </View>
  );
}
