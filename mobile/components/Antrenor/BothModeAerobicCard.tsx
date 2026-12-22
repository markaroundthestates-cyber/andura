// ══ BOTH-MODE AEROBIC CARD (RN port) — aerobic logging inside the gym Coach ═
// RN twin of src/react/components/Antrenor/BothModeAerobicCard.tsx. Rendered on
// the Antrenor tab when trainingType === 'both': the gym Coach stays intact and
// this card adds aerobic-class logging, reusing the SAME ClassLogger +
// TodayClassList exported by AerobicCoach (no duplication). Same testIDs
// (both-aerobic-card / -week-val / -log-cta) + i18n. The web focus-restore ref
// is dropped (RN focus model differs).

import { useState } from 'react';
import { View, Text } from 'react-native';
import { Plus, HeartPulse } from 'lucide-react-native';
import { PressScale } from '../Press';
import { CoachKicker, CoachSurface } from './CoachSurface';
import { ClassLogger, TodayClassList } from './AerobicCoach';
import { useAerobicStore, countClassesThisWeek } from '../../../src/react/stores/aerobicStore';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function BothModeAerobicCard(): React.JSX.Element {
  const { colors } = useTheme();
  const sessions = useAerobicStore((s) => s.sessions);
  const [loggerOpen, setLoggerOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // null = today: a screen left open past midnight follows the new day.
  const dateISO = selectedDate ?? todayIso();

  const classesThisWeek = countClassesThisWeek(sessions, new Date());
  // Count only: in this mode the onboarding frequency is the GYM days.
  const weekText = t(classesThisWeek === 1 ? 'antrenor.aerobic.weekCount_one' : 'antrenor.aerobic.weekCount_other', { count: classesThisWeek });

  return (
    <CoachSurface tight testID="both-aerobic-card" style={{ marginVertical: 16 }} inner={{ padding: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <HeartPulse size={16} color={colors.accent.aquaDeep} />
          <CoachKicker color={colors.aquaInk}>{t('antrenor.aerobic.weekKicker')}</CoachKicker>
        </View>
        <Text testID="both-aerobic-week-val" style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
          {weekText}
        </Text>
      </View>

      {loggerOpen ? (
        <ClassLogger dateISO={dateISO} onDateChange={setSelectedDate} onDone={() => setLoggerOpen(false)} />
      ) : (
        <PressScale
          testID="both-aerobic-log-cta"
          onPress={() => {
            // Re-default to today each open — no stale backdate carry-over (PWA).
            setSelectedDate(null);
            setLoggerOpen(true);
          }}
          style={{
            marginTop: 4,
            paddingHorizontal: 16,
            paddingVertical: 12,
            backgroundColor: colors.paper2,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            borderRadius: 12,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Plus size={16} color={colors.ink} />
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
            {t('antrenor.aerobic.logCta')}
          </Text>
        </PressScale>
      )}

      <View style={{ marginTop: 12 }}>
        <TodayClassList dateISO={dateISO} />
      </View>
    </CoachSurface>
  );
}
