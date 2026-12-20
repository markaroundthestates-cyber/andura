// A skin pack: colours, layered pictures and the motion of its record scene. The app only
// knows colours and slots; which character a pack shows is the pack's own business.
import type { ImageSourcePropType } from 'react-native';

export interface SkinPalette {
  background: string;
  surface: string;
  surface2: string;
  text: string;
  textMuted: string;
  line: string;
  accent: string;
  accentText: string;
  success: string;
  warning: string;
  danger: string;
}

/** Placed on a 1080x2400 scene; `pivot` is absolute in the same scene. */
export interface SkinImage {
  src: ImageSourcePropType;
  x: number;
  y: number;
  width: number;
  height: number;
  pivot?: readonly [number, number];
}

/** Where a layer starts from. Every track ends at the layer's own place in the pack. */
export interface SkinTrack {
  layer: string;
  delayMs: number;
  durationMs: number;
  from: { dx?: number; dy?: number; rotate?: number; scale?: number; opacity?: number };
  easing?: 'out' | 'inOut' | 'impact';
}

export type SkinSlot = 'home' | 'rest' | 'win' | 'pr';

/** The living clips of a pack, one per moment: full scenes (home, rest, ready, win) and
 *  header strips (preview, active, last, progress). */
export type LiveClip = 'home' | 'preview' | 'active' | 'last' | 'rest' | 'ready' | 'win' | 'progress';

export interface SkinPack {
  id: string;
  name: string;
  palette: SkinPalette;
  images: Record<string, SkinImage>;
  layers: Record<SkinSlot | 'avatar' | 'emblem', readonly string[]>;
  /** Effects around the character, left out in Lite. */
  decor: readonly string[];
  /** `video`: the record scene as a clip; the layers then serve Lite and reduced motion. */
  pr: { title: string; tracks: readonly SkinTrack[]; video?: number };
  /** The pack's living clips; a moment without one keeps its still picture. */
  live?: Partial<Record<LiveClip, number>>;
}

export const SCENE_W = 1080;
export const SCENE_H = 2400;
