// The record scene of a skin as a ready-made clip (no sound, plays once, stays on its last
// frame). Same contract as SkinScene: decorative, and any failure only means `onGone`.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import { SCENE_H, SCENE_W, type SkinPack } from '../../lib/skins/types';

interface SkinClipProps {
  pack: SkinPack;
  /** The clip started. */
  onShown: () => void;
  /** Give up when it has not started by then. */
  deadlineMs: number;
  onGone: () => void;
}

export function SkinClip({ pack, onShown, deadlineMs, onGone }: SkinClipProps): React.JSX.Element | null {
  const { width, height } = useWindowDimensions();
  const [state, setState] = useState<'loading' | 'on' | 'gone'>('loading');
  const done = useRef({ onShown, onGone });
  done.current = { onShown, onGone };
  const player = useVideoPlayer(pack.pr.video!, (p) => {
    p.loop = false;
    p.muted = true;
    // Music in the headphones keeps playing.
    p.audioMixingMode = 'mixWithOthers';
    p.play();
  });

  useEffect(() => {
    const settle = (next: 'on' | 'gone'): void => setState((s) => (s === 'loading' || next === 'gone' ? next : s));
    const id = setTimeout(() => setState((s) => (s === 'loading' ? 'gone' : s)), deadlineMs);
    const subs = [
      player.addListener('playingChange', ({ isPlaying }) => { if (isPlaying) settle('on'); }),
      player.addListener('statusChange', ({ status }) => { if (status === 'error') settle('gone'); }),
    ];
    if (player.playing) settle('on');
    return () => {
      clearTimeout(id);
      subs.forEach((s) => s.remove());
    };
  }, [player, deadlineMs]);

  useEffect(() => {
    if (state === 'on') done.current.onShown();
    if (state === 'gone') done.current.onGone();
  }, [state]);

  if (state === 'gone') return null;
  const scale = Math.max(width / SCENE_W, height / SCENE_H);
  return (
    <View testID="skin-clip" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <VideoView
        player={player}
        nativeControls={false}
        contentFit="cover"
        style={{ position: 'absolute', top: 0, left: (width - SCENE_W * scale) / 2, width: SCENE_W * scale, height: SCENE_H * scale }}
      />
      {/* The video surface is black until its first frame. */}
      {state === 'loading' && <View style={[StyleSheet.absoluteFill, { backgroundColor: pack.palette.background }]} />}
    </View>
  );
}
