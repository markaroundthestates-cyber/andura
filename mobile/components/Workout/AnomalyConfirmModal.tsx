// ══ ANOMALY CONFIRM MODAL (RN port) — fat-finger / outlier confirm ══════════
// RN twin of src/react/components/Workout/AnomalyConfirmModal.tsx.

import { Text, View } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import { AlertTriangle } from 'lucide-react-native';
import type { SanityResult } from '../../../src/engine/dp/anomalyGuard.js';
import { PulseCard } from '../pulse/PulseCard';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import { t } from '../../../src/i18n/index.js';

interface AnomalyConfirmModalProps {
  open: boolean;
  result: SanityResult | null;
  value: number;
  onConfirm: () => void;
  onFix: (suggested: number | null) => void;
}

export function AnomalyConfirmModal({
  open,
  result,
  value,
  onConfirm,
  onFix,
}: AnomalyConfirmModalProps): React.JSX.Element | null {
  const { colors } = useTheme();
  const shapes = useSignatureShapes();
  if (!open || !result) return null;

  const isReps = result.field === 'reps';
  const body = isReps
    ? t('anomalyGuard.reps', { value })
    : t('anomalyGuard.weight', { value, plausible: result.plausible ?? 0 });
  const suggested = result.suggested;
  const fixLabel =
    suggested != null
      ? t('anomalyGuard.fixCta', { suggested })
      : t('anomalyGuard.fixGenericCta');

  return (
    <OverlayModal>
      <View
        testID="anomaly-confirm-backdrop"
        style={{
          flex: 1,
          backgroundColor: 'rgba(5, 7, 14, 0.78)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <PulseCard
          glow="ember"
          testID="anomaly-confirm-modal"
          style={{ width: '100%', maxWidth: 448, padding: 24 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <AlertTriangle size={24} color={colors.brick} />
            <Text
              testID="anomaly-confirm-title"
              style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink }}
            >
              {t('anomalyGuard.title')}
            </Text>
          </View>
          <Text testID="anomaly-confirm-body" style={{ fontSize: 14, color: colors.ink2, marginBottom: 18 }}>
            {body}
          </Text>
          <PressScale
            testID="anomaly-confirm-fix"
            accessibilityRole="button"
            onPress={() => onFix(suggested)}
            style={{
              paddingVertical: 13,
              borderRadius: 14,
              backgroundColor: colors.brick,
              alignItems: 'center',
              marginBottom: 10,
              ...shapes.button,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>{fixLabel}</Text>
          </PressScale>
          <PressScale
            testID="anomaly-confirm-confirm"
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="button"
            onPress={onConfirm}
            style={{ paddingVertical: 8, alignItems: 'center', ...shapes.button }}
          >
            <Text style={{ fontSize: 14, color: colors.brick }}>{t('anomalyGuard.confirmCta')}</Text>
          </PressScale>
        </PulseCard>
      </View>
    </OverlayModal>
  );
}
