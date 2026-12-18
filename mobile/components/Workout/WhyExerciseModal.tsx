// ══ WHY EXERCISE MODAL (RN port) — "why this exercise?" explainer ═════════
// RN twin of src/react/components/Workout/WhyExerciseModal.tsx.

import { View, Text, Pressable, Modal, StyleSheet } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { PressScale } from '../Press';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

interface WhyExerciseModalProps {
  whyText: string;
  exerciseName: string;
  onClose: () => void;
}

export function WhyExerciseModal({ whyText, exerciseName, onClose }: WhyExerciseModalProps): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID="why-modal-backdrop"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <Animated.View entering={reduced ? undefined : SlideInDown.duration(260)}>
          <View
            testID="why-modal"
            accessibilityViewIsModal
            accessibilityLabel={t('workout.whyAriaLabel')}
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
            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 12 }}>
              {t('workout.whyTitle', { exercise: exerciseName })}
            </Text>
            <Text testID="why-modal-text" style={{ fontSize: 14, color: colors.ink2, lineHeight: 22, marginBottom: 20 }}>
              {whyText}
            </Text>
            <PressScale
              testID="why-modal-dismiss"
              accessibilityRole="button"
              onPress={onClose}
              style={{ padding: 13, backgroundColor: colors.brick, borderRadius: 14, minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '600', color: colors.onAccent }}>
                {t('workout.whyDismiss')}
              </Text>
            </PressScale>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
