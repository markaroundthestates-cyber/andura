// ══ PR FLASH (RN port) — mid-session PR celebration ═══════════════════════
// RN twin of src/react/components/Workout/PrFlash.tsx. A brief, transient,
// auto-dismissing full-bleed overlay fired the instant the engine detects a PR
// (parent mounts it keyed on the PR payload). Auto-dismisses after ~2.6s; a tap
// closes it early; a short haptic fires on mount (W3b no-op shim → expo-haptics
// at W-Final). ConfettiBurst supplies the spray. It NEVER traps focus / blocks
// the session permanently (it tears itself down). testIDs kept (pr-flash /
// pr-flash-detail). The web radial-gradient backdrop is approximated with an
// ember-tinted translucent fill (RN has no color-mix); glow via shadow.

import { useEffect, useState } from 'react';
import { View, Text, Pressable, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { Target, Trophy } from 'lucide-react-native';
import { ConfettiBurst } from '../ConfettiBurst';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';
import { useSkin } from '../../lib/skins/skinStore';
import { SkinScene, useClipPack } from '../skins/SkinScene';
import { SkinClip } from '../skins/SkinClip';
import { GymBurst } from '../skins/GymBurst';
import { GymScene, useGym } from '../skins/GymScene';
import { SCENE_H, SCENE_W } from '../../lib/skins/types';
import { haptic } from '../../lib/motion';
import { displayTitleStyle, useSignature } from '../signature';
import { t } from '../../../src/i18n/index.js';

/** Clips stay calm and dark from here down (scene units): the text goes there. */
const CLIP_TEXT_Y = 1488;

interface PrFlashProps {
  exercise: string;
  deltaKg: number;
  onClose: () => void;
  durationMs?: number;
  /** The record's kg: a record without a kg gain (reps / volume) names it instead of "+0 kg". */
  kg?: number;
  /**
   * 'pr' (default) = a real record over a valid history — confetti celebration.
   * 'calibration' = a level-set over a bad cold-start seed / massive manual jump:
   * NOT a record, so a calm "level set" reper (volt, no confetti) — web parity.
   */
  variant?: 'pr' | 'calibration';
}

export function PrFlash({ exercise, deltaKg, onClose, durationMs = 2600, kg, variant = 'pr' }: PrFlashProps): React.JSX.Element {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const isCalibration = variant === 'calibration';
  // A real record plays the skin's scene. The text never waits for it: until the pictures
  // are in (or if they miss the deadline) this is the usual flash in the skin's colours.
  const skin = useSkin();
  const sig = useSignature();
  const scene = skin && !isCalibration ? skin : null;
  // The classic gym look: the barbell with a short burst of light in place of the confetti.
  const gym = useGym() && !isCalibration;
  const clip = useClipPack();
  const [sceneOn, setSceneOn] = useState(false);
  // Confetti is 56 animated views: building them while the pictures arrive held the JS
  // thread past the deadline on a Galaxy A13, so they wait for a scene that will not come.
  const [sceneGone, setSceneGone] = useState(false);
  const tone = isCalibration ? colors.accent.volt : gym ? sig.accent : colors.accent.ember;
  useEffect(() => {
    haptic(isCalibration ? 18 : 40);
  }, [isCalibration]);
  // A clip counts from its first frame, so a slow start does not cut its end.
  const clipOn = sceneOn && clip !== null;
  // A clip's text stands in its final place from the start: it must not jump when the clip begins.
  const staged = sceneOn || (scene !== null && clip !== null && !sceneGone);
  const { width, height } = useWindowDimensions();
  const textTop = staged && clip ? CLIP_TEXT_Y * Math.max(width / SCENE_W, height / SCENE_H) : '62%';
  useEffect(() => {
    const tid = setTimeout(onClose, durationMs);
    return () => clearTimeout(tid);
  }, [onClose, durationMs, clipOn]);

  return (
    <Pressable
      testID="pr-flash"
      accessibilityRole="alert"
      accessibilityLabel={isCalibration ? t('workout.calibrationFlash.ariaLabel') : t('workout.prFlash.ariaLabel')}
      onPress={onClose}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 48,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 32,
        backgroundColor: withAlpha(colors.paper, 0.94),
      }}
    >
      {scene && clip && !sceneGone && <SkinClip pack={clip} deadlineMs={1200} onShown={() => setSceneOn(true)} onGone={() => { setSceneOn(false); setSceneGone(true); }} />}
      {scene && !clip && <SkinScene slot="pr" deadlineMs={500} onShown={() => setSceneOn(true)} onGone={() => setSceneGone(true)} />}
      {gym && <GymScene scene="bara" />}
      {gym && <GymBurst />}
      {!isCalibration && !gym && (!scene || sceneGone) && (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute' }}>
          <ConfettiBurst count={56} />
        </View>
      )}
      {/* Over a scene the text does not zoom in from nothing: it is simply there. */}
      <Animated.View testID="pr-flash-text" entering={scene ? undefined : reduced ? FadeIn.duration(200) : ZoomIn.duration(420)} style={staged ? { position: 'absolute', top: textTop, left: 24, right: 24, alignItems: 'center' } : { alignItems: 'center' }}>
        {!staged && <View
          style={{
            width: 96,
            height: 96,
            borderRadius: 48,
            alignItems: 'center',
            justifyContent: 'center',
            // Translucent fill: no Android elevation (it paints a dark frame).
            backgroundColor: gym ? colors.paper : withAlpha(tone, 0.16),
            borderWidth: 2,
            borderColor: gym ? tone : withAlpha(tone, 0.45),
            shadowColor: tone,
            shadowOpacity: 0.6,
            shadowRadius: 50,
          }}
        >
          {isCalibration ? <Target size={48} color={tone} /> : <Trophy size={48} color={tone} />}
        </View>}
        <Text
          className="font-display"
          style={
            sig.shape !== 'plain'
              ? [displayTitleStyle('name', sig.title, gym ? sig.text : tone), { marginTop: 16, textAlign: 'center' }]
              : { fontSize: 30, fontWeight: '700', color: tone, marginTop: 16 }
          }
        >
          {isCalibration ? t('workout.calibrationFlash.title') : t('workout.prFlash.title')}
        </Text>
        {staged && scene && (
          <Text className="font-display" style={{ fontSize: 15, fontWeight: '700', letterSpacing: 2.5, color: colors.ink2, marginTop: 4, textAlign: 'center' }}>
            {scene.pr.title}
          </Text>
        )}
        <Text testID="pr-flash-detail" style={{ fontSize: 16, color: colors.ink, marginTop: 8, textAlign: 'center' }}>
          {isCalibration
            ? t('workout.calibrationFlash.detail', { exercise })
            : deltaKg <= 0 && kg != null
              ? t('postSummary.prSummaryDetail', { exercise, kg })
              : t('workout.prFlash.detail', { exercise, deltaKg })}
        </Text>
      </Animated.View>
    </Pressable>
  );
}
