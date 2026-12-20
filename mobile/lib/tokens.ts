// ══ PULSE DESIGN TOKENS (RN port) ════════════════════════════════════════
// Translated 1:1 from the PWA's src/styles/global.css Pulse palette. The web
// app keys every component off CSS custom props (--brick, --paper, --ink…) that
// flip between a LIGHT default (:root) and a DARK theme ([data-theme="dark"],
// the CEO-default look since 2026-05-27). RN/NativeWind has no CSS variables or
// `color-mix()` at runtime, so:
//
//   1. Both palettes are captured as static hex below (light + dark).
//   2. `color-mix(in oklab, <c> N%, transparent)` results — which are just the
//      opaque color carried at alpha N/100 — are PRE-CALCULATED to rgba() here.
//      See PRECALC_NOTES for the exact list the manager flagged.
//
// global.css cross-refs: :root L98-185 (light), [data-theme="dark"] L196-230.
// The DARK palette is the primary app look; `tailwind.config.js` wires the dark
// values as the default Tailwind colors (matching the shipped CEO default).

/** Raw Pulse accent family — theme-agnostic (global.css :root L100-101). */
export const accent = {
  volt: '#9fd84a',
  voltDeep: '#78b228',
  aqua: '#45c8da',
  aquaDeep: '#249eb0',
  ember: '#f5764a',
  emberDeep: '#dc5426',
  violet: '#a98bff',
  gold: '#e8c84d',
  emberRed: '#ff5d6c',
} as const;

/** PULSE DARK — primary app look (Palette A "Deep Volt"). */
export const dark = {
  paper: '#090b13',
  paper2: '#0d101c',
  ink: '#f3f5fc',
  ink2: '#a7adc4',
  ink3: '#82889e',
  line: 'rgba(255,255,255,0.085)',
  lineStrong: '#5c6278',
  brick: '#9fd84a', // PRIMARY ACCENT — Palette A Deep Volt
  brickDark: '#ff7d6a',
  olive: '#9fd84a',
  deep: '#45c8da',
  aquaInk: '#45c8da',
  emberInk: '#f5764a',
  quote: '#6fe2d4',
  quoteWarn: '#ffc28a',
  onAccent: '#0a0c14', // on a bright accent fill (accent.*, the CTA gradient)
  onBrick: '#0a0c14', //  on a `brick` fill
  warn: '#ffc24f',
} as const;

/** PULSE LIGHT — Palette B light-readable inks. */
export const light = {
  paper: '#eef0f6',
  paper2: '#ffffff',
  ink: '#12141f',
  ink2: '#565d72',
  ink3: '#5f6479',
  line: 'rgba(12,16,30,0.09)',
  lineStrong: '#787e92',
  brick: '#0f6e44', // PRIMARY ACCENT — Palette B light-readable
  brickDark: '#bd3a28',
  olive: '#557428',
  deep: '#0e6358',
  aquaInk: '#0e6358',
  emberInk: '#9a5505',
  quote: '#0f6e63',
  quoteWarn: '#8f6210',
  onAccent: '#0a0c14',
  onBrick: '#ffffff', // brick is a deep ink here, so dark text on it does not read
  warn: '#8f6210',
} as const;

export const mix = {
  brick16Dark: 'rgba(159,216,74,0.16)',
  brick16Light: 'rgba(15,110,68,0.16)',
  brick55Dark: 'rgba(159,216,74,0.55)',
  brick55Light: 'rgba(15,110,68,0.55)',
} as const;

/** Per-theme color-mix bundle — the reactive theme (lib/theme.ts) selects the
 *  matching `brick16` / `brick55` for the active theme so chips/glows re-tint. */
export const mixDark = { brick16: mix.brick16Dark, brick55: mix.brick55Dark } as const;
export const mixLight = { brick16: mix.brick16Light, brick55: mix.brick55Light } as const;

// ── withAlpha(color, alpha) ─────────────────────────────────────────────────
// Runtime helper for the web's `color-mix(in oklab, <c> N%, transparent)`
// pattern where the color is dynamic (caller-supplied `color` prop on Pill /
// Ring glow / Sparkline tint) so it cannot be pre-baked in `mix` above. Mixing
// an opaque color N% with transparent == that color carried at alpha N/100, so
// we just apply the alpha. Accepts #rgb / #rrggbb / rgb()/rgba(). The oklab vs
// sRGB color space differs slightly from the browser but the perceptual result
// is visually equivalent at these accent hues (Bugatti-acceptable for tints).
export function withAlpha(color: string, alpha: number): string {
  const a = Math.min(1, Math.max(0, alpha));
  const hex = color.trim();
  if (hex.startsWith('#')) {
    let h = hex.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length === 6) {
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${a})`;
    }
  }
  const rgbMatch = hex.match(/^rgba?\(([^)]+)\)$/i);
  if (rgbMatch?.[1]) {
    const parts = rgbMatch[1].split(',').map((p) => p.trim());
    const [r, g, b] = parts;
    return `rgba(${r},${g},${b},${a})`;
  }
  // Unknown format — return as-is (best effort; never throw in render path).
  return color;
}

// ── STATUS + SURFACE tokens (PULSE DARK) ────────────────────────────────────
// The banner/alert/rest-card surfaces in the Antrenor tab key off the web's
// --status-* / --surface-* CSS vars (global.css [data-theme="dark"] L224-247).
// RN has no CSS vars, so the dark-theme values are captured statically here.
export const status = {
  dangerBg: '#2e1410',
  dangerBorder: '#5c2820',
  dangerText: '#ff9580',
  neutralBg: '#1a2030',
  neutralBorder: '#333b52',
  neutralText: '#c4cae0',
  infoBg: '#0e2030',
  infoBorder: '#1f3b52',
  infoText: '#8fd4e8',
} as const;

/** PULSE LIGHT status surfaces (global.css :root L148-159). */
export const statusLight = {
  dangerBg: '#fbe6e2',
  dangerBorder: '#f0c4ba',
  dangerText: '#8a2818',
  neutralBg: '#eef0f6',
  neutralBorder: '#c8cde0',
  neutralText: '#444a5e',
  infoBg: '#e2f4f8',
  infoBorder: '#b8e2ec',
  infoText: '#0d4250',
} as const;

/** Elevated/nested glass fill (global.css [data-theme="dark"] L224-225). RN has
 *  no backdrop-filter, so the alpha is dropped to an opaque approximation that
 *  reads as the elevated surface on the dark paper. */
export const surface = {
  base: '#181d2e', //  --surface  rgba(24,29,46,0.72) → opaque
  s2: '#21273c', //    --surface-2 rgba(33,39,60,0.78) → opaque
  panel: 'rgba(16, 20, 34, 0.76)',
  well: 'rgba(9, 11, 19, 0.65)',
  tile: 'rgba(255, 255, 255, 0.045)',
  glass: 'rgba(24, 29, 46, 0.72)',
  glass2: 'rgba(33, 39, 60, 0.78)',
  card: 'rgba(24, 29, 46, 0.74)',
  sheet: 'rgba(18, 22, 36, 0.96)',
  solid: '#121624',
  rest: '#0f1320',
  chrome: 'rgba(11, 14, 24, 0.86)',
  glow: '#131830',
  vignette: 'rgba(5,7,14,0.38)',
} as const;

/** PULSE LIGHT elevated surfaces (global.css :root L138-140). RN drops the
 *  backdrop-filter, so the translucent glass is approximated opaque. */
export const surfaceLight = {
  base: '#ffffff', //  --surface  rgba(255,255,255,0.86) → opaque white card
  s2: '#f4f6fb', //    --surface-2 rgba(244,246,251,0.92) → opaque
  panel: 'rgba(255, 255, 255, 0.86)',
  well: 'rgba(255, 255, 255, 0.72)',
  tile: 'rgba(12, 16, 30, 0.05)',
  glass: 'rgba(255, 255, 255, 0.86)',
  glass2: 'rgba(12, 16, 30, 0.07)',
  card: 'rgba(255, 255, 255, 0.88)',
  sheet: '#eef0f6',
  solid: '#ffffff',
  rest: '#12141f',
  chrome: 'rgba(238, 240, 246, 0.92)',
  glow: '#ffffff',
  vignette: 'rgba(238,240,246,0.28)',
} as const;

// ── varColor(cssVar) ────────────────────────────────────────────────────────
// The shared web components carry accent colors as CSS-var strings (e.g.
// `color="var(--aqua)"`, `style={{ color: 'var(--volt)' }}`). RN cannot read
// CSS vars, so the ported screens map those var strings to the static Pulse
// DARK hex. Single source so every Antrenor component resolves identically.
// Build a CSS-var → hex map for a given theme palette so `varColor` can resolve
// the same web var strings against EITHER the dark or light palette at runtime.
type Palette = Record<keyof typeof dark, string>;
export function buildVarMap(
  p: Palette,
  s: Record<'base' | 's2', string>,
  st: Record<'neutralText' | 'dangerText', string>,
  accent: Record<'volt' | 'voltDeep' | 'aqua' | 'aquaDeep' | 'ember' | 'emberDeep' | 'emberRed' | 'violet' | 'gold', string>,
): Record<string, string> {
  return {
    '--volt': accent.volt,
    '--volt-deep': accent.voltDeep,
    '--aqua': accent.aqua,
    '--aqua-deep': accent.aquaDeep,
    '--aqua-ink': p.aquaInk,
    '--ember': accent.ember,
    '--ember-deep': accent.emberDeep,
    '--ember-red': accent.emberRed,
    '--ember-ink': p.emberInk,
    '--violet': accent.violet,
    '--gold': accent.gold,
    '--brick': p.brick,
    '--olive': p.olive,
    '--deep': p.deep,
    '--ink': p.ink,
    '--ink-2': p.ink2,
    '--ink-3': p.ink3,
    '--on-accent': p.onAccent,
    '--line': p.line,
    '--line-strong': p.lineStrong,
    '--paper': p.paper,
    '--paper-2': p.paper2,
    '--surface': s.base,
    '--surface-2': s.s2,
    '--status-neutral-text': st.neutralText,
    '--status-danger-text': st.dangerText,
    '--warn': p.warn,
  };
}

export const varMapDark = buildVarMap(dark, surface, status, accent);
export const varMapLight = buildVarMap(light, surfaceLight, statusLight, accent);

/** Resolve a web CSS-var color string to a Pulse hex. Accepts either a bare
 *  token name (`--aqua`) or the `var(--aqua)` wrapper. Optional `map` selects
 *  the theme (defaults to DARK for back-compat). Returns the input unchanged
 *  when it is already a literal color (best effort; never throws). */
export function varColor(cssVar: string, map: Record<string, string> = varMapDark): string {
  const m = cssVar.match(/^var\((--[\w-]+)\)$/);
  const key = m?.[1] ?? cssVar;
  return map[key] ?? cssVar;
}

export const radius = { DEFAULT: 22, sm: 14 } as const;

export const fontFamily = {
  display: 'SpaceGrotesk', // headings — Space Grotesk Variable (web --font-display)
  body: 'Manrope', //         body text — Manrope Variable (web --font-body)
  mono: 'SpaceMono', //       labels/numerals — Space Mono (web --font-mono)
} as const;
