// Workout surfaces in the Signature look. With no Signature (standard theme or an older
// pack) each one is exactly the Pulse piece the session drew before: same props, same tree.
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { PulseCard } from '../pulse/PulseCard';
import { PulseButton } from '../pulse/PulseButton';
import { SIGNATURE_METRICS, SignatureButton, SignatureCard, buttonRadius, useSignature } from '../signature';

/** True when the active pack draws the Signature look. */
export function useSigned(): boolean {
  return useSignature().shape !== 'plain';
}

interface WorkoutCardProps {
  children: ReactNode;
  testID?: string;
  /** Standard theme: the PulseCard style and variant, unchanged. */
  style?: StyleProp<ViewStyle>;
  tight?: boolean;
  /** Signature: margins of the card, its padding and the layout of what it holds. */
  outerStyle?: StyleProp<ViewStyle>;
  padding?: number;
  innerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function WorkoutCard({ children, testID, style, tight, outerStyle, padding, innerStyle, accessibilityLabel }: WorkoutCardProps) {
  const signed = useSigned();
  if (!signed) {
    return (
      <PulseCard tight={tight} testID={testID} style={style} accessibilityLabel={accessibilityLabel}>
        {children}
      </PulseCard>
    );
  }
  return (
    <SignatureCard testID={testID} style={outerStyle} padding={padding} accessibilityLabel={accessibilityLabel}>
      {innerStyle ? <View style={innerStyle}>{children}</View> : children}
    </SignatureCard>
  );
}

interface WorkoutCtaProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Standard theme only: PulseButton's leading icon (the Signature primary carries an arrow). */
  icon?: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** The one main action of a card ("Complete set", "Save", "Done"). */
export function WorkoutCta({ label, onPress, disabled, icon, testID, accessibilityLabel, style }: WorkoutCtaProps) {
  const signed = useSigned();
  if (!signed) {
    return (
      <PulseButton
        testID={testID}
        label={label}
        disabled={disabled}
        icon={icon}
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
        style={style}
      />
    );
  }
  return (
    <SignatureButton
      testID={testID}
      label={label}
      disabled={disabled}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      style={style}
    />
  );
}

const PLAIN_SHAPES: { sheet: ViewStyle; button: ViewStyle } = { sheet: {}, button: {} };

/** Style overrides that give a sheet and its buttons the pack's corners and a 48 dp target.
 *  Standard theme: empty objects, so the spread changes nothing. */
export function useSignatureShapes(): { sheet: ViewStyle; button: ViewStyle } {
  const s = useSignature();
  if (s.shape === 'plain') return PLAIN_SHAPES;
  const top = Math.max(s.radius, 4);
  return {
    sheet: { borderTopLeftRadius: top, borderTopRightRadius: top, borderColor: s.edge },
    button: { borderRadius: Math.min(buttonRadius(s), 24), minHeight: SIGNATURE_METRICS.minTouch, justifyContent: 'center' },
  };
}
