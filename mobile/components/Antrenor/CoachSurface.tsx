// Coach tab surfaces: the standard PulseCard / Kicker exactly as before without a
// Signature, the Signature card / section label with one. `style` = the card's place
// (margins), `inner` = its padding and layout; standard theme merges them as one style.
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { SectionLabel, SignatureCard, useSignature } from '../signature';
import { PulseCard, type PulseGlowVariant } from '../pulse/PulseCard';
import { Kicker } from '../pulse/Kicker';

export function useSignatureOn(): boolean {
  return useSignature().shape !== 'plain';
}

interface CoachSurfaceProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  inner?: StyleProp<ViewStyle>;
  /** Standard theme only (e.g. the resume card's accent border). */
  plainStyle?: StyleProp<ViewStyle>;
  glow?: PulseGlowVariant;
  tight?: boolean;
  /** Signature only: the pack emblem as a faint seal. */
  seal?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}

export function CoachSurface({ children, style, inner, plainStyle, glow, tight, seal, testID, accessibilityLabel }: CoachSurfaceProps) {
  if (!useSignatureOn()) {
    return (
      <PulseCard glow={glow} tight={tight} testID={testID} accessibilityLabel={accessibilityLabel} style={[style, inner, plainStyle]}>
        {children}
      </PulseCard>
    );
  }
  // The label sits on the content view (as on PulseCard), never grouping the buttons inside.
  return (
    <SignatureCard padding={0} seal={seal} testID={testID} style={style}>
      <View accessibilityLabel={accessibilityLabel} style={inner}>
        {children}
      </View>
    </SignatureCard>
  );
}

/** `over`: it stands on the scene, where the gym look needs the full ink. */
export function CoachKicker({ children, color, over = false }: { children: ReactNode; color?: string; over?: boolean }) {
  const s = useSignature();
  if (s.shape === 'plain') return <Kicker color={color}>{children}</Kicker>;
  return (
    <SectionLabel testID="pulse-kicker" header={false} style={over && s.shape === 'gym' ? { color: s.text } : undefined}>
      {children}
    </SectionLabel>
  );
}
