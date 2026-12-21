// ══ QUARANTINE NOTICE (RN port) — outlier set note + one-tap "it was real" ═══
// RN twin of src/react/components/Workout/QuarantineNotice.tsx. The outlier
// detector (dp_log_outlier_v1) quarantines an implausible set: it STAYS in the
// log, only its learning contribution is suppressed. For the CURRENT exercise,
// each quarantined set shows one calm note + "A fost real" that un-quarantines it
// (the next fold re-includes it). Empty ledger → renders nothing (the common case).
// testIDs kept (quarantine-notice / quarantine-entry-{ts} / quarantine-revert-{ts}).

import { useState } from 'react';
import { View, Text } from 'react-native';
import { ShieldQuestion } from 'lucide-react-native';
import { getQuarantine, unquarantineSet } from '../../../src/engine/dp/logQuarantine.js';
import { toast } from '../../../src/react/lib/toast';
import { PulseCard } from '../pulse/PulseCard';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

interface QuarantineNoticeProps {
  // EN canonical engine name — the SAME key the ledger + posterior use.
  engineName: string;
}

export function QuarantineNotice({ engineName }: QuarantineNoticeProps): React.JSX.Element | null {
  const { colors } = useTheme();
  // A revert mutates the ledger (DB), not React state: bump a tick to re-read it.
  const [, setTick] = useState(0);
  const entries = (engineName ? getQuarantine(engineName) : []) as Array<{ ts: number; w: number }>;

  if (entries.length === 0) return null;

  function handleRevert(ts: number): void {
    unquarantineSet(engineName, ts);
    toast.show({ message: t('anomalyGuard.quarantineRevertToast'), variant: 'success' });
    setTick((n) => n + 1);
  }

  return (
    <View testID="quarantine-notice" style={{ gap: 8, marginBottom: 14 }}>
      {entries.map((e) => (
        <PulseCard
          key={e.ts}
          tight
          testID={`quarantine-entry-${e.ts}`}
          style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12 }}
        >
          <ShieldQuestion size={16} color={colors.ink2} style={{ marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12, lineHeight: 17, color: colors.ink2 }}>
              {t('anomalyGuard.quarantineNote', { value: e.w })}
            </Text>
            <PressScale
              testID={`quarantine-revert-${e.ts}`}
              hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
              accessibilityRole="button"
              onPress={() => handleRevert(e.ts)}
              style={{ marginTop: 8, alignSelf: 'flex-start' }}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brick }}>
                {t('anomalyGuard.quarantineRevertCta')}
              </Text>
            </PressScale>
          </View>
        </PulseCard>
      ))}
    </View>
  );
}
