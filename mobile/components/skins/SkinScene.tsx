// Draws one place of the active skin: the pack's layers, in order, on its 1080x2400 scene.
// It knows slots, never characters. Purely decorative: no touches, hidden from screen
// readers, and any failure leaves nothing on screen instead of breaking what is above it.
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useSkin, useSkinStore } from '../../lib/skins/skinStore';
import { SCENE_H, SCENE_W, type LiveClip, type SkinImage, type SkinPack, type SkinSlot, type SkinTrack } from '../../lib/skins/types';
import { SkinLoop, useLiveClip, useSeen } from './SkinLoop';
import { withAlpha } from '../../lib/tokens';

// A picture that failed once stays off until the app restarts.
const broken = new Set<string>();

/** How far the character moves up from the centre of the scene, so that content fits below. */
const LIFT: Record<SkinSlot, number> = { home: 230, rest: 340, win: 500, pr: 0 };
/** Background colour over the scene so that text in front stays readable: at the header,
 *  over the face, mid screen, bottom. */
const VEIL_AT = [0, 0.18, 0.5, 1] as const;
const VEIL: Record<SkinSlot, readonly [number, number, number, number] | null> = {
  home: [0.55, 0.08, 0.35, 0.88],
  rest: [0.6, 0.12, 0.4, 0.8],
  win: [0.05, 0.05, 0.4, 0.88],
  pr: null,
};

class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

function ease(kind: SkinTrack['easing'], p: number): number {
  'worklet';
  if (kind === 'impact') return p * p * p;
  if (kind === 'inOut') return p * p * (3 - 2 * p);
  return 1 - (1 - p) * (1 - p) * (1 - p);
}

interface LayerProps {
  img: SkinImage;
  track: SkinTrack | undefined;
  clock: SharedValue<number>;
  scale: number;
  lift: number;
  onLoad: () => void;
  onError: () => void;
}

function Layer({ img, track, clock, scale, lift, onLoad, onError }: LayerProps): React.JSX.Element {
  const px = img.pivot ? (img.pivot[0] - img.x - img.width / 2) * scale : 0;
  const py = img.pivot ? (img.pivot[1] - img.y - img.height / 2) * scale : 0;
  const moving = useAnimatedStyle(() => {
    if (!track) return {};
    const raw = (clock.value - track.delayMs) / track.durationMs;
    const p = ease(track.easing, Math.min(1, Math.max(0, raw)));
    const back = 1 - p;
    const f = track.from;
    return {
      // The picture is solid before its move ends, so pieces do not look like ghosts.
      opacity: 1 - (1 - (f.opacity ?? 1)) * (1 - Math.min(1, Math.max(0, raw * 2))),
      transform: [
        { translateX: (f.dx ?? 0) * scale * back + px },
        { translateY: (f.dy ?? 0) * scale * back + py },
        { rotate: `${(f.rotate ?? 0) * back}deg` },
        { scale: 1 + ((f.scale ?? 1) - 1) * back },
        { translateX: -px },
        { translateY: -py },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: img.x * scale,
          top: (img.y - lift) * scale,
          width: img.width * scale,
          height: img.height * scale,
        },
        moving,
      ]}
    >
      <Image source={img.src} fadeDuration={0} resizeMode="stretch" style={{ width: '100%', height: '100%' }} onLoad={onLoad} onError={onError} />
    </Animated.View>
  );
}

/** The layer that floats on the home scene. */
const FLOATING = 'particles';
/** Time to rise by the picture's own height. */
const FLOAT_MS = 40_000;

/** Two copies one above the other rise by one height and start over: no visible jump. */
function Floating({ img, scale, lift, onLoad, onError }: Omit<LayerProps, 'track' | 'clock'>): React.JSX.Element {
  const h = img.height * scale;
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: FLOAT_MS, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(t);
  }, [t]);
  const rising = useAnimatedStyle(() => ({ transform: [{ translateY: -h * t.value }] }));
  const size = { width: img.width * scale, height: h };
  return (
    <Animated.View testID="skin-floating" style={[{ position: 'absolute', left: img.x * scale, top: (img.y - lift) * scale, width: size.width, height: h * 2 }, rising]}>
      <Image source={img.src} fadeDuration={0} resizeMode="stretch" style={size} onLoad={onLoad} onError={onError} />
      <Image source={img.src} fadeDuration={0} resizeMode="stretch" style={size} />
    </Animated.View>
  );
}

/** The pack's record scene plays as a clip here: not in Lite, not with reduced motion. */
export function useClipPack(): SkinPack | null {
  const pack = useSkin();
  const lite = useSkinStore((s) => s.mode) === 'lite';
  const reduced = useReducedMotion();
  return pack?.pr.video && !lite && !reduced ? pack : null;
}

/** Empty room at the top of a screen, so the character's face is not behind the first card. */
export function SkinWindow({ height }: { height: number }): React.JSX.Element | null {
  return useSkin() ? <View style={{ height }} /> : null;
}

interface SkinSceneProps {
  slot: SkinSlot;
  /** The scene is on screen (pictures loaded). */
  onShown?: () => void;
  /** Give up when the pictures are not ready by then. */
  deadlineMs?: number;
  /** No scene after all: too late, or a picture failed. */
  onGone?: () => void;
  /** Seconds left of the rest: its last ones bring the character back to alert. */
  restLeft?: number;
  /** Something else plays over the scene (a record): its clip stops. */
  still?: boolean;
}

/** The last seconds of a rest, played by the ready clip in step with the timer. */
const READY_S = 10;

function liveKind(slot: SkinSlot, pack: SkinPack, restLeft: number | undefined): LiveClip | null {
  if (slot === 'home' || slot === 'win') return slot;
  if (slot !== 'rest') return null;
  return restLeft !== undefined && restLeft <= READY_S && pack.live?.ready ? 'ready' : 'rest';
}

function Scene({ pack, slot, onShown, deadlineMs, onGone, restLeft, still }: SkinSceneProps & { pack: SkinPack }): React.JSX.Element | null {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const lite = useSkinStore((s) => s.mode) === 'lite';
  const key = `${pack.id}:${slot}`;
  const [gone, setGone] = useState(broken.has(key));
  const [shown, setShown] = useState(false);
  const loaded = useRef(new Set<string>());
  const clock = useSharedValue(0);
  const fade = useSharedValue(0);

  const names = pack.layers[slot].filter((n) => !lite || !pack.decor.includes(n));
  const tracks = slot === 'pr' && !lite && !reduced ? pack.pr.tracks : [];
  const total = tracks.reduce((m, tr) => Math.max(m, tr.delayMs + tr.durationMs), 0);

  useEffect(() => {
    if (!deadlineMs || shown) return undefined;
    const id = setTimeout(() => setGone(true), deadlineMs);
    return () => clearTimeout(id);
  }, [deadlineMs, shown]);

  useEffect(() => {
    if (!shown) return undefined;
    fade.value = withTiming(1, { duration: 220 });
    if (total > 0) clock.value = withTiming(total, { duration: total, easing: Easing.linear });
    onShown?.();
    return () => {
      cancelAnimation(clock);
      cancelAnimation(fade);
    };
    // Runs once, when the pictures are in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  useEffect(() => {
    if (gone) onGone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  const kind = liveKind(slot, pack, restLeft);
  const source = useLiveClip(kind ?? 'home');
  const seen = useSeen();
  // Which clip has shown a frame: a new clip (ready after rest, back from the background,
  // after a record) keeps the stills until its own first frame, and a failed one gives them back.
  const [liveFor, setLiveFor] = useState<LiveClip | null>(null);
  const clip = kind && source && seen && !still ? source : null;
  useEffect(() => {
    if (!clip) setLiveFor(null);
  }, [clip]);

  const appear = useAnimatedStyle(() => ({ opacity: fade.value }));
  if (gone) return null;

  const onLoad = (name: string) => (): void => {
    loaded.current.add(name);
    if (names.every((n) => loaded.current.has(n))) setShown(true);
  };
  const onError = (): void => {
    broken.add(key);
    setGone(true);
  };
  const scale = Math.max(width / SCENE_W, height / SCENE_H);
  const veil = VEIL[slot];

  return (
    <View
      testID={`skin-scene-${slot}`}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
    >
      <Animated.View style={[{ position: 'absolute', top: 0, left: (width - SCENE_W * scale) / 2, width: SCENE_W * scale, height: SCENE_H * scale }, appear]}>
        {clip && (
          <SkinLoop
            key={kind}
            source={clip}
            once={kind === 'ready'}
            at={kind === 'ready' ? Math.max(0, READY_S - (restLeft ?? READY_S)) : undefined}
            style={StyleSheet.absoluteFill}
            onShown={() => setLiveFor(kind)}
            onGone={() => setLiveFor(null)}
          />
        )}
        {/* The stills wait over the clip until its first frame; a clip has its own particles. */}
        <View testID="skin-stills" style={[StyleSheet.absoluteFill, { opacity: clip && liveFor === kind ? 0 : 1 }]}>
        {names.map((n) => (slot === 'home' && n === FLOATING && !reduced && !clip ? (
          <Floating key={n} img={pack.images[n]!} scale={scale} lift={LIFT[slot]} onLoad={onLoad(n)} onError={onError} />
        ) : (
          <Layer
            key={n}
            img={pack.images[n]!}
            track={tracks.find((tr) => tr.layer === n)}
            clock={clock}
            scale={scale}
            lift={n === 'background' ? 0 : LIFT[slot]}
            onLoad={onLoad(n)}
            onError={onError}
          />
        )))}
        </View>
      </Animated.View>
      {veil && shown && (
        <LinearGradient
          colors={veil.map((a) => withAlpha(pack.palette.background, a)) as [string, string, string, string]}
          locations={VEIL_AT}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

export function SkinScene(props: SkinSceneProps): React.JSX.Element | null {
  const pack = useSkin();
  if (!pack) return null;
  return (
    <Quiet key={pack.id}>
      <Scene {...props} pack={pack} />
    </Quiet>
  );
}

/** Decodes a place's pictures ahead of time, unseen and at the size the scene draws them, so
 *  that they are in the image cache when it opens: nine at once miss the record's deadline
 *  on a slow phone (Galaxy A13, 2026-12-20). */
export function SkinWarm({ slot }: { slot: SkinSlot }): React.JSX.Element | null {
  const pack = useSkin();
  const lite = useSkinStore((s) => s.mode) === 'lite';
  const { width, height } = useWindowDimensions();
  const clip = useClipPack();
  if (!pack || broken.has(`${pack.id}:${slot}`) || (slot === 'pr' && clip)) return null;
  const scale = Math.max(width / SCENE_W, height / SCENE_H);
  return (
    <View testID={`skin-warm-${slot}`} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { opacity: 0, overflow: 'hidden' }]}>
      {pack.layers[slot].filter((n) => !lite || !pack.decor.includes(n)).map((n) => {
        const img = pack.images[n]!;
        return <Image key={n} source={img.src} fadeDuration={0} resizeMode="stretch" style={{ position: 'absolute', width: img.width * scale, height: img.height * scale }} />;
      })}
    </View>
  );
}

/** Tests only. */
export function _forgetBrokenScenes(): void {
  broken.clear();
}
