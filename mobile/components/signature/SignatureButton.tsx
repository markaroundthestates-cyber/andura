// Signature buttons. `primary` = the one main action of a card ("View summary",
// "Complete set"): accent fill shaped by the pack, label left, arrow right. `secondary` =
// outlined in the accent hairline. Without a Signature, primary is the standard PulseButton.
import { useState, type ReactNode } from 'react';
import { Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { contrast, mixHex } from '../../lib/skins/skinColors';
import { SIGNATURE_FONTS, SIGNATURE_METRICS, useSignature, type Signature } from '../../lib/skins/signature';
import { useTheme } from '../../lib/theme';
import { PressScale } from '../Press';
import { PulseButton } from '../pulse/PulseButton';
import { Decor } from './Decor';
import { cutPath } from './SignatureCard';

export interface SignatureButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  /** Right-hand icon; default an arrow on primary, none on secondary. `null` = none. */
  trailingIcon?: ReactNode | null;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

/** Fill of the primary button for a shape (gradient stops, or one colour). */
export function primaryFill(s: Signature): readonly [string, string, ...string[]] {
  if (s.shape === 'steel') return ['#ffffff', s.accent, mixHex(s.accent, s.background, 0.3)];
  if (s.shape === 'offset') return [mixHex(s.accent, '#ffffff', 0.45), s.accent];
  if (s.shape === 'filigree') return [mixHex(s.accent, '#000000', 0.06), mixHex(s.accent, '#ffffff', 0.5), mixHex(s.accent, '#000000', 0.12)];
  // Away from the label's colour, so it reads across the whole button in both modes.
  if (s.shape === 'gym') return [s.accent, mixHex(s.accent, contrast(s.onAccent, '#000000') > 4.5 ? '#000000' : '#ffffff', 0.25)];
  return [s.accent, s.accent];
}

/** Corner radius of a primary button for a shape (the polygon shapes draw their own). */
export function buttonRadius(s: Signature): number {
  if (s.shape === 'arc') return 32;
  if (s.shape === 'cut' || s.shape === 'edge') return 0;
  return Math.round(s.radius * 0.65);
}

function Polygon({ s, w, h }: { s: Signature; w: number; h: number }) {
  const d = s.shape === 'cut' ? cutPath(w, h, 10) : `M${w * 0.04} 0 H${w} L${w * 0.96} ${h} H0 Z`;
  return (
    <Decor style={{ position: 'absolute', left: 0, top: 0 }}>
      <Svg width={w} height={h}>
        <Path d={d} fill={s.accent} />
      </Svg>
    </Decor>
  );
}

export function SignatureButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  trailingIcon,
  testID,
  accessibilityLabel,
  accessibilityHint,
  style,
}: SignatureButtonProps) {
  const s = useSignature();
  const { colors } = useTheme();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const primary = variant === 'primary';
  if (primary && s.shape === 'plain') {
    return (
      <PulseButton
        label={label}
        onPress={onPress}
        disabled={disabled}
        trailingIcon={trailingIcon ?? undefined}
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        style={style}
      />
    );
  }
  // Gym look: an inactive button is a flat, readable one; at half opacity it washed out over the light page.
  const flat = disabled && s.shape === 'gym';
  const ink = flat ? colors.ink2 : primary ? s.onAccent : s.accent;
  const icon = trailingIcon === undefined ? (primary ? <ArrowRight size={20} color={ink} /> : null) : trailingIcon;
  const polygon = primary && (s.shape === 'cut' || s.shape === 'edge');
  const radius = primary ? buttonRadius(s) : s.shape === 'cut' ? 2 : Math.min(buttonRadius(s) || 4, 24);
  const onLayout = (e: LayoutChangeEvent): void => {
    const { width, height } = e.nativeEvent.layout;
    if (!box || box.w !== width || box.h !== height) setBox({ w: width, h: height });
  };
  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        if (disabled) return;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={[{ opacity: disabled && !flat ? 0.5 : 1 }, style]}
    >
      <View
        onLayout={polygon ? onLayout : undefined}
        style={{
          minHeight: SIGNATURE_METRICS.minTouch,
          borderRadius: radius,
          overflow: 'hidden',
          borderWidth: primary && !flat ? (s.shape === 'steel' ? 1 : 0) : 1,
          borderColor: flat ? colors.lineStrong : primary ? '#ffffff' : s.edge,
          // The page scrolls over a bright picture in the gym look.
          ...(!primary && s.shape === 'gym' ? { backgroundColor: s.surface } : null),
          ...(flat ? { backgroundColor: colors.surface.s2 } : null),
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          paddingHorizontal: 16,
          paddingVertical: 12,
        }}
      >
        {primary && !polygon && !flat && (
          <Decor style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
            <LinearGradient colors={primaryFill(s)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.4 }} style={{ flex: 1 }} />
          </Decor>
        )}
        {polygon && box && <Polygon s={s} w={box.w} h={box.h} />}
        <Text style={{ fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 15, color: ink, flexShrink: 1 }}>{label}</Text>
        {icon ? <Decor>{icon}</Decor> : null}
      </View>
    </PressScale>
  );
}
