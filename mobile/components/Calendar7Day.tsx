// ══ CALENDAR 7-DAY (RN port) — Weekly Schedule Strip Antrenor Tab ═════════
// RN twin of src/react/components/Calendar7Day.tsx. The Mon-first 7-day strip
// with locked default + edit toggle + silent save. ALL scheduleStore logic is
// kept 1:1 (toggleDay / saveWeekly / resetWeekly + the Monday auto-reset
// effect + the edit/preview tap routing). Same testIDs (calendar-7day,
// calendar-title, calendar-edit-toggle, calendar-day-N, calendar-edit-hint,
// calendar-save) + i18n keys. Training days get the brick fill; today gets the
// aqua outline. The volt glow / hover-scale micro-interactions are dropped
// (FIDELITY FLAG — design-polish wave).
//
// NOTE (wave-boundary): per the master-plan Antrenor split, Calendar7Day +
// ScheduleDayPreviewSheet belong to W3c. They are ported here in W3a because the
// Antrenor hub (this wave's index screen) renders Calendar7Day directly. The
// preview sheet is a thin W3a stub (Calendar/ScheduleDayPreviewSheet) that W3c
// replaces with the full engine-backed sheet.

import { useEffect, useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { Pencil, Check } from 'lucide-react-native';
import { useScheduleStore, weekStartIso } from '../../src/react/stores/scheduleStore';
import { ScheduleDayPreviewSheet } from './Calendar/ScheduleDayPreviewSheet';
import { LinearGradient } from 'expo-linear-gradient';
import { CoachSurface } from './Antrenor/CoachSurface';
import { SIGNATURE_FONTS, SIGNATURE_METRICS, SignatureButton, useSignature } from './signature';
import { PressScale } from './Press';
import { withAlpha } from '../lib/tokens';
import { useTheme } from '../lib/theme';
import { t } from '../../src/i18n/index.js';

function dayLabel(idx: number): string {
  return t(`calendar.day7.dayLabels.${idx}`);
}

/** Day of the month of each day of the week starting on `mondayIso` (YYYY-MM-DD). */
export function weekDates(mondayIso: string): (number | null)[] {
  const [y, m, d] = mondayIso.split('-').map(Number);
  if (!y || !m || !d) return Array.from({ length: 7 }, () => null);
  return Array.from({ length: 7 }, (_, i) => new Date(y, m - 1, d + i).getDate());
}

export function Calendar7Day(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signature = sig.shape !== 'plain';
  const days = useScheduleStore((s) => s.days);
  const editMode = useScheduleStore((s) => s.editMode);
  const weekStartISO = useScheduleStore((s) => s.weekStartISO);
  const setEditMode = useScheduleStore((s) => s.setEditMode);
  const toggleDay = useScheduleStore((s) => s.toggleDay);
  const saveWeekly = useScheduleStore((s) => s.saveWeekly);
  const resetWeekly = useScheduleStore((s) => s.resetWeekly);

  const [previewDay, setPreviewDay] = useState<number | null>(null);

  useEffect(() => {
    const currentMonday = weekStartIso();
    if (currentMonday !== weekStartISO) {
      resetWeekly(currentMonday);
    }
  }, [weekStartISO, resetWeekly]);

  function handleSave(): void {
    saveWeekly();
  }

  function handleToggleEdit(): void {
    if (editMode) {
      handleSave();
    } else {
      setEditMode(true);
    }
  }

  function handleDayTap(idx: number): void {
    if (editMode) {
      toggleDay(idx);
    } else {
      setPreviewDay(idx);
    }
  }

  const todayIdx = (new Date().getDay() + 6) % 7;
  const dates = useMemo(() => weekDates(weekStartISO), [weekStartISO]);
  const editLabel = editMode ? t('calendar.day7.editAriaSave') : t('calendar.day7.editAriaEdit');
  const editIcon = editMode ? (
    <Check size={16} color={colors.brick} />
  ) : (
    <Pencil size={16} color={signature ? sig.accent : colors.ink3} />
  );

  return (
    <>
      <CoachSurface testID="calendar-7day" style={{ marginBottom: 16 }} inner={{ padding: 16 }}>
        {signature ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
            <Text
              testID="calendar-title"
              accessibilityRole="header"
              style={{ flex: 1, fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 16, color: sig.text }}
            >
              {t('calendar.day7.title')}
            </Text>
            <PressScale
              testID="calendar-edit-toggle"
              accessibilityRole="button"
              accessibilityLabel={editLabel}
              onPress={handleToggleEdit}
              style={{
                width: SIGNATURE_METRICS.minTouch,
                height: SIGNATURE_METRICS.minTouch,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: Math.min(sig.radius, 12),
                borderWidth: 1,
                borderColor: sig.edge,
              }}
            >
              {editIcon}
            </PressScale>
          </View>
        ) : (
        <View style={{ position: 'relative', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
          <Text
            testID="calendar-title"
            className="font-display"
            style={{ fontSize: 16, fontWeight: '700', color: colors.ink, textAlign: 'center' }}
          >
            {t('calendar.day7.title')}
          </Text>
          <PressScale
            testID="calendar-edit-toggle"
            accessibilityLabel={editLabel}
            onPress={handleToggleEdit}
            hitSlop={6}
            style={{
              position: 'absolute',
              right: 0,
              width: 36,
              height: 36,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 12,
              backgroundColor: colors.surface.s2,
              borderWidth: 1,
              borderColor: colors.line,
            }}
          >
            {editIcon}
          </PressScale>
        </View>
        )}
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {days.map((kind, idx) => {
            const trainingDay = kind === 'training';
            const label = dayLabel(idx);
            const isToday = idx === todayIdx;
            if (signature) {
              const date = dates[idx];
              // Gym look: only one day is filled, the open one, else today; the other planned days carry the accent outline.
              const filled = sig.shape === 'gym' && previewDay !== null ? idx === previewDay : trainingDay && (sig.shape !== 'gym' || isToday);
              return (
                <PressScale
                  key={idx}
                  testID={`calendar-day-${idx}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isToday }}
                  accessibilityLabel={`${label} - ${trainingDay ? t('calendar.day7.kindTraining') : t('calendar.day7.kindRest')}`}
                  onPress={() => handleDayTap(idx)}
                  style={{
                    flex: 1,
                    minHeight: 56,
                    paddingVertical: 6,
                    borderRadius: Math.min(sig.radius, 8),
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: filled ? sig.accent : withAlpha(sig.text, 0.03),
                    borderWidth: isToday ? 2 : 1,
                    borderColor: isToday ? (filled ? sig.text : sig.accent) : trainingDay ? sig.accent : sig.edge,
                  }}
                >
                  <Text style={{ fontFamily: SIGNATURE_FONTS.label, fontSize: 12, color: filled ? sig.onAccent : sig.textMuted }}>
                    {label}
                  </Text>
                  {date !== null && (
                    <Text
                      testID={`calendar-date-${idx}`}
                      style={{ fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 15, fontVariant: ['tabular-nums'], color: filled ? sig.onAccent : sig.text }}
                    >
                      {date}
                    </Text>
                  )}
                </PressScale>
              );
            }
            return (
              <PressScale
                key={idx}
                testID={`calendar-day-${idx}`}
                accessibilityLabel={`${label} - ${trainingDay ? t('calendar.day7.kindTraining') : t('calendar.day7.kindRest')}`}
                onPress={() => handleDayTap(idx)}
                style={{
                  flex: 1,
                  minHeight: 44,
                  paddingVertical: 10,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: trainingDay ? colors.brick : colors.surface.s2,
                  borderWidth: isToday ? 2 : 1,
                  borderColor: isToday
                    ? withAlpha(colors.accent.aqua, 0.8)
                    : trainingDay
                      ? colors.brick
                      : colors.line,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: trainingDay ? colors.onBrick : colors.ink3,
                  }}
                >
                  {label}
                </Text>
              </PressScale>
            );
          })}
        </View>
        {editMode && signature && (
          <>
            <Text testID="calendar-edit-hint" style={{ marginTop: 12, fontSize: 13, color: sig.textMuted, textAlign: 'center' }}>
              {t('calendar.day7.editHint')}
            </Text>
            <SignatureButton testID="calendar-save" label={t('calendar.day7.saveCta')} onPress={handleSave} style={{ marginTop: 12 }} />
          </>
        )}
        {editMode && !signature && (
          <>
            <Text
              testID="calendar-edit-hint"
              style={{ marginTop: 12, fontSize: 12, color: colors.ink2, textAlign: 'center' }}
            >
              {t('calendar.day7.editHint')}
            </Text>
            <PressScale testID="calendar-save" onPress={handleSave} hitSlop={{ top: 5, bottom: 5 }} style={{ marginTop: 12, borderRadius: 12, overflow: 'hidden' }}>
              <LinearGradient
                colors={colors.ctaPair}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{ paddingVertical: 10, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onAccent }}>
                  {t('calendar.day7.saveCta')}
                </Text>
              </LinearGradient>
            </PressScale>
          </>
        )}
      </CoachSurface>
      <ScheduleDayPreviewSheet
        open={previewDay !== null}
        dayIdx={previewDay}
        dayKind={previewDay !== null ? days[previewDay] ?? 'rest' : 'rest'}
        onClose={() => setPreviewDay(null)}
      />
    </>
  );
}
