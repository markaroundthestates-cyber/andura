// ══ FINISH EARLY CONFIRM (RN port) — drill-down screen ════════════════════
// RN twin of src/react/routes/screens/antrenor/FinishEarlyConfirm.tsx.
// Destructive drill-down: Confirm → route to post-rpe (partial summary built
// from the sets logged so far — NO progress lost). Cancel → back to /workout.
// testIDs kept (finish-early-confirm / -back / -accept / -cancel).

import { View, Text } from 'react-native';
import { router } from 'expo-router';
import { Flag } from 'lucide-react-native';
import { gotoPath } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { useTheme } from '../../../lib/theme';
import { DisplayTitle, SignatureButton, useSignature } from '../../../components/signature';
import { t } from '../../../../src/i18n/index.js';

export default function FinishEarlyConfirm(): React.JSX.Element {
  const { colors } = useTheme();
  const signed = useSignature().shape !== 'plain';
  function handleConfirm(): void {
    // Carry the explicit finish-early intent: PostRpe must not gate the partial
    // save behind the "log another today?" re-confirm (web parity).
    router.push({ pathname: gotoPath('post-rpe'), params: { finishEarly: '1' } } as never);
  }

  function handleCancel(): void {
    router.push(gotoPath('workout') as never);
  }

  return (
    <View testID="finish-early-confirm" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader title={t('confirm.finishEarly.title')} onBack={handleCancel} testIdBack="finish-early-confirm-back" />

      <View style={{ flex: 1, paddingTop: 8, paddingHorizontal: 24, paddingBottom: 24, alignItems: 'center' }}>
        <PulseCard style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
          <Flag size={28} color={colors.ink} />
        </PulseCard>
        {signed ? (
          <DisplayTitle size="name" style={{ marginBottom: 12, textAlign: 'center' }}>
            {t('confirm.finishEarly.heading')}
          </DisplayTitle>
        ) : (
          <Text style={{ fontSize: 24, fontWeight: '600', color: colors.ink, marginBottom: 12, textAlign: 'center' }}>{t('confirm.finishEarly.heading')}</Text>
        )}
        <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 22, marginBottom: 8, textAlign: 'center', maxWidth: 360 }}>
          {t('confirm.finishEarly.body1')}
        </Text>
        <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 22, marginBottom: 8, textAlign: 'center', maxWidth: 360 }}>
          {t('confirm.finishEarly.body2')}
        </Text>

        <View style={{ width: '100%', maxWidth: 360, marginTop: 32, gap: 12 }}>
          {signed ? (
            <>
              <SignatureButton testID="finish-early-confirm-accept" label={t('confirm.finishEarly.acceptCta')} onPress={handleConfirm} />
              <SignatureButton
                testID="finish-early-confirm-cancel"
                variant="secondary"
                label={t('confirm.finishEarly.cancelCta')}
                onPress={handleCancel}
              />
            </>
          ) : (
            <>
              <PressScale
                testID="finish-early-confirm-accept"
                accessibilityRole="button"
                onPress={handleConfirm}
                style={{ paddingVertical: 16, backgroundColor: colors.brick, borderRadius: 14 }}
              >
                <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '600', color: colors.onBrick }}>{t('confirm.finishEarly.acceptCta')}</Text>
              </PressScale>
              <PressScale
                testID="finish-early-confirm-cancel"
                accessibilityRole="button"
                onPress={handleCancel}
                style={{ paddingVertical: 16, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 14 }}
              >
                <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '500', color: colors.ink2 }}>{t('confirm.finishEarly.cancelCta')}</Text>
              </PressScale>
            </>
          )}
        </View>
      </View>
    </View>
  );
}
