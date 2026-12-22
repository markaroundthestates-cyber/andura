// ══ WEEK SUMMARY CARD (RN twin of src/react/components/Progres/WeekSummaryCard.tsx) ══
// What the Sunday notification points at. One folded line; the lifts on tap. Reads only.

import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CalendarCheck, ChevronDown, ChevronUp } from 'lucide-react-native';
import { ProgresCard } from './ProgresCard';
import { readWeekSummary } from '../../../src/react/lib/weekSummary';
import type { WeekSummaryView } from '../../../src/react/lib/weekSummary';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { useTheme } from '../../lib/theme';
import { t, getCurrentLocale } from '../../../src/i18n/index.js';

const kg = (n: number): string =>
  n.toLocaleString(getCurrentLocale() === 'ro' ? 'ro-RO' : 'en-US', { maximumFractionDigits: 1, useGrouping: false });

export function WeekSummaryCard(): React.JSX.Element | null {
  const { colors } = useTheme();
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const [view, setView] = useState<WeekSummaryView | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setView(readWeekSummary());
    } catch {
      setView(null);
    }
  }, [sessionsHistory]);
  if (!view) return null;

  const title = t('bodyComp.weekSummary.title');
  const line = t(view.bestCount === 0 ? 'bodyComp.weekSummary.quiet' : 'bodyComp.weekSummary.summary', { sessions: view.sessions, best: view.bestCount, held: view.held });
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <ProgresCard tight testID="week-summary" style={{ marginBottom: 16 }}>
      <Pressable
        testID="week-summary-toggle"
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${line}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, minHeight: 48 }}
      >
        <CalendarCheck size={22} color={colors.brick} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 15, color: colors.ink }}>{title}</Text>
          <Text testID="week-summary-line" style={{ marginTop: 2, fontSize: 13, color: colors.ink2 }}>{line}</Text>
        </View>
        <Chevron size={18} color={colors.ink2} />
      </Pressable>
      {open && (
        <View testID="week-summary-detail" style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 8 }}>
          {view.best.map((l) => (
            <Text key={l.ex} testID="week-summary-best" style={{ fontSize: 14, color: colors.ink }}>
              {t('bodyComp.weekSummary.best', { lift: l.name, kg: kg(l.kg), reps: l.reps })}
            </Text>
          ))}
          {view.held > 0 && (
            <Text style={{ fontSize: 14, color: colors.ink2 }}>
              {t(view.cut ? 'bodyComp.weekSummary.heldCut' : 'bodyComp.weekSummary.held', { held: view.held })}
            </Text>
          )}
          <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('bodyComp.weekSummary.note')}</Text>
        </View>
      )}
    </ProgresCard>
  );
}
