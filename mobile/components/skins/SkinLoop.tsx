// The living clips of the active skin. One player per clip on screen, and only while it is
// seen: the app shell mounts the current screen only (a Slot), so leaving a screen releases its
// player, and with the app away the clip is gone too. Nothing decodes out of sight. Decorative, like SkinScene: any failure leaves the still.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Keyboard, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useSkin, useSkinStore } from '../../lib/skins/skinStore';
import type { LiveClip } from '../../lib/skins/types';

/** The pack's clip for this moment, when it may play: not in Lite, not with reduced motion. */
export function useLiveClip(kind: LiveClip): number | null {
  const pack = useSkin();
  const lite = useSkinStore((s) => s.mode) === 'lite';
  const reduced = useReducedMotion();
  return lite || reduced ? null : pack?.live?.[kind] ?? null;
}

/** The app is in front (the screen off or another app on top: no clip). */
export function useSeen(): boolean {
  const [front, setFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setFront(s === 'active'));
    return () => sub.remove();
  }, []);
  return front;
}

interface SkinLoopProps {
  source: number;
  style: StyleProp<ViewStyle>;
  /** The first frame is on screen. */
  onShown?: () => void;
  /** The clip failed; it is gone and the still must show. */
  onGone?: () => void;
}

export function SkinLoop({ source, style, onShown, onGone }: SkinLoopProps): React.JSX.Element | null {
  const [gone, setGone] = useState(false);
  const shown = useRef(onShown);
  shown.current = onShown;
  const cbs = useRef({ onGone });
  cbs.current = { onGone };
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.muted = true;
    // Music in the headphones keeps playing.
    p.audioMixingMode = 'mixWithOthers';
    p.play();
  });
  useEffect(() => {
    const subs = [
      player.addListener('playingChange', ({ isPlaying }) => { if (isPlaying) shown.current?.(); }),
      player.addListener('statusChange', ({ status }) => { if (status === 'error') { setGone(true); cbs.current.onGone?.(); } }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player]);
  if (gone) return null;
  return <VideoView testID="skin-loop" player={player} nativeControls={false} contentFit="cover" pointerEvents="none" style={style} />;
}

const STRIP: Record<'preview' | 'progress', number> = { preview: 720 / 360, progress: 720 / 300 };

interface SkinStripProps {
  kind: keyof typeof STRIP;
  /** Horizontal padding of the screen, so the strip reaches both edges. */
  bleed: number;
  /** Space above the header that belongs to the strip too (the screen's top padding). */
  lead?: number;
  children: ReactNode;
}

/** A header over the skin's strip: the character stands on the right, the real text on the left.
 *  The same views with or without a clip, so nothing below remounts when it comes and goes. */
export function SkinStrip({ kind, bleed, lead = 0, children }: SkinStripProps): React.JSX.Element {
  const clip = useLiveClip(kind);
  const seen = useSeen();
  const { width } = useWindowDimensions();
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  const h = width / STRIP[kind];
  return (
    <View testID={clip ? `skin-strip-${kind}` : undefined} style={clip ? { minHeight: h - lead, marginHorizontal: -bleed, paddingHorizontal: bleed, justifyContent: 'center' } : undefined}>
      {clip && (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: -lead, left: 0, width, height: h }}>
          {seen && !keyboard && <SkinLoop key={kind} source={clip} style={StyleSheet.absoluteFill} />}
        </View>
      )}
      {children}
    </View>
  );
}
