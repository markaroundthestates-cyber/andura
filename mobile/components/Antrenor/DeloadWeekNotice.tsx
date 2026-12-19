// ══ DELOAD WEEK NOTICE (RN port) ═══════════════════════════════════════════
// RN twin of src/react/components/Antrenor/DeloadWeekNotice.tsx. Once per deload
// week (per device), the first time Home shows a deload plan: what it is, how much
// lighter, how long, and "don't force the weights". Same storage key + i18n keys +
// testIDs as the PWA. Rendered through OverlayModal (never RN <Modal>); the
// backdrop is a sibling of the sheet.

import { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BatteryCharging } from 'lucide-react-native';
import { kv } from '../../../src/storage/kv';
import { t } from '../../../src/i18n/index.js';
import { weekStartIso } from '../../../src/react/stores/scheduleStore';
import type { PlannedWorkoutOutput } from '../../../src/react/lib/engineWrappers';
import { OverlayModal } from '../OverlayModal';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';

export const DELOAD_NOTICE_KEY = 'wv2-deload-notice-week';

function seenThisWeek(week: string): boolean {
  try {
    return kv.getItem(DELOAD_NOTICE_KEY) === week;
  } catch {
    return false;
  }
}

export function DeloadWeekNotice({ workout }: { workout: PlannedWorkoutOutput | null }): React.JSX.Element | null {
  const { colors } = useTheme();
  const week = weekStartIso();
  const active = workout?.intensityMod === 'minus';
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (active && !seenThisWeek(week)) setOpen(true);
  }, [active, week]);
  if (!open || !workout) return null;

  const close = (): void => {
    try {
      kv.setItem(DELOAD_NOTICE_KEY, week);
    } catch {
      // Shown again next visit.
    }
    setOpen(false);
  };
  const pct = Number(workout.deloadPctDecrement);
  const lighter =
    Number.isFinite(pct) && pct > 0
      ? t('deloadNotice.lighterPct', { pct: Math.round(pct) })
      : t('deloadNotice.lighter');
  const body =
    workout.deloadKind === 'reactive'
      ? t('deloadNotice.bodyReactive', { lighter })
      : t('deloadNotice.bodyScheduled', { lighter });

  return (
    <OverlayModal visible={open} onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <View
          testID="deload-notice-backdrop"
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
        />
        <View
          testID="deload-notice"
          accessibilityViewIsModal
          style={{
            backgroundColor: colors.paper,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            paddingTop: 16,
            paddingHorizontal: 24,
            paddingBottom: 24,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <BatteryCharging size={20} color={colors.brick} />
            <Text accessibilityRole="header" style={{ fontFamily: 'Manrope-Bold', fontSize: 16, color: colors.ink }}>
              {t('deloadNotice.title')}
            </Text>
          </View>
          <Text testID="deload-notice-body" style={{ fontFamily: 'Manrope', fontSize: 14, lineHeight: 20, color: colors.ink2, marginBottom: 16 }}>
            {body}
          </Text>
          <PressScale
            testID="deload-notice-ok"
            accessibilityRole="button"
            onPress={close}
            style={{ paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: colors.brick }}
          >
            <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 16, color: colors.onAccent }}>
              {t('deloadNotice.cta')}
            </Text>
          </PressScale>
        </View>
      </View>
    </OverlayModal>
  );
}
