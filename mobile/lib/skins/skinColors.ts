// Turns a pack's 11 colours into the full ThemeColors the app reads.
import { buildVarMap, varColor, withAlpha } from '../tokens';
import type { ThemeColors } from '../theme';
import type { SkinPalette, SkinSignature } from './types';

type Rgb = [number, number, number];
const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** `share` of b blended into a. */
export function mixHex(a: string, b: string, share: number): string {
  const x = parse(a);
  const y = parse(b);
  return toHex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * share) as Rgb);
}

export function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const [r, g, bl] = parse(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as Rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** A page that carries dark text (the classic look in Light). */
const isPale = (background: string): boolean => contrast(background, '#000000') > contrast(background, '#ffffff');

/** Moves a text colour away from the page until it reads (4.5:1) on every surface:
 *  lighter on a dark pack, darker on a light one. */
export function readable(color: string, surfaces: readonly string[]): string {
  const away = isPale(surfaces[0] ?? '#000000') ? '#000000' : '#ffffff';
  let out = color;
  for (let i = 1; i <= 20 && surfaces.some((s) => contrast(out, s) < 4.5); i += 1) {
    out = mixHex(color, away, i / 20);
  }
  return out;
}

/** The pack palette with its Signature colours on top (background, surface, accent and the
 *  text on it). Without a signature the palette is unchanged. */
export function signaturePalette(p: SkinPalette, sig?: SkinSignature): SkinPalette {
  if (!sig) return p;
  return { ...p, background: sig.background, surface: sig.surface, accent: sig.accent, accentText: sig.onAccent };
}

export function skinColors(palette: SkinPalette, sig?: SkinSignature): ThemeColors {
  const p = signaturePalette(palette, sig);
  const surfaces = [p.background, p.surface, p.surface2];
  const ink = (c: string): string => readable(c, surfaces);
  const accent = ink(p.accent);
  const danger = ink(p.danger);
  // A second tone for the places Andura uses aqua: the accent, paled toward the text.
  const pale = mixHex(accent, p.text, 0.5);

  const base = {
    paper: p.background,
    paper2: p.surface,
    ink: p.text,
    ink2: ink(p.textMuted),
    ink3: ink(mixHex(p.textMuted, p.background, 0.35)),
    line: withAlpha(p.line, 0.32),
    lineStrong: p.line,
    brick: accent,
    brickDark: danger,
    olive: accent,
    deep: pale,
    aquaInk: pale,
    emberInk: ink(p.warning),
    quote: pale,
    quoteWarn: ink(p.warning),
    onAccent: p.accentText,
    onBrick: p.accentText,
    warn: ink(p.warning),
  };
  const surface: ThemeColors['surface'] = {
    base: p.surface,
    s2: p.surface2,
    panel: withAlpha(p.surface, 0.82),
    well: withAlpha(p.background, 0.65),
    tile: withAlpha(p.text, 0.045),
    glass: withAlpha(p.surface, 0.78),
    glass2: withAlpha(p.surface2, 0.78),
    card: withAlpha(p.surface, 0.84),
    sheet: withAlpha(p.surface, 0.97),
    solid: p.surface,
    rest: p.surface,
    chrome: withAlpha(p.background, 0.88),
    glow: p.surface,
    vignette: withAlpha(p.background, 0.38),
  };
  const status: ThemeColors['status'] = {
    dangerBg: mixHex(p.background, danger, 0.16),
    dangerBorder: mixHex(p.background, danger, 0.36),
    dangerText: danger,
    neutralBg: p.surface,
    neutralBorder: mixHex(p.background, p.line, 0.6),
    neutralText: ink(p.textMuted),
    infoBg: mixHex(p.background, pale, 0.14),
    infoBorder: mixHex(p.background, pale, 0.32),
    infoText: pale,
  };
  const hues: ThemeColors['accent'] = {
    volt: accent,
    voltDeep: mixHex(accent, p.background, 0.25),
    aqua: pale,
    aquaDeep: mixHex(pale, p.background, 0.25),
    ember: ink(p.warning),
    emberDeep: mixHex(p.warning, p.background, 0.25),
    violet: mixHex(accent, danger, 0.5),
    gold: ink(p.warning),
    emberRed: danger,
  };
  const varMap = buildVarMap(base, surface, status, hues);
  return {
    ...base,
    surface,
    status,
    accent: hues,
    cta: isPale(p.background) ? [accent, accent, mixHex(accent, '#000000', 0.25)] : [mixHex(accent, '#ffffff', 0.35), accent, pale],
    ctaPair: [accent, pale],
    recovery: sig?.recovery
      ? { recovered: sig.recovery.fresh, partial: sig.recovery.easing, fatigued: sig.recovery.loaded }
      : { recovered: ink(p.success), partial: ink(p.warning), fatigued: danger },
    ...(sig?.shape === 'gym'
      ? { rating: { volt: ink(isPale(p.background) ? '#2b5f9e' : '#8fc1ff'), aqua: ink(p.success), ember: ink(p.warning) } }
      : null),
    mix: { brick16: withAlpha(accent, 0.16), brick55: withAlpha(accent, 0.55) },
    varColor: (v) => varColor(v, varMap),
  };
}
