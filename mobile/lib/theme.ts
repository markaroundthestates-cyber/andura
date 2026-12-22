// ══ REACTIVE THEME (RN port) — runtime light/dark re-tint ══════════════════
// The PWA keys every component off CSS custom props that flip between :root
// (light) and [data-theme="dark"] (dark). RN/NativeWind has no CSS variables,
// so lib/tokens.ts pre-calc'd BOTH palettes as static hex. This module is the
// runtime selector the web's CSS cascade did for free: a `useTheme()` hook that
// reads the user's choice from the REAL settingsStore (theme: light/dark/auto)
// and returns the matching palette bundle. Components that call useTheme()
// re-render on toggle (zustand selector + RN useColorScheme subscription), so
// flipping the Appearance switch re-tints the UI live.
//
// 'auto' resolves to the OS scheme via NativeWind's useColorScheme (which mirrors
// RN Appearance + the manually-set scheme). The provider (applyThemeColorScheme,
// wired in app/_layout.tsx) keeps NativeWind's colorScheme in lockstep with the
// store so `dark:`-style classes and the token hook flip together.

import { useEffect, useMemo } from 'react';
import { useColorScheme } from 'nativewind';
import { useSettingsStore } from '../../src/react/stores/settingsStore';
import type { Theme, Accent } from '../../src/react/stores/settingsStore';
import { useSkin } from './skins/skinStore';
import { skinColors } from './skins/skinColors';
import { classicPack } from './skins/classic';
import type { SkinPack } from './skins/types';
import {
  accent,
  dark,
  light,
  surface,
  surfaceLight,
  status,
  statusLight,
  mixDark,
  mixLight,
  varMapDark,
  varMapLight,
  varColor as varColorBase,
  withAlpha,
} from './tokens';

/** The full per-theme color bundle a component needs. Core palette fields are
 *  spread in (paper, ink, brick, …) PLUS the grouped surface/status/mix sets so
 *  one `colors` object covers every chrome read. accent is theme-agnostic.
 *  Member types are widened to `string` so the dark + light bundles (whose hex
 *  are `as const` literals) are structurally interchangeable under one type. */
export interface ThemeColors {
  paper: string;
  paper2: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  lineStrong: string;
  brick: string;
  brickDark: string;
  olive: string;
  deep: string;
  aquaInk: string;
  emberInk: string;
  /** The coach's quoted lines. */
  quote: string;
  quoteWarn: string;
  onAccent: string;
  /** Text/icon on a `brick` fill; `onAccent` is for the bright accents. */
  onBrick: string;
  /** Primary button gradient. Bright in both themes: its label is `onAccent`. */
  cta: readonly [string, string, ...string[]];
  /** Two-stop version, for avatars and small buttons. */
  ctaPair: readonly [string, string];
  warn: string;
  /** base/s2 are opaque; the rest let the aurora through (panel = card, well = input
   *  or inset, tile = faint cell, glass = unselected option, glass2 = segment track,
   *  card = PulseCard, sheet = bottom sheet, solid = opaque prompt, rest = rest card,
   *  chrome = the bar over the workout, glow/vignette = page background, top/bottom). */
  surface: Record<keyof typeof surface, string>;
  status: Record<keyof typeof status, string>;
  mix: { brick16: string; brick55: string };
  accent: Record<keyof typeof accent, string>;
  /** Muscle recovery scale. */
  recovery: { recovered: string; partial: string; fatigued: string };
  /** Set by the gym look, whose own accents are too close to tell easy / right / hard apart. */
  rating?: Record<'volt' | 'aqua' | 'ember', string>;
  /** Resolve a web CSS-var string against THIS theme (e.g. varColor('--aqua')). */
  varColor: (cssVar: string) => string;
}

const CTA: Record<Accent, readonly [string, string, ...string[]]> = {
  volt: ['#c8f582', accent.volt, '#6dd8b8'],
  aqua: ['#82eef8', accent.aqua, '#7ee0a2'],
  ember: [accent.ember, accent.aqua],
  violet: [accent.violet, accent.aqua],
};

const RECOVERY = { recovered: accent.volt, partial: accent.gold, fatigued: accent.emberRed };

const DARK_COLORS: ThemeColors = {
  ...dark,
  cta: CTA.volt,
  ctaPair: [accent.volt, accent.aqua],
  surface,
  status,
  mix: mixDark,
  accent,
  recovery: RECOVERY,
  varColor: (v) => varColorBase(v, varMapDark),
};

const LIGHT_COLORS: ThemeColors = {
  ...light,
  cta: CTA.volt,
  ctaPair: [accent.volt, accent.aqua],
  surface: surfaceLight,
  status: statusLight,
  mix: mixLight,
  accent,
  recovery: RECOVERY,
  varColor: (v) => varColorBase(v, varMapLight),
};

/** Resolve the effective dark/light boolean for a stored Theme value. 'auto'
 *  defers to the OS scheme (NativeWind useColorScheme → RN Appearance). */
function resolveIsDark(theme: Theme, systemScheme: 'light' | 'dark' | undefined): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return systemScheme !== 'light'; // 'auto' → follow OS; default to dark
}

const ACCENT_HEX_DARK: Record<Accent, string> = {
  volt: accent.volt,
  aqua: accent.aqua,
  ember: accent.ember,
  violet: accent.violet,
};

const ACCENT_HEX_LIGHT: Record<Accent, string> = {
  volt: light.brick,
  aqua: light.aquaInk,
  ember: light.emberInk,
  violet: '#6b47cc',
};

function applyAccent(base: ThemeColors, acc: Accent | undefined, isDark: boolean): ThemeColors {
  if (!acc || acc === 'volt') return base;
  const primary = isDark ? ACCENT_HEX_DARK[acc] : ACCENT_HEX_LIGHT[acc];
  if (!primary) return base;
  const baseMap = isDark ? varMapDark : varMapLight;
  const nextMap = { ...baseMap, '--brick': primary };
  return {
    ...base,
    brick: primary,
    cta: CTA[acc],
    ctaPair: [ACCENT_HEX_DARK[acc], accent.aqua],
    mix: {
      brick16: withAlpha(primary, 0.16),
      brick55: withAlpha(primary, 0.55),
    },
    varColor: (v) => varColorBase(v, nextMap),
  };
}

const skinCache = new Map<string, ThemeColors>();
function colorsOf(skin: SkinPack): ThemeColors {
  const hit = skinCache.get(skin.id);
  if (hit) return hit;
  const made = skinColors(skin.palette, skin.signature);
  skinCache.set(skin.id, made);
  return made;
}

/** What the app is dressed in: the picked character pack, or the classic gym look in the
 *  stored mode and accent (null when that look is off: the plain palette). */
function useDress(): { look: SkinPack | null; isDark: boolean; accentPref: Accent | undefined } {
  const theme = useSettingsStore((s) => s.theme);
  const accentPref = useSettingsStore((s) => s.accent);
  const skin = useSkin();
  const { colorScheme } = useColorScheme();
  // A skin brings its own dark palette; Light and the accent wait untouched until it is off.
  const isDark = skin !== null || resolveIsDark(theme, colorScheme);
  return { look: skin ?? classicPack(isDark, accentPref), isDark, accentPref };
}

/** The pack the Signature pieces draw with: a character pack or the classic gym look. */
export function useLook(): SkinPack | null {
  return useDress().look;
}

/** Reactive theme hook. Re-renders the caller whenever the stored theme,
 *  accent, or OS color scheme changes. */
export function useTheme(): { colors: ThemeColors; isDark: boolean } {
  const { look, isDark, accentPref } = useDress();
  const colors = useMemo(
    () => (look ? colorsOf(look) : applyAccent(isDark ? DARK_COLORS : LIGHT_COLORS, accentPref, isDark)),
    [look, isDark, accentPref],
  );
  return { colors, isDark };
}

/** The accent hue as readable text/icon colour: same as the raw accent on dark, the
 *  deeper ink on light. Fills keep `colors.accent`. */
export function themeInk(colors: ThemeColors, hue: 'volt' | 'aqua' | 'ember'): string {
  return hue === 'volt' ? colors.olive : hue === 'aqua' ? colors.aquaInk : colors.emberInk;
}

/** Fill and text of a rating: easy = volt, right = aqua, hard = ember. */
export function ratingHue(colors: ThemeColors, hue: 'volt' | 'aqua' | 'ember'): { fill: string; ink: string } {
  const own = colors.rating?.[hue];
  return own ? { fill: own, ink: own } : { fill: colors.accent[hue], ink: themeInk(colors, hue) };
}

/** Imperative palette read for non-reactive call sites (selectors / one-shot
 *  helpers). Prefer `useTheme()` inside components so they re-tint on toggle. */
export function getThemeColors(theme: Theme, systemScheme?: 'light' | 'dark'): ThemeColors {
  return resolveIsDark(theme, systemScheme) ? DARK_COLORS : LIGHT_COLORS;
}

/** Sync NativeWind's runtime colorScheme to the stored theme. Mount ONCE at the
 *  app root so NativeWind `dark:` utilities + the StatusBar follow the store:
 *  'dark'/'light' force the scheme, 'auto' hands control back to the OS
 *  ('system'). Runs on every theme change so the Appearance toggle applies live. */
export function useThemeColorSchemeSync(): void {
  const theme = useSettingsStore((s) => s.theme);
  const { setColorScheme } = useColorScheme();
  useEffect(() => {
    // Non-fatal: NativeWind setColorScheme can throw on some web configs
    // (e.g. missing darkMode:'class'). The useTheme() palette still re-tints
    // from the store, so a sync failure must never white-screen boot.
    try {
      setColorScheme(theme === 'auto' ? 'system' : theme);
    } catch {
      /* ignore — store-driven palette remains authoritative */
    }
  }, [theme, setColorScheme]);
}
