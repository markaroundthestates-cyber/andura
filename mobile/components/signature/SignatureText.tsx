// Signature type: the small spaced section label and the heavy display title (day name,
// exercise name, big numbers). Text scales with the system font size; long titles wrap.
import type { ReactNode } from 'react';
import { Text, View, type StyleProp, type TextStyle } from 'react-native';
import { SIGNATURE_FONTS, SIGNATURE_METRICS, useSignature } from '../../lib/skins/signature';

export interface SectionLabelProps {
  children: ReactNode;
  /** 'accent' (default) or 'muted'. */
  tone?: 'accent' | 'muted';
  style?: StyleProp<TextStyle>;
  testID?: string;
  /** Read as a heading by screen readers (default true). */
  header?: boolean;
}

export function SectionLabel({ children, tone = 'accent', style, testID, header = true }: SectionLabelProps) {
  const s = useSignature();
  return (
    <Text
      testID={testID}
      accessibilityRole={header ? 'header' : undefined}
      style={[
        {
          fontFamily: SIGNATURE_FONTS.label,
          fontSize: SIGNATURE_METRICS.label,
          letterSpacing: 1.4,
          textTransform: 'uppercase',
          color: tone === 'accent' ? s.accent : s.textMuted,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** hero = day title (63), name = exercise / record name (34), value = stepper number (43). */
export type DisplaySize = 'hero' | 'name' | 'value';

const SIZE: Record<DisplaySize, number> = {
  hero: SIGNATURE_METRICS.displayTitle,
  name: SIGNATURE_METRICS.exerciseName,
  value: SIGNATURE_METRICS.stepperValue,
};
/** The system serif is wider than the display face: smaller to keep the same width. */
const SERIF_SCALE = 0.75;

export function displayTitleStyle(size: DisplaySize, title: 'condensed' | 'serif', color: string): TextStyle {
  const serif = title === 'serif' && size !== 'value';
  const fontSize = Math.round(SIZE[size] * (serif ? SERIF_SCALE : 1));
  return {
    fontFamily: serif ? SIGNATURE_FONTS.serif : SIGNATURE_FONTS.condensed,
    fontWeight: serif ? '700' : undefined,
    fontSize,
    // Room above capitals for Ș Ț Ă Â Î.
    lineHeight: Math.round(fontSize * 1.12),
    letterSpacing: 0,
    textTransform: size === 'value' ? 'none' : 'uppercase',
    fontVariant: ['tabular-nums'],
    color,
  };
}

/** The design's day title leans forward. Anton has no italic and Android ignores skew on
 *  Text, so the slant sits on a wrapping View; names and numbers stand upright. */
export const HERO_SLANT = '-10deg';

export interface DisplayTitleProps {
  children: ReactNode;
  size?: DisplaySize;
  style?: StyleProp<TextStyle>;
  testID?: string;
  /** Default: wraps to as many lines as it needs. */
  numberOfLines?: number;
  accessibilityRole?: 'header' | 'text';
}

export function DisplayTitle({ children, size = 'hero', style, testID, numberOfLines, accessibilityRole = 'header' }: DisplayTitleProps) {
  const s = useSignature();
  const text = (
    <Text
      testID={testID}
      accessibilityRole={accessibilityRole}
      numberOfLines={numberOfLines}
      style={[displayTitleStyle(size, s.title, s.text), style]}
    >
      {children}
    </Text>
  );
  if (size !== 'hero' || s.title === 'serif') return text;
  return <View testID={testID ? `${testID}-slant` : undefined} style={{ transform: [{ skewX: HERO_SLANT }] }}>{text}</View>;
}
