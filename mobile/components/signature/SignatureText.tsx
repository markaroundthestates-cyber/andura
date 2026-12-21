// Signature type: the small spaced section label and the heavy display title (day name,
// exercise name, big numbers). Text scales with the system font size; long titles wrap.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Text as SvgText } from 'react-native-svg';
import { Decor } from './Decor';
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
/** Anton's own line height (hhea 2409 + 674 over 2048 units). */
export const CONDENSED_LINE = 1.51;
/** The system serif is wider than the display face: smaller to keep the same width. */
const SERIF_SCALE = 0.75;

export function displayTitleStyle(size: DisplaySize, title: 'condensed' | 'serif', color: string): TextStyle {
  const serif = title === 'serif' && size !== 'value';
  const fontSize = Math.round(SIZE[size] * (serif ? SERIF_SCALE : 1));
  return {
    fontFamily: serif ? SIGNATURE_FONTS.serif : SIGNATURE_FONTS.condensed,
    fontWeight: serif ? '700' : undefined,
    fontSize,
    // Android keeps the whole descent and cuts a short line box from the TOP, so the
    // condensed face (ascent 1.18 + descent 0.33 em) needs its full height or the tops of
    // capitals, digits and Ș Ț Ă Â Î are clipped. The serif fits in 1.12.
    lineHeight: Math.round(fontSize * (serif ? 1.12 : CONDENSED_LINE)),
    letterSpacing: 0,
    textTransform: size === 'value' ? 'none' : 'uppercase',
    fontVariant: ['tabular-nums'],
    color,
  };
}

/** The design's day title leans forward. Anton has no italic and Android can't skew a View,
 *  so a one-line day title is drawn slanted in SVG over the real (invisible, still read)
 *  Text; wrapped titles, tests and anything unmeasured stay upright. Names and numbers
 *  stand upright. */
export const HERO_SLANT_DEG = 10;
const SLANT = Math.tan((HERO_SLANT_DEG * Math.PI) / 180);

interface Line { x: number; y: number; w: number; h: number; asc: number }

function SlantedHero({ label, style, testID, accessibilityRole }: { label: string; style: StyleProp<TextStyle>; testID?: string; accessibilityRole: 'header' | 'text' }) {
  const [line, setLine] = useState<Line | null>(null);
  const [top, setTop] = useState(0);
  const flat = StyleSheet.flatten(style);
  return (
    <View>
      <Text
        testID={testID}
        accessibilityRole={accessibilityRole}
        onLayout={(e) => setTop(e.nativeEvent.layout.y)}
        onTextLayout={(e) => {
          const ls = e.nativeEvent.lines;
          const l = ls.length === 1 ? ls[0] : undefined;
          setLine(l ? { x: l.x, y: l.y, w: l.width, h: l.height, asc: l.ascender } : null);
        }}
        style={[style, line ? { opacity: 0 } : null]}
      >
        {label}
      </Text>
      {line ? (
        <Decor testID={testID ? `${testID}-slant` : undefined} style={{ position: 'absolute', left: line.x, top: top + line.y }}>
          <Svg width={line.w + SLANT * line.h + 4} height={line.h}>
            <SvgText
              x={0}
              y={line.asc}
              fontFamily={flat.fontFamily}
              fontSize={flat.fontSize}
              fill={flat.color as string}
              transform={`translate(${SLANT * line.asc} 0) skewX(-${HERO_SLANT_DEG})`}
            >
              {label.toLocaleUpperCase('ro')}
            </SvgText>
          </Svg>
        </Decor>
      ) : null}
    </View>
  );
}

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
  if (size === 'hero' && s.title !== 'serif' && typeof children === 'string' && numberOfLines === undefined) {
    return <SlantedHero label={children} style={[displayTitleStyle(size, s.title, s.text), style]} testID={testID} accessibilityRole={accessibilityRole} />;
  }
  return (
    <Text
      testID={testID}
      accessibilityRole={accessibilityRole}
      numberOfLines={numberOfLines}
      style={[displayTitleStyle(size, s.title, s.text), style]}
    >
      {children}
    </Text>
  );
}
