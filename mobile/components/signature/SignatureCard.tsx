// A Signature surface: the opaque card the screens sit their content on. Each pack shape
// draws its own edge (cut corners, double steel edge, green blade with an odd corner,
// offset shadow, filigree, cyan arcs). Without a Signature it is the standard PulseCard.
import { useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { withAlpha } from '../../lib/tokens';
import { mixHex } from '../../lib/skins/skinColors';
import { SIGNATURE_METRICS, cardWash, useSignature, type Signature } from '../../lib/skins/signature';
import { PulseCard, type PulseGlowVariant } from '../pulse/PulseCard';
import { Decor, SignatureSeal } from './Decor';

/** Corner cut of the 'cut' shape, dp. */
export const CUT = 14;

export interface SignatureCardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Inner padding, default 16. */
  padding?: number;
  /** The pack emblem as a faint seal in the top-right corner (decorative). */
  seal?: boolean;
  /** Standard theme only: PulseCard's glow / tight variants. */
  glow?: PulseGlowVariant;
  tight?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityRole?: 'none' | 'button' | 'summary' | 'header' | 'image' | 'text';
}

/** The polygon of a cut card / button of size w x h. */
export function cutPath(w: number, h: number, cut = CUT): string {
  return `M0 0 H${w - cut} L${w} ${cut} V${h} H${cut} L0 ${h - cut} Z`;
}

function CutBack({ s, w, h, id }: { s: Signature; w: number; h: number; id: string }) {
  const [from, to] = cardWash(s);
  return (
    <Decor style={{ position: 'absolute', left: 0, top: 0 }}>
      <Svg width={w} height={h}>
        <Defs>
          <SvgGradient id={id} x1="0" y1="0" x2="1" y2="0.7">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </SvgGradient>
        </Defs>
        <Path d={cutPath(w, h)} fill={`url(#${id})`} stroke={s.edge} strokeWidth={1} />
        {/* Two slashes at the top-right cut. */}
        {[w - 24, w - 17].map((x) => (
          <Line key={x} x1={x + 6} y1={0} x2={x - 6} y2={20} stroke={s.accent} strokeWidth={2} />
        ))}
      </Svg>
    </Decor>
  );
}

function Arcs({ s }: { s: Signature }) {
  return (
    <Decor style={{ position: 'absolute', right: -46, top: -46 }}>
      <Svg width={130} height={130}>
        <Circle cx={65} cy={65} r={58} fill="none" stroke={s.accent} strokeOpacity={0.2} strokeWidth={1.5} />
        <Circle cx={65} cy={65} r={44} fill="none" stroke={s.accent} strokeOpacity={0.12} strokeWidth={1} />
      </Svg>
    </Decor>
  );
}

export function SignatureCard({
  children,
  style,
  padding = SIGNATURE_METRICS.cardPadding,
  seal = false,
  glow,
  tight,
  testID,
  accessibilityLabel,
  accessibilityRole,
}: SignatureCardProps) {
  const s = useSignature();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  if (s.shape === 'plain') {
    return (
      <PulseCard style={style} glow={glow} tight={tight} testID={testID} accessibilityLabel={accessibilityLabel} accessibilityRole={accessibilityRole}>
        <View style={{ padding }}>{children}</View>
      </PulseCard>
    );
  }
  const onLayout = (e: LayoutChangeEvent): void => {
    const { width, height } = e.nativeEvent.layout;
    if (!box || box.w !== width || box.h !== height) setBox({ w: width, h: height });
  };
  const r = s.radius;
  const body: ViewStyle = { padding, overflow: 'hidden', borderRadius: r, borderWidth: 1, borderColor: s.edge };
  if (s.shape === 'cut') Object.assign(body, { borderRadius: 0, borderWidth: 0 });
  if (s.shape === 'steel') Object.assign(body, { borderTopWidth: 2, borderTopColor: mixHex(s.accent, '#ffffff', 0.55) });
  if (s.shape === 'edge') Object.assign(body, { borderLeftWidth: 3, borderLeftColor: s.accent, borderBottomRightRadius: 30 });
  if (s.shape === 'arc') Object.assign(body, { borderTopColor: withAlpha(mixHex(s.accent, '#ffffff', 0.3), 0.5) });

  return (
    <View testID={testID} style={style} accessibilityLabel={accessibilityLabel} accessibilityRole={accessibilityRole} accessible={accessibilityLabel ? true : undefined}>
      {s.shape === 'offset' && (
        <>
          <Decor style={{ position: 'absolute', left: 7, top: 7, right: -7, bottom: -7, borderRadius: r, backgroundColor: withAlpha(s.accent, 0.13) }} />
          <Decor style={{ position: 'absolute', left: 4, top: 4, right: -4, bottom: -4, borderRadius: r, backgroundColor: withAlpha(mixHex(s.accent, '#000000', 0.45), 0.4) }} />
        </>
      )}
      <View testID={testID ? `${testID}-body` : 'signature-card-body'} onLayout={s.shape === 'cut' ? onLayout : undefined} style={body}>
        {s.shape === 'cut' ? (
          box && <CutBack s={s} w={box.w} h={box.h} id={`sig-cut-${box.w}-${box.h}`} />
        ) : (
          <Decor style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
            <LinearGradient colors={cardWash(s)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.7 }} style={{ flex: 1 }} />
          </Decor>
        )}
        {s.shape === 'steel' && (
          <Decor style={{ position: 'absolute', left: 0, right: 0, top: 1, height: 1, backgroundColor: mixHex(s.accent, s.background, 0.45) }} />
        )}
        {s.shape === 'filigree' && (
          <Decor style={{ position: 'absolute', left: 4, top: 4, right: 4, bottom: 4, borderRadius: Math.max(r - 4, 2), borderWidth: 1, borderColor: withAlpha(s.accent, 0.22) }} />
        )}
        {s.shape === 'arc' && <Arcs s={s} />}
        {seal && <SignatureSeal size={110} opacity={0.12} style={{ right: -12, top: 2 }} />}
        {children}
      </View>
    </View>
  );
}
