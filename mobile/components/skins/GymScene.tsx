// The empty gym behind the classic look (lib/skins/classic). One still picture with the page
// colour laid over it so the text in front reads. Decorative; nothing on the other themes.
import { useState } from 'react';
import { Animated as RNAnimated, Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { useSignature } from '../../lib/skins/signature';
import { useSkinStore } from '../../lib/skins/skinStore';
import { GYM_PICTURES, GYM_SHIELD, GYM_SHIELD_END, GYM_VEIL, type GymSceneName, type GymVeil } from '../../lib/skins/classic';
import { SCENE_H, SCENE_W } from '../../lib/skins/types';
import { useReducedMotion } from '../../lib/useReducedMotion';

/** The classic look is on. */
export function useGym(): boolean {
  return useSignature().shape === 'gym';
}

/** Lite and reduced motion: straight to the final frame. */
export function useStill(): boolean {
  const reduced = useReducedMotion();
  return useSkinStore((s) => s.mode) === 'lite' || reduced;
}

/** How far Coach is scrolled: the page colour closes over the barbell as its text moves up onto it. */
export const gymScroll = new RNAnimated.Value(0);
export const GYM_SCROLL_COVER = { end: 110, opacity: 0.9 } as const;
const scrollCover = gymScroll.interpolate({ inputRange: [0, GYM_SCROLL_COVER.end], outputRange: [0, GYM_SCROLL_COVER.opacity], extrapolate: 'clamp' });

export function GymScene({ scene, veil = 'open', scrolls = false }: { scene: GymSceneName; veil?: GymVeil; scrolls?: boolean }): React.JSX.Element | null {
  const gym = useGym();
  const still = useStill();
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  if (!gym || failed) return null;
  const mode = isDark ? 'dark' : 'light';
  const scale = Math.max(width / SCENE_W, height / SCENE_H);
  const stops = GYM_VEIL[veil][mode];
  return (
    <View
      testID={`gym-scene-${scene}`}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: colors.paper }]}
    >
      <Animated.View
        key={`${scene}-${mode}`}
        entering={still ? undefined : FadeIn.duration(250)}
        style={{ position: 'absolute', top: 0, left: (width - SCENE_W * scale) / 2, width: SCENE_W * scale, height: SCENE_H * scale }}
      >
        <Image testID="gym-picture" source={GYM_PICTURES[scene][mode]} fadeDuration={0} resizeMode="stretch" style={{ width: '100%', height: '100%' }} onError={() => setFailed(true)} />
        <LinearGradient
          colors={stops.map(([, a]) => withAlpha(colors.paper, a)) as [string, string, ...string[]]}
          locations={stops.map(([at]) => at) as [number, number, ...number[]]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <LinearGradient
        colors={[withAlpha(colors.paper, GYM_SHIELD), withAlpha(colors.paper, 0)]}
        start={{ x: 0, y: 0 }}
        end={{ x: GYM_SHIELD_END, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      {scrolls && <RNAnimated.View testID="gym-scroll-cover" style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper, opacity: scrollCover }]} />}
    </View>
  );
}

/** Screens whose header is tall: the picture stays to the end of it. */
const TALL_HEADER = new Set(['/app/progres', '/app/istoric', '/app/cont', '/app/antrenor/workout', '/app/antrenor/post-summary']);

/** What stands behind each app screen: the barbell on Coach, the dumbbells on the workout and
 *  History, the wide gym elsewhere. */
export function GymBackdrop({ pathname }: { pathname: string }): React.JSX.Element | null {
  if (pathname === '/app/antrenor') return <GymScene key="bara" scene="bara" scrolls />;
  const dumbbells = pathname.startsWith('/app/istoric') || pathname.startsWith('/app/antrenor/workout');
  return <GymScene key={dumbbells ? 'gantere' : 'sala'} scene={dumbbells ? 'gantere' : 'sala'} veil={TALL_HEADER.has(pathname) ? 'dense' : 'list'} />;
}
