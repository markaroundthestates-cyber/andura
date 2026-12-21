// Ornaments of the Signature look: never touched, never read by TalkBack / VoiceOver.
import type { ReactNode } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSignature } from '../../lib/skins/signature';

/** Spread on any decorative view: no touches, hidden with all it holds from screen readers. */
export const decorProps = {
  pointerEvents: 'none',
  importantForAccessibility: 'no-hide-descendants',
  accessibilityElementsHidden: true,
  accessible: false,
} as const;

export function Decor({ children, style, testID }: { children?: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <View {...decorProps} testID={testID} style={style}>
      {children}
    </View>
  );
}

/** The pack's emblem as a faint seal (absolute; place it with `style`). Nothing without a skin. */
export function SignatureSeal({ size = 84, opacity = 0.22, style, testID = 'signature-seal' }: {
  size?: number;
  opacity?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { emblem } = useSignature();
  if (!emblem) return null;
  return (
    <Decor testID={testID} style={[{ position: 'absolute', width: size, height: size, opacity }, style]}>
      <Image source={emblem} style={{ width: size, height: size }} resizeMode="contain" />
    </Decor>
  );
}
