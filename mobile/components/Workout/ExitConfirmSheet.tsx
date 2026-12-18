// ══ EXIT CONFIRM SHEET (RN port) — 4-option bottom sheet ══════════════════
// RN twin of src/react/components/Workout/ExitConfirmSheet.tsx. Uses sibling
// backdrop Pressable (never nested Pressable) so Android Modal touch responder
// delivers taps reliably on Continue / Pause / Finish Early / Discard.

import { View, Text, Pressable, Modal, StyleSheet } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { PressScale } from '../Press';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

export type ExitAction = 'continue' | 'pause' | 'discard' | 'finish-early';

interface ExitConfirmSheetProps {
  open: boolean;
  exIdx: number; // 0-indexed
  totalExercises: number;
  onChoose: (action: ExitAction) => void;
}

export function ExitConfirmSheet({
  open,
  exIdx,
  totalExercises,
  onChoose,
}: ExitConfirmSheetProps): React.JSX.Element | null {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  if (!open) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onChoose('continue')}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID="exit-sheet-backdrop"
          onPress={() => onChoose('continue')}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <Animated.View entering={reduced ? undefined : SlideInDown.duration(260)}>
          <View
            testID="exit-sheet"
            accessibilityViewIsModal
            style={{
              backgroundColor: isDark ? 'rgba(18, 22, 36, 0.96)' : colors.paper,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              borderTopWidth: 1,
              borderColor: colors.line,
              paddingTop: 18,
              paddingHorizontal: 24,
              paddingBottom: 28,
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
                marginBottom: 14,
              }}
            />
            <Text style={{ fontSize: 17, fontWeight: '700', color: colors.ink, marginBottom: 6 }}>
              {t('exitSheet.title')}
            </Text>
            <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 18 }}>
              {t('exitSheet.progressLine', { done: exIdx, total: totalExercises })}
            </Text>
            <PressScale
              testID="exit-continue"
              accessibilityRole="button"
              onPress={() => onChoose('continue')}
              style={{ paddingVertical: 13, backgroundColor: colors.brick, borderRadius: 14, marginBottom: 10 }}
            >
              <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '600', color: colors.onAccent }}>
                {t('exitSheet.continueCta')}
              </Text>
            </PressScale>
            <PressScale
              testID="exit-pause"
              accessibilityRole="button"
              onPress={() => onChoose('pause')}
              style={{
                paddingVertical: 13,
                backgroundColor: colors.paper2,
                borderWidth: 1,
                borderColor: colors.lineStrong,
                borderRadius: 14,
                marginBottom: 10,
              }}
            >
              <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '600', color: colors.ink }}>
                {t('exitSheet.pauseCta')}
              </Text>
            </PressScale>
            <PressScale
              testID="exit-finish-early"
              accessibilityRole="button"
              onPress={() => onChoose('finish-early')}
              style={{
                paddingVertical: 13,
                backgroundColor: colors.paper2,
                borderWidth: 1,
                borderColor: colors.lineStrong,
                borderRadius: 14,
                marginBottom: 10,
              }}
            >
              <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '600', color: colors.ink }}>
                {t('exitSheet.finishEarlyCta')}
              </Text>
            </PressScale>
            <PressScale
              testID="exit-discard"
              accessibilityRole="button"
              onPress={() => onChoose('discard')}
              style={{ paddingVertical: 10 }}
            >
              <Text style={{ textAlign: 'center', fontSize: 14, fontWeight: '600', color: colors.brickDark }}>
                {t('exitSheet.discardCta')}
              </Text>
            </PressScale>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
