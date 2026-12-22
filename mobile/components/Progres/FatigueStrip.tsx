import { ProgresCard } from './ProgresCard';
// ══ FATIGUE STRIP (RN port) — Progres fatigue tile ═══════════════════════
// RN twin of src/react/components/Progres/FatigueStrip.tsx. getFatigue engine
// wire + 0-100 → 0-10 display conversion + localizedFatigue label resolution
// kept verbatim; markup → View/Text + Activity icon. Same testIDs + i18n keys.
//
// NOTE: not rendered by the current Progres screen (merged into TDEEStrip /
// MuscleBodyMap), but ported per the wave inventory for parity.

import { Activity } from 'lucide-react-native';
import { View, Text } from 'react-native';
import { getFatigue, type FatigueOutput } from '../../../src/react/lib/engineWrappers';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

function localizedFatigue(f: FatigueOutput): { label: string } {
  const k = f.key && f.key.length > 0 ? f.key : null;
  if (!k) return { label: f.label };
  const labelKey =
    k === 'INSUFFICIENT_DATA'
      ? 'coachEngine.fatigue.insufficient.label'
      : `coachEngine.fatigue.${k}.label`;
  const label = t(labelKey);
  return { label: label && label !== labelKey ? label : f.label };
}

export function FatigueStrip(): React.JSX.Element {
  const { colors } = useTheme();
  const fatigue = getFatigue();
  const scoreOutOfTen = fatigue ? Math.round(fatigue.score / 10) : null;
  const localized = fatigue ? localizedFatigue(fatigue) : null;

  return (
    <ProgresCard
      testID="fatigue-strip"
      tight
      style={{ padding: 16, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}
      accessibilityLabel={t('progres.fatigue.ariaLabel')}
    >
      <Activity size={24} color={colors.aquaInk} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          className="uppercase font-semibold"
          style={{ color: colors.ink2, fontSize: 12, letterSpacing: 0.4, marginBottom: 4 }}
        >
          {t('progres.fatigue.todayLabel')}
        </Text>
        {fatigue && localized ? (
          <>
            <Text className="font-bold font-mono" style={{ color: colors.ink, fontSize: 20 }}>
              {scoreOutOfTen}
              <Text className="font-normal" style={{ color: colors.ink2, fontSize: 14 }}>
                /10
              </Text>
            </Text>
            <Text testID="fatigue-sub-label" style={{ color: colors.ink2, fontSize: 12, marginTop: 2 }}>
              {localized.label}
            </Text>
          </>
        ) : (
          <Text testID="fatigue-empty" style={{ color: colors.ink2, fontSize: 14 }}>
            {t('progres.fatigue.emptyHint')}
          </Text>
        )}
      </View>
    </ProgresCard>
  );
}
