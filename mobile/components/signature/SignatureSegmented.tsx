// Signature segmented pill (Front / Back): the picked option filled with the accent.
// Each option is a 48 dp target (36 dp drawn + hit slop).
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { withAlpha } from '../../lib/tokens';
import { SIGNATURE_FONTS, SIGNATURE_METRICS, useSignature } from '../../lib/skins/signature';

export interface SegmentOption<K extends string> {
  key: K;
  label: string;
  testID?: string;
  accessibilityLabel?: string;
}

export interface SignatureSegmentedProps<K extends string> {
  options: readonly SegmentOption<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Read for the whole group. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const DRAWN = 36;
const SLOP = (SIGNATURE_METRICS.minTouch - DRAWN) / 2;

export function SignatureSegmented<K extends string>({ options, value, onChange, accessibilityLabel, style, testID }: SignatureSegmentedProps<K>) {
  const s = useSignature();
  const r = s.shape === 'cut' ? 3 : s.shape === 'edge' ? 5 : 20;
  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.33)', borderRadius: r + 3, padding: 3 },
        // The gym look also has a light page, and its tabs can stand over the picture.
        s.shape === 'gym' && { backgroundColor: s.surface, borderWidth: 1, borderColor: withAlpha(s.text, 0.2) },
        style,
      ]}
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            testID={o.testID}
            accessibilityRole="tab"
            accessibilityLabel={o.accessibilityLabel ?? o.label}
            accessibilityState={{ selected: on }}
            hitSlop={{ top: SLOP, bottom: SLOP }}
            onPress={() => onChange(o.key)}
            style={{
              flex: 1,
              minHeight: DRAWN,
              borderRadius: r,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 10,
              backgroundColor: on ? s.accent : 'transparent',
            }}
          >
            <Text style={{ fontFamily: SIGNATURE_FONTS.label, fontSize: 13, color: on ? s.onAccent : s.text }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
