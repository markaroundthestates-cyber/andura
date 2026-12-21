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
  /** Plays once and stays on its last frame. */
  once?: boolean;
  /** Where to start, in seconds (a clip following a timer). */
  at?: number;
  style: StyleProp<ViewStyle>;
  /** The first frame is on screen. */
  onShown?: () => void;
  /** The clip failed; it is gone and the still must show. */
  onGone?: () => void;
  /** A once clip reached its end, at this many seconds. */
  onEnd?: (at: number) => void;
}

export function SkinLoop({ source, once = false, at, style, onShown, onGone, onEnd }: SkinLoopProps): React.JSX.Element | null {
  const [gone, setGone] = useState(false);
  const shown = useRef(onShown);
  shown.current = onShown;
  const cbs = useRef({ onGone, onEnd });
  cbs.current = { onGone, onEnd };
  const player = useVideoPlayer(source, (p) => {
    p.loop = !once;
    p.muted = true;
    // Music in the headphones keeps playing.
    p.audioMixingMode = 'mixWithOthers';
    if (at) p.currentTime = at;
    p.play();
  });
  useEffect(() => {
    const subs = [
      player.addListener('playingChange', ({ isPlaying }) => { if (isPlaying) shown.current?.(); }),
      player.addListener('statusChange', ({ status }) => { if (status === 'error') { setGone(true); cbs.current.onGone?.(); } }),
      player.addListener('playToEnd', () => { if (once) cbs.current.onEnd?.(player.duration); }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player, once]);
  if (gone) return null;
  return <VideoView testID="skin-loop" player={player} nativeControls={false} contentFit="cover" pointerEvents="none" style={style} />;
}

const STRIP: Record<'preview' | 'active' | 'last' | 'progress', number> = { preview: 720 / 360, active: 720 / 288, last: 720 / 288, progress: 720 / 300 };

interface SkinStripProps {
  kind: keyof typeof STRIP;
  /** Plays once and stays on its last frame. */
  once?: boolean;
  /** Off while something else plays (a record). */
  off?: boolean;
  /** Horizontal padding of the screen, so the strip reaches both edges. */
  bleed: number;
  /** Space above the header that belongs to the strip too (the screen's top padding). */
  lead?: number;
  /** Makes the header at least as tall as the strip; off, the strip only lies behind it. */
  reserve?: boolean;
  children: ReactNode;
}

/** A header over the skin's strip: the character stands on the right, the real text on the left.
 *  The same views with or without a clip, so nothing below remounts when it comes and goes. */
export function SkinStrip({ kind, once, off, bleed, lead = 0, reserve = true, children }: SkinStripProps): React.JSX.Element {
  const clip = useLiveClip(kind);
  const seen = useSeen();
  const { width } = useWindowDimensions();
  const [keyboard, setKeyboard] = useState(false);
  // A once clip that has played comes back on its last frame (keyboard, a record), not from the start.
  const [endAt, setEndAt] = useState<number | null>(null);
  useEffect(() => setEndAt(null), [kind]);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  const h = width / STRIP[kind];
  return (
    <View testID={clip ? `skin-strip-${kind}` : undefined} style={clip ? { minHeight: reserve ? h - lead : undefined, marginHorizontal: -bleed, paddingHorizontal: bleed, justifyContent: 'center' } : undefined}>
      {clip && (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: -lead, left: 0, width, height: h }}>
          {seen && !off && !keyboard && <SkinLoop key={kind} source={clip} once={once} at={endAt ?? undefined} onEnd={(d) => setEndAt(Math.max(0, d - 0.05))} style={StyleSheet.absoluteFill} />}
        </View>
      )}
      {children}
    </View>
  );
}
