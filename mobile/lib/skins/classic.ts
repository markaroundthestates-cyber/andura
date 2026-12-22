// The classic theme's own look ("Sala dimineata"): the empty gym in the morning light. It is
// drawn with the same Signature pieces as the character themes, but it exists in dark and in
// light and takes the accent picked in Settings. No characters, no private artwork.
// Behind classic_gym_look_v1; off = the plain Pulse look of before.
import type { ImageSourcePropType } from 'react-native';
import type { Accent } from '../../../src/react/stores/settingsStore';
import { isEnabled } from '../../../src/util/featureFlags.js';
import type { SkinPack, SkinPalette } from './types';

export type GymSceneName = 'bara' | 'gantere' | 'sala';

export const GYM_PICTURES: Record<GymSceneName, { dark: ImageSourcePropType; light: ImageSourcePropType }> = {
  bara: { dark: require('../../assets/gym/bara-dark.webp'), light: require('../../assets/gym/bara-light.webp') },
  gantere: { dark: require('../../assets/gym/gantere-dark.webp'), light: require('../../assets/gym/gantere-light.webp') },
  sala: { dark: require('../../assets/gym/sala-dark.webp'), light: require('../../assets/gym/sala-light.webp') },
};

/** Background colour over the picture: [place on the 2400 px scene, opacity]. 'open' shows the
 *  picture (Coach, rest, record); 'dense' keeps it to a tall header (the tabs, the workout);
 *  'list' to a title bar with its back arrow. The opacities are
 *  what the text needs to read at 4.5:1 on the real pictures (gymLook.test). */
export type GymVeil = 'open' | 'dense' | 'list';
export const GYM_VEIL: Record<GymVeil, { dark: readonly (readonly [number, number])[]; light: readonly (readonly [number, number])[] }> = {
  open: {
    dark: [[0, 0.58], [0.12, 0.54], [0.18, 0.05], [0.23, 0.1], [0.5, 0.62], [0.78, 0.97], [1, 1]],
    light: [[0, 0.35], [0.12, 0.1], [0.2, 0.2], [0.27, 0.5], [0.5, 0.8], [0.7, 0.95], [1, 1]],
  },
  dense: {
    dark: [[0, 0.58], [0.12, 0.58], [0.17, 0.74], [0.28, 0.8], [0.46, 1], [1, 1]],
    light: [[0, 0.5], [0.12, 0.5], [0.17, 0.9], [0.28, 0.94], [0.46, 1], [1, 1]],
  },
  list: {
    dark: [[0, 0.58], [0.08, 0.58], [0.12, 0.74], [0.28, 0.8], [0.46, 1], [1, 1]],
    light: [[0, 0.5], [0.08, 0.5], [0.12, 0.9], [0.28, 0.94], [0.46, 1], [1, 1]],
  },
};
/** Extra cover on the left, where the titles stand; it fades out at 70% of the width. */
export const GYM_SHIELD = 0.45;
export const GYM_SHIELD_END = 0.7;

const DARK: Omit<SkinPalette, 'accent' | 'accentText'> = {
  background: '#110f0f',
  surface: '#28201b',
  surface2: '#352a23',
  text: '#fafafa',
  textMuted: '#dfcfc1',
  line: '#8a7768',
  success: '#7fddb0',
  warning: '#ffe066',
  danger: '#ff8f7e',
};
const LIGHT: Omit<SkinPalette, 'accent' | 'accentText'> = {
  background: '#f8f3eb',
  surface: '#ffffff',
  surface2: '#f1e9de',
  text: '#131a24',
  textMuted: '#485463',
  line: '#85766a',
  success: '#1e7a4c',
  warning: '#7a5b00',
  danger: '#b3261e',
};

/** The picked accent in this look. 'volt' is what every untouched account has, so it is the
 *  look's own warm light; the other three keep their hue. */
export const GYM_ACCENT: Record<Accent, { dark: string; light: string }> = {
  volt: { dark: '#ffb56d', light: '#a6420d' },
  aqua: { dark: '#45c8da', light: '#0e6358' },
  ember: { dark: '#f5764a', light: '#9a5505' },
  violet: { dark: '#a98bff', light: '#6b47cc' },
};

/** Recovery glow on the body picture: it stays dark in both modes, so the glow stays bright. */
export const GYM_GLOW = { recovered: DARK.success, partial: DARK.warning, fatigued: DARK.danger } as const;

const NONE: readonly string[] = [];
const made = new Map<string, SkinPack>();

/** The classic look as a pack; null with the flag off. Same object for the same choice. */
export function classicPack(isDark: boolean, accent: Accent | undefined): SkinPack | null {
  if (!isEnabled('classic_gym_look_v1')) return null;
  const hue: Accent = accent && accent in GYM_ACCENT ? accent : 'volt';
  const id = `andura-${isDark ? 'dark' : 'light'}-${hue}`;
  const hit = made.get(id);
  if (hit) return hit;
  const palette: SkinPalette = {
    ...(isDark ? DARK : LIGHT),
    accent: GYM_ACCENT[hue][isDark ? 'dark' : 'light'],
    accentText: isDark ? DARK.background : LIGHT.surface,
  };
  const pack: SkinPack = {
    id,
    name: 'Andura',
    palette,
    images: {},
    layers: { home: NONE, rest: NONE, win: NONE, pr: NONE, avatar: NONE, emblem: NONE },
    decor: NONE,
    pr: { title: '', tracks: [] },
    signature: {
      accent: palette.accent,
      background: palette.background,
      surface: palette.surface,
      onAccent: palette.accentText,
      radius: 20,
      shape: 'gym',
      title: 'condensed',
    },
  };
  made.set(id, pack);
  return pack;
}
