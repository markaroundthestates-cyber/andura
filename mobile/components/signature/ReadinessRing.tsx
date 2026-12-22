// Signature readiness ring (96 dp): the pack's ring art as decoration, the REAL score drawn
// as an arc on its band (85 fills 85%), and the number in the middle. No score: a dash and
// no arc; with `onPress` the ring stays the way into Energy Check. A pack without ring art,
// an older pack or a picture that fails to load gets a plain arc; never a crash.
import { useState } from 'react';
import { Image, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { SIGNATURE_FONTS, SIGNATURE_METRICS, ringArc, ringGeometry, useSignature } from '../../lib/skins/signature';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { Decor } from './Decor';
import { CONDENSED_LINE } from './SignatureText';

// A ring picture that failed once stays off until the app restarts.
const broken = new Set<unknown>();
export function _forgetBrokenRings(): void {
  broken.clear();
}

export interface SignatureReadinessRingProps {
  /** Readiness 0..100; null / undefined = not measured yet. */
  score?: number | null;
  /** Diameter in dp, default 96. */
  size?: number;
  /** Makes the ring a button (e.g. open Energy Check, mostly when there is no score). */
  onPress?: () => void;
  /** What a screen reader says, e.g. "Readiness 85" or "Check your energy". */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function SignatureReadinessRing({
  score,
  size = SIGNATURE_METRICS.readinessRing,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  testID = 'signature-ring',
  style,
}: SignatureReadinessRingProps) {
  const s = useSignature();
  const { colors } = useTheme();
  const [, setFailed] = useState(0);
  const art = s.ring && !broken.has(s.ring.src) ? s.ring : null;

  const plain = { cx: size / 2, cy: size / 2, r: size / 2 - 5, band: 6 };
  const g = art ? ringGeometry(art, size) : plain;
  const arc = ringArc(score, g.r);
  const arcColor = art ? art.progress : s.accent;

  const face = (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Decor testID={`${testID}-art`} style={{ position: 'absolute', left: 0, top: 0, width: size, height: size }}>
        {art && (
          <Image
            testID={`${testID}-image`}
            source={art.src}
            style={{ position: 'absolute', width: size, height: size }}
            resizeMode="contain"
            onError={() => {
              broken.add(art.src);
              setFailed((n) => n + 1);
            }}
          />
        )}
        {/* The page scrolls over a bright picture in the gym look. */}
        {s.shape === 'gym' && <View testID={`${testID}-disc`} style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: withAlpha(s.background, 0.9) }} />}
        <Svg width={size} height={size}>
          {!art && <Circle cx={g.cx} cy={g.cy} r={g.r} fill="none" stroke={colors.line} strokeWidth={g.band} />}
          {!arc.empty && arc.fraction > 0 && (
            <Circle
              testID={`${testID}-arc`}
              cx={g.cx}
              cy={g.cy}
              r={g.r}
              fill="none"
              stroke={arcColor}
              strokeWidth={g.band}
              strokeLinecap={arc.fraction < 1 ? 'butt' : undefined}
              strokeDasharray={arc.dash}
              transform={`rotate(-90 ${g.cx} ${g.cy})`}
            />
          )}
        </Svg>
      </Decor>
      <Text
        testID={`${testID}-value`}
        style={{
          fontFamily: SIGNATURE_FONTS.condensed,
          fontSize: Math.round(size * 0.375),
          lineHeight: Math.round(size * 0.375 * CONDENSED_LINE),
          fontVariant: ['tabular-nums'],
          color: s.text,
          opacity: arc.empty && s.shape !== 'gym' ? 0.7 : 1,
        }}
      >
        {arc.value === null ? '—' : String(arc.value)}
      </Text>
    </View>
  );

  const label = accessibilityLabel ?? (arc.value === null ? undefined : String(arc.value));
  if (onPress) {
    return (
      <Pressable
        testID={testID}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        hitSlop={Math.max(0, (SIGNATURE_METRICS.minTouch - size) / 2)}
        style={style}
      >
        {face}
      </Pressable>
    );
  }
  return (
    <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={label} style={style}>
      {face}
    </View>
  );
}
