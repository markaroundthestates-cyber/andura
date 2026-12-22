// Signature: the look a screen draws its cards, buttons, titles and readiness ring with.
// A pack with a `signature` brings its shape and colours; without a skin (or with an older
// pack) the shape is 'plain' and the primitives fall back to the standard Pulse look.
import { Platform } from 'react-native';
import { radius as tokenRadius, withAlpha } from '../tokens';
import { useTheme, type ThemeColors } from '../theme';
import { mixHex } from './skinColors';
import { useSkin } from './skinStore';
import type { SignatureShape, SkinPack, SkinRing } from './types';

export interface Signature {
  /** 'plain' = no Signature (standard theme or an older pack). */
  shape: SignatureShape | 'plain';
  accent: string;
  onAccent: string;
  background: string;
  surface: string;
  /** Faint accent hairline around cards and inputs. */
  edge: string;
  text: string;
  textMuted: string;
  radius: number;
  /** Face of display titles. */
  title: 'condensed' | 'serif';
  recovery: { fresh: string; easing: string; loaded: string };
  /** Ring art of the pack; null = a plain arc. */
  ring: SkinRing | null;
  /** First emblem picture of the pack, for seals; null without a skin. */
  emblem: SkinPack['images'][string]['src'] | null;
}

/** Layout of the Signature screens, in dp / sp (reference 360 x 800). */
export const SIGNATURE_METRICS = {
  gutter: 15,
  cardPadding: 16,
  sectionGap: 12,
  sectionGapMin: 10,
  sectionGapMax: 14,
  label: 11.5,
  body: 15,
  bodyMin: 14,
  bodyMax: 16,
  displayTitle: 63,
  exerciseName: 34,
  stepperValue: 43,
  readinessRing: 96,
  minTouch: 48,
} as const;

/** Font families already bundled (lib/fonts.ts). The display face is the heaviest one we
 *  ship; serif titles use the system serif (Noto Serif on Android), which has ăâîșț. */
export const SIGNATURE_FONTS = {
  display: 'SpaceGrotesk-Bold',
  /** Condensed heavy face for the day title, exercise names and big numbers. */
  condensed: 'Anton',
  serif: Platform.select({ ios: 'Georgia', default: 'serif' }) as string,
  label: 'Manrope-SemiBold',
  body: 'Manrope',
  bodyStrong: 'Manrope-Bold',
} as const;

/** Resolves the Signature of a pack (or of no pack) against the colours in use. */
export function signatureOf(skin: SkinPack | null, colors: ThemeColors): Signature {
  const sig = skin?.signature;
  const emblemName = skin?.layers.emblem[0];
  const emblem = emblemName ? (skin.images[emblemName]?.src ?? null) : null;
  // The palette already carries the signature colours (skinColors): read them from there,
  // so contrast fixes made for the text apply here too.
  const accent = colors.brick;
  return {
    shape: sig?.shape ?? 'plain',
    accent,
    onAccent: sig?.onAccent ?? colors.onAccent,
    background: colors.paper,
    surface: sig?.surface ?? colors.surface.card,
    edge: sig ? withAlpha(accent, 0.3) : colors.line,
    text: colors.ink,
    textMuted: colors.ink2,
    radius: sig?.radius ?? tokenRadius.DEFAULT,
    title: sig?.title ?? 'condensed',
    recovery: {
      fresh: colors.recovery.recovered,
      easing: colors.recovery.partial,
      loaded: colors.recovery.fatigued,
    },
    ring: skin?.ring ?? null,
    emblem,
  };
}

export function useSignature(): Signature {
  const skin = useSkin();
  const { colors } = useTheme();
  return signatureOf(skin, colors);
}

/** A Signature card's fill (hex surface and background): surface toward background, as
 *  the concept's 125deg wash. */
export function cardWash(s: Signature): [string, string] {
  return [s.surface, mixHex(s.surface, s.background, 0.75)];
}

export interface RingArc {
  /** No score: draw no arc and show a dash. */
  empty: boolean;
  /** 0..1 of the circle. */
  fraction: number;
  /** Rounded 0..100 to show, null when empty. */
  value: number | null;
  /** strokeDasharray for a circle of radius r: [arc, rest]. */
  dash: [number, number];
}

/** Score 0..100 to the arc drawn on a circle of radius `r`: 85 is 85% of the circle. */
export function ringArc(score: number | null | undefined, r: number): RingArc {
  const c = 2 * Math.PI * r;
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return { empty: true, fraction: 0, value: null, dash: [0, c] };
  }
  const value = Math.round(Math.min(100, Math.max(0, score)));
  const fraction = value / 100;
  return { empty: false, fraction, value, dash: [c * fraction, c] };
}

/** Where the band of a ring picture lands when the picture is drawn `size` dp wide. */
export function ringGeometry(ring: SkinRing, size: number): { cx: number; cy: number; r: number; band: number } {
  const k = size / ring.size;
  return { cx: ring.center[0] * k, cy: ring.center[1] * k, r: ring.radius * k, band: ring.band * k };
}
