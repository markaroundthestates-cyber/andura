// ══ MISSING EQUIPMENT CONFIRM SHEET (RN port) ═══════════════════════════════
// RN twin of src/react/components/Workout/MissingEquipmentConfirmSheet.tsx.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import Animated from 'react-native-reanimated';
import { PackageX } from 'lucide-react-native';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import { t } from '../../../src/i18n/index.js';

interface MissingEquipmentConfirmSheetProps {
  open: boolean;
  exerciseName: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: 'missing' | 'refusal';
}

const VARIANT_KEYS = {
  missing: {
    title: 'workout.missingConfirm.title',
    body: 'workout.missingConfirm.body',
    confirmCta: 'workout.missingConfirm.confirmCta',
    cancelCta: 'workout.missingConfirm.cancelCta',
    testBackdrop: 'missing-confirm-backdrop',
    testSheet: 'missing-confirm-sheet',
    testYes: 'missing-confirm-yes',
    testCancel: 'missing-confirm-cancel',
  },
  refusal: {
    title: 'workout.refusalPermanent.title',
    body: 'workout.refusalPermanent.body',
    confirmCta: 'workout.refusalPermanent.confirmCta',
    cancelCta: 'workout.refusalPermanent.cancelCta',
    testBackdrop: 'refusal-permanent-backdrop',
    testSheet: 'refusal-permanent-sheet',
    testYes: 'refusal-permanent-yes',
    testCancel: 'refusal-permanent-cancel',
  },
} as const;

export function MissingEquipmentConfirmSheet({
  open,
  exerciseName,
  onConfirm,
  onCancel,
  variant = 'missing',
}: MissingEquipmentConfirmSheetProps): React.JSX.Element | null {
  const { colors, isDark } = useTheme();
  const shapes = useSignatureShapes();
  if (!open) return null;
  const k = VARIANT_KEYS[variant];

  return (
    <OverlayModal onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID={k.testBackdrop}
          accessible={false}
          onPress={onCancel}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <Animated.View>
          <View
            testID={k.testSheet}
            accessibilityViewIsModal
            style={{
              backgroundColor: colors.surface.sheet,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              borderTopWidth: 1,
              borderColor: colors.line,
              ...shapes.sheet,
              paddingTop: 18,
              paddingHorizontal: 24,
              paddingBottom: 28,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <PackageX size={20} color={colors.brick} />
              <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink }}>
                {t(k.title)}
              </Text>
            </View>
            <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 20, marginBottom: 18 }}>
              {t(k.body, { name: exerciseName })}
            </Text>
            <PressScale
              testID={k.testYes}
              accessibilityRole="button"
              onPress={onConfirm}
              style={{
                paddingVertical: 13,
                borderRadius: 14,
                backgroundColor: colors.brick,
                alignItems: 'center',
                marginBottom: 10,
                ...shapes.button,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>
                {t(k.confirmCta)}
              </Text>
            </PressScale>
            <PressScale
              testID={k.testCancel}
              hitSlop={{ top: 4, bottom: 4 }}
              accessibilityRole="button"
              onPress={onCancel}
              style={{ paddingVertical: 10, alignItems: 'center', ...shapes.button }}
            >
              <Text style={{ fontSize: 14, color: colors.ink2 }}>{t(k.cancelCta)}</Text>
            </PressScale>
          </View>
        </Animated.View>
      </View>
    </OverlayModal>
  );
}
