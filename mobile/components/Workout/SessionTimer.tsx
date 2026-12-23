// ══ SESSION TIMER (RN port) — Workout header chrome ═══════════════════════
// RN twin of src/react/components/Workout/SessionTimer.tsx. Frosted translucent
// glass header, 6px rounded progress track in user's dynamic accent, and
// Android-safe Modal bottom sheet (sibling backdrop Pressable — zero nested
// Pressable touch-swallowing on Cancel session!).

import { memo, useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Image } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import {
  X,
  MoreHorizontal,
  AlertCircle,
  SkipForward,
  Flag,
  ListPlus, Timer,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react-native';
import { SessionElapsed } from './SessionElapsed';
import { FinishTime } from './FinishTime';
import type { Finish } from '../../../src/react/routes/screens/antrenor/workout/useFinishTime';
import { PressScale } from '../Press';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useTheme } from '../../lib/theme';
import { Decor, SIGNATURE_FONTS, SIGNATURE_METRICS, useSignature } from '../signature';
import { t } from '../../../src/i18n/index.js';

interface SessionTimerProps {
  exerciseName: string;
  exIdx: number; // 0-indexed
  totalExercises: number;
  sessionStart: number | null;
  onExit: () => void;
  onPain?: () => void;
  onSkipExercise?: () => void;
  onFinishEarly?: () => void;
  onLeaveSoon?: (() => void) | undefined; // the row shows only when given (dp_time_left_v1)
  onLateSet?: (() => void) | undefined; // the row shows only when a set could have been forgotten
  /** Next to the clock; null = not known yet. */
  finish?: Finish | null;
  onToggleSound?: () => void;
  onCancelSession?: () => void;
  onMenuOpenChange?: (open: boolean) => void;
  soundOn?: boolean;
  workoutTitle?: string;
  setsDone?: number;
  setsTotal?: number;
  exerciseCount?: number; // 1-indexed
  exerciseTotal?: number;
}

interface MenuRowProps {
  icon: React.JSX.Element;
  title: string;
  desc: string;
  onPress: () => void;
  testID: string;
  danger?: boolean;
}

function MenuRow({ icon, title, desc, onPress, testID, danger }: MenuRowProps): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 13, borderRadius: 12 }}
    >
      {icon}
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: danger ? colors.brickDark : colors.ink }}>{title}</Text>
        <Text style={{ fontSize: 12, color: colors.ink2, marginTop: 1 }}>{desc}</Text>
      </View>
    </PressScale>
  );
}

function SessionTimerImpl({
  exerciseName,
  exIdx,
  totalExercises,
  sessionStart,
  onExit,
  onPain,
  onSkipExercise,
  onFinishEarly,
  onLeaveSoon,
  onLateSet,
  finish = null,
  onToggleSound,
  onCancelSession,
  onMenuOpenChange,
  soundOn = true,
  workoutTitle,
  setsDone,
  setsTotal,
  exerciseCount,
  exerciseTotal,
}: SessionTimerProps): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const iconHit = signed ? SIGNATURE_METRICS.minTouch : 44;
  const [menuOpen, setMenuOpen] = useState(false);

  function openMenu(): void {
    setMenuOpen(true);
    onMenuOpenChange?.(true);
  }

  function closeMenu(): void {
    setMenuOpen(false);
    onMenuOpenChange?.(false);
  }

  function handleAction(action?: () => void): void {
    closeMenu();
    if (action) {
      // Allow Android Modal window dismiss to start cleanly before route transitions.
      setTimeout(() => {
        action();
      }, 0);
    }
  }

  const centerLabel = workoutTitle && workoutTitle.trim().length > 0 ? workoutTitle : exerciseName;

  const showProgress = typeof setsTotal === 'number' && setsTotal > 0;
  const fillPct = showProgress
    ? Math.min(100, Math.max(0, Math.round(((setsDone ?? 0) / (setsTotal as number)) * 100)))
    : 0;

  const reduced = useReducedMotion();
  const fill = useSharedValue(fillPct);
  useEffect(() => {
    fill.value = reduced ? fillPct : withTiming(fillPct, { duration: 420, easing: Easing.out(Easing.cubic) });
  }, [fillPct, reduced, fill]);
  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value}%` }));

  // Gym look: the bar lies open over the picture, so its small text takes the full ink.
  const gym = sig.shape === 'gym';
  const chromeBg = gym ? 'transparent' : colors.surface.chrome;
  const barLine = gym ? 'transparent' : colors.line;
  const quiet = gym ? colors.ink : colors.ink2;

  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: chromeBg,
          borderBottomWidth: 1,
          borderBottomColor: barLine,
          paddingHorizontal: 16,
          paddingVertical: 12,
        }}
      >
        {signed && sig.emblem ? (
          <Decor testID="workout-crest" style={{ marginRight: 12 }}>
            <Image source={sig.emblem} style={{ width: 26, height: 26 }} resizeMode="contain" />
          </Decor>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            testID="workout-title"
            numberOfLines={1}
            style={
              signed
                ? { fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 13, letterSpacing: 2, textTransform: 'uppercase', color: sig.text }
                : { fontSize: 16, fontWeight: '600', color: colors.ink }
            }
          >
            {centerLabel}
          </Text>
          <Text testID="workout-progress" style={{ fontSize: 13, color: quiet, marginTop: 1 }}>
            {t('workoutHeader.exerciseProgress', { n: exIdx + 1, total: totalExercises })}{' '}
            <SessionElapsed startedAt={sessionStart} color={quiet} />
            <FinishTime finish={finish} />
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <PressScale
            testID="workout-exit-trigger"
            hitSlop={2}
            accessibilityRole="button"
            accessibilityLabel={t('workout.timer.exitAriaLabel')}
            onPress={onExit}
            style={{ padding: 10, minWidth: iconHit, minHeight: iconHit, alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={20} color={quiet} />
          </PressScale>
          <PressScale
            testID="workout-menu-trigger"
            hitSlop={2}
            accessibilityRole="button"
            accessibilityLabel={t('workout.timer.menuAriaLabel')}
            accessibilityState={{ expanded: menuOpen }}
            onPress={openMenu}
            style={{ padding: 10, minWidth: iconHit, minHeight: iconHit, alignItems: 'center', justifyContent: 'center' }}
          >
            <MoreHorizontal size={20} color={quiet} />
          </PressScale>
        </View>
      </View>

      {showProgress && (
        <View
          testID="workout-progress-bar"
          style={{
            paddingHorizontal: 20,
            paddingTop: 8,
            paddingBottom: 11,
            backgroundColor: chromeBg,
            borderBottomWidth: 1,
            borderBottomColor: barLine,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <Text testID="workout-progress-sets" className="uppercase" style={{ fontSize: 11, color: quiet, fontWeight: '500', letterSpacing: 0.4 }}>
              {(setsDone ?? 0) === 1 && (setsTotal as number) === 1
                ? t('workout.progress.setsLabel_one', { done: setsDone ?? 0, total: setsTotal as number })
                : t('workout.progress.setsLabel_other', { done: setsDone ?? 0, total: setsTotal as number })}
            </Text>
            <Text testID="workout-progress-ex" className="uppercase" style={{ fontSize: 11, color: quiet, fontWeight: '500', letterSpacing: 0.4 }}>
              {(() => {
                const done = exerciseCount ?? exIdx + 1;
                const total = exerciseTotal ?? totalExercises;
                return done === 1 && total === 1
                  ? t('workout.progress.exercisesLabel_one', { done, total })
                  : t('workout.progress.exercisesLabel_other', { done, total });
              })()}
            </Text>
          </View>
          <View style={{ height: 6, backgroundColor: colors.paper2, borderRadius: 999, overflow: 'hidden' }}>
            <Animated.View
              testID="workout-progress-fill"
              style={[{ height: '100%', borderRadius: 999, backgroundColor: colors.brick }, fillStyle]}
            />
          </View>
        </View>
      )}

      {menuOpen && (
        <OverlayModal onRequestClose={closeMenu}>
          <View style={{ flex: 1, justifyContent: 'flex-end' }}>
            <Pressable
              testID="workout-menu-backdrop"
              accessible={false}
              onPress={closeMenu}
              style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
            />
            <Animated.View>
              <View
                testID="workout-menu-sheet"
                accessibilityViewIsModal
                accessibilityLabel={t('workout.timer.menuAriaLabel')}
                style={{
                  backgroundColor: colors.surface.sheet,
                  borderTopLeftRadius: signed ? Math.max(sig.radius, 4) : 22,
                  borderTopRightRadius: signed ? Math.max(sig.radius, 4) : 22,
                  borderTopWidth: 1,
                  borderColor: signed ? sig.edge : colors.line,
                  paddingTop: 16,
                  paddingHorizontal: 16,
                  paddingBottom: 26,
                }}
              >
                <View
                  style={{
                    alignSelf: 'center',
                    width: 36,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: colors.lineStrong,
                    opacity: 0.45,
                    marginBottom: 12,
                  }}
                />
                <Text className="uppercase" style={{ fontSize: 11, fontWeight: '600', letterSpacing: 0.8, color: colors.ink3, marginBottom: 8, paddingHorizontal: 12 }}>
                  {t('workout.timer.menuHeading')}
                </Text>

                <MenuRow
                  testID="workout-menu-pain"
                  icon={<AlertCircle size={20} color={colors.ink} />}
                  title={t('workout.timer.actions.pain')}
                  desc={t('workout.timer.actions.painDesc')}
                  onPress={() => handleAction(onPain)}
                />
                <MenuRow
                  testID="workout-menu-skip"
                  icon={<SkipForward size={20} color={colors.ink} />}
                  title={t('workout.timer.actions.skip')}
                  desc={t('workout.timer.actions.skipDesc')}
                  onPress={() => handleAction(onSkipExercise)}
                />
                {onLateSet && (
                  <MenuRow
                    testID="workout-menu-late-set"
                    icon={<ListPlus size={20} color={colors.ink} />}
                    title={t('workout.timer.actions.lateSet')}
                    desc={t('workout.timer.actions.lateSetDesc')}
                    onPress={() => handleAction(onLateSet)}
                  />
                )}
                {onLeaveSoon && (
                  <MenuRow
                    testID="workout-menu-leave-soon"
                    icon={<Timer size={20} color={colors.ink} />}
                    title={t('workout.timer.actions.leaveSoon')}
                    desc={t('workout.timer.actions.leaveSoonDesc')}
                    onPress={() => handleAction(onLeaveSoon)}
                  />
                )}
                <MenuRow
                  testID="workout-menu-finish-early"
                  icon={<Flag size={20} color={colors.ink} />}
                  title={t('workout.timer.actions.finishEarly')}
                  desc={t('workout.timer.actions.finishEarlyDesc')}
                  onPress={() => handleAction(onFinishEarly)}
                />
                {onToggleSound && (
                  <MenuRow
                    testID="workout-menu-sound"
                    icon={soundOn ? <Volume2 size={20} color={colors.ink} /> : <VolumeX size={20} color={colors.ink} />}
                    title={soundOn ? t('workout.timer.actions.soundOn') : t('workout.timer.actions.soundOff')}
                    desc={t('workout.timer.actions.soundDesc')}
                    onPress={() => handleAction(onToggleSound)}
                  />
                )}
                <MenuRow
                  testID="workout-menu-cancel"
                  icon={<XCircle size={20} color={colors.brickDark} />}
                  title={t('workout.timer.actions.cancel')}
                  desc={t('workout.timer.actions.cancelDesc')}
                  onPress={() => handleAction(onCancelSession)}
                  danger
                />
              </View>
            </Animated.View>
          </View>
        </OverlayModal>
      )}
    </>
  );
}

export const SessionTimer = memo(SessionTimerImpl);
