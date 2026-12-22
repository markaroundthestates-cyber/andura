// The card every Progres surface sits on. Standard theme: exactly the PulseCard it always
// was (same props, same style, no extra wrapper). With a Signature skin: a SignatureCard,
// its outer spacing kept on the card and the inner layout (padding, row, gap) moved inside.
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SignatureCard, useSignature } from '../signature';
import { PulseCard, type PulseGlowVariant } from '../pulse/PulseCard';

export interface ProgresCardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  glow?: PulseGlowVariant;
  tight?: boolean;
  /** Signature only: the pack emblem as a faint seal. */
  seal?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityRole?: 'none' | 'button' | 'summary' | 'header' | 'image' | 'text';
}

const OUTER = new Set([
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical',
  'alignSelf', 'flex', 'width', 'position', 'top', 'left', 'right', 'bottom',
]);

export function splitCardStyle(style: StyleProp<ViewStyle>): { outer: ViewStyle; inner: ViewStyle } {
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(StyleSheet.flatten(style) ?? {})) (OUTER.has(k) ? outer : inner)[k] = v;
  return { outer: outer as ViewStyle, inner: inner as ViewStyle };
}

export function ProgresCard({ children, style, glow, tight, seal, testID, accessibilityLabel, accessibilityRole }: ProgresCardProps) {
  const s = useSignature();
  if (s.shape === 'plain') {
    return (
      <PulseCard style={style} glow={glow} tight={tight} testID={testID} accessibilityLabel={accessibilityLabel} accessibilityRole={accessibilityRole}>
        {children}
      </PulseCard>
    );
  }
  const { outer, inner } = splitCardStyle(style);
  // The label stays on a plain View as on PulseCard: SignatureCard would make the card one
  // accessible element and hide the buttons inside it from TalkBack.
  return (
    <SignatureCard padding={0} style={outer} seal={seal} testID={testID}>
      <View style={inner} accessibilityLabel={accessibilityLabel} accessibilityRole={accessibilityRole}>
        {children}
      </View>
    </SignatureCard>
  );
}
