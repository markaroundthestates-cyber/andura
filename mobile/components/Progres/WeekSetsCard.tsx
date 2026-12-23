// ══ WEEK SETS CARD — sets done and still planned this week, per muscle ══════════
// Folded under the recovery map: the done count costs nothing, what is left comes from the
// composed week (weekSets.ts), so it is read only once the card is opened.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Check, ChevronDown, ChevronUp, ListChecks } from 'lucide-react-native';
import { ProgresCard } from './ProgresCard';
import { groupLabel } from './MuscleRecoveryGrid';
import { loadWeekPlan, readWeekDone, weekHasDaysLeft, weekSetsRows } from '../../../src/react/lib/weekSets';
import type { WeekPlanSets } from '../../../src/react/lib/weekSets';
import { useScheduleStore } from '../../../src/react/stores/scheduleStore';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

/** "1 serie", "7 serii", "20 de serii". */
function setsText(n: number): string {
  const key = n === 1 ? 'one' : n % 100 === 0 || n % 100 >= 20 ? 'many' : 'few';
  return t(`bodyComp.weekSets.${key}`, { n });
}

export function WeekSetsCard(): React.JSX.Element | null {
  const { colors } = useTheme();
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const days = useScheduleStore((s) => s.days);
  const [open, setOpen] = useState(false);
  // undefined = being worked out, null = no plan to read.
  const [plan, setPlan] = useState<WeekPlanSets | null | undefined>(undefined);
  // Back from the background it can be another day, or another week.
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setNonce((n) => n + 1);
    });
    return () => sub.remove();
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const done = useMemo(() => readWeekDone(), [sessionsHistory, nonce]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const daysLeft = useMemo(() => weekHasDaysLeft(), [days, nonce]);
  // Only while the tab is in front: an open card must not compose behind a workout.
  useFocusEffect(
    useCallback(() => {
      if (!open) return undefined;
      let cancelled = false;
      setPlan(undefined);
      loadWeekPlan()
        .catch(() => null)
        .then((p) => { if (!cancelled) setPlan(p); });
      return () => { cancelled = true; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, sessionsHistory, days, nonce]),
  );

  const doneTotal = Object.values(done).reduce((n, s) => n + s, 0);
  if (doneTotal === 0 && !daysLeft) return null;

  const rows = weekSetsRows(done, plan?.left ?? {});
  const leftTotal = rows.reduce((n, r) => n + r.left, 0);
  const title = t('bodyComp.weekSets.title');
  const line = doneTotal === 0
    ? t('bodyComp.weekSets.toCome')
    : open && leftTotal > 0
      ? t('bodyComp.weekSets.soFarOf', { done: doneTotal, left: leftTotal })
      : t('bodyComp.weekSets.soFar', { done: doneTotal });
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <ProgresCard tight testID="week-sets" style={{ marginBottom: 16 }}>
      <Pressable
        testID="week-sets-toggle"
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${line}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, minHeight: 48 }}
      >
        <ListChecks size={22} color={colors.brick} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 15, color: colors.ink }}>{title}</Text>
          <Text testID="week-sets-line" style={{ marginTop: 2, fontSize: 13, color: colors.ink2 }}>{line}</Text>
        </View>
        <Chevron size={18} color={colors.ink2} />
      </Pressable>
      {open && (
        <View testID="week-sets-detail" style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 12 }}>
          {rows.map((r) => {
            const label = groupLabel(r.group);
            // A tick only for a week really done: after skipped days nothing is left either.
            const goal = plan?.goal[r.group];
            const reached = r.left === 0 && goal !== undefined && r.done >= goal;
            const text = r.left === 0
              ? t(reached ? 'bodyComp.weekSets.did' : 'bodyComp.weekSets.thisWeek', { sets: setsText(r.done) })
              : r.done === 0
                ? t('bodyComp.weekSets.next', { sets: setsText(r.left) })
                : t(r.done === 1 ? 'bodyComp.weekSets.partOne' : 'bodyComp.weekSets.part', { sets: setsText(r.done), left: r.left });
            return (
              <View key={r.group} testID={`week-sets-${r.group}`} accessible accessibilityLabel={`${label}: ${text}`}>
                {/* A long name or a large font moves the count to its own line. */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 }}>
                  <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 14, color: colors.ink }}>{label}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {reached && <View testID={`week-sets-check-${r.group}`}><Check size={16} color={colors.brick} /></View>}
                    <Text style={{ fontSize: 14, color: r.done > 0 ? colors.ink : colors.ink2 }}>{text}</Text>
                  </View>
                </View>
                {r.done > 0 && r.left > 0 && (
                  <View style={{ height: 4, borderRadius: 2, marginTop: 6, overflow: 'hidden', backgroundColor: colors.line }}>
                    <View style={{ height: 4, width: `${Math.round((r.done / (r.done + r.left)) * 100)}%`, backgroundColor: colors.brick }} />
                  </View>
                )}
              </View>
            );
          })}
          {plan === undefined && <Text testID="week-sets-loading" style={{ fontSize: 13, color: colors.ink2 }}>{t('bodyComp.weekSets.loading')}</Text>}
          {plan === null && <Text testID="week-sets-no-plan" style={{ fontSize: 13, color: colors.ink2 }}>{t('bodyComp.weekSets.noPlan')}</Text>}
          {plan && leftTotal > 0 && <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('bodyComp.weekSets.note')}</Text>}
        </View>
      )}
    </ProgresCard>
  );
}
