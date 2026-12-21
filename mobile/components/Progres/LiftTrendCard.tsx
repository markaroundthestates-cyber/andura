// ══ LIFT TREND CARD — Progres, Andura Intelligence A ══════════════════════════
// Folded by default: one line of counts, the lifts on tap. Real kg x reps, cut-aware
// words. Reads readLiftTrends on focus of the data it depends on; never writes.

import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronDown, ChevronUp, TrendingUp } from 'lucide-react-native';
import { ProgresCard } from './ProgresCard';
import { readLiftTrends } from '../../../src/react/lib/liftTrends';
import type { LiftTrendsView } from '../../../src/react/lib/liftTrends';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { useTheme } from '../../lib/theme';
import { t, getCurrentLocale } from '../../../src/i18n/index.js';

const kg = (n: number): string =>
  n.toLocaleString(getCurrentLocale() === 'ro' ? 'ro-RO' : 'en-US', { maximumFractionDigits: 1, useGrouping: false });

export function LiftTrendCard(): React.JSX.Element | null {
  const { colors } = useTheme();
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const [view, setView] = useState<LiftTrendsView | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setView(readLiftTrends());
    } catch {
      setView(null);
    }
  }, [sessionsHistory]);
  if (!view) return null;

  const count = (s: string): number => view.lifts.filter((l) => l.status === s).length;
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <ProgresCard tight testID="lift-trend" style={{ marginBottom: 16 }}>
      <Pressable
        testID="lift-trend-toggle"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}
      >
        <TrendingUp size={22} color={colors.brick} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 15, color: colors.ink }}>{t('bodyComp.liftTrend.title')}</Text>
          <Text testID="lift-trend-summary" style={{ marginTop: 2, fontSize: 13, color: colors.ink2 }}>
            {t('bodyComp.liftTrend.summary', { up: count('up'), holding: count('holding'), down: count('down') })}
          </Text>
        </View>
        <Chevron size={18} color={colors.ink2} />
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
          {view.lifts.map((l) => {
            const words =
              l.status === 'up'
                ? t('bodyComp.liftTrend.up', { pct: Math.round(l.pct) })
                : l.status === 'holding'
                  ? t(view.cut ? 'bodyComp.liftTrend.holdingCut' : 'bodyComp.liftTrend.holding')
                  : t(view.cut ? 'bodyComp.liftTrend.downCut' : 'bodyComp.liftTrend.down', { pct: Math.round(Math.abs(l.pct)) });
            const tone = l.status === 'up' ? colors.aquaInk : l.status === 'down' && !view.cut ? colors.brick : colors.ink2;
            return (
              <View key={l.ex} testID={`lift-trend-${l.status}`} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.line }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={{ flex: 1, fontFamily: 'Manrope-SemiBold', fontSize: 14, color: colors.ink }} numberOfLines={1}>{l.name}</Text>
                  <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 13, color: tone }}>{words}</Text>
                </View>
                <Text style={{ marginTop: 2, fontSize: 13, color: colors.ink2 }}>
                  {t('bodyComp.liftTrend.line', { fromKg: kg(l.from.kg), fromReps: l.from.reps, toKg: kg(l.to.kg), toReps: l.to.reps })}
                  {l.status !== 'up' && l.sinceBestWeeks > 0 ? `  ·  ${t('bodyComp.liftTrend.since', { weeks: l.sinceBestWeeks })}` : ''}
                </Text>
              </View>
            );
          })}
          <Text style={{ marginTop: 8, fontSize: 12, color: colors.ink2 }}>{t('bodyComp.liftTrend.note')}</Text>
        </View>
      )}
    </ProgresCard>
  );
}
