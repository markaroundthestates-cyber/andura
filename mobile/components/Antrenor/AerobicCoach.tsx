// ══ AEROBIC COACH (RN port) — class-only Coach dashboard ══════════════════
// RN twin of src/react/components/Antrenor/AerobicCoach.tsx. Rendered on the
// Antrenor tab when onboarding.trainingType === 'aerobic'. ALL store logic is
// kept 1:1 (aerobicStore selectors + actions, the kcal preview, the duration
// memory, the double-log-per-day confirm, per-entry delete confirm). Exports
// ClassLogger + TodayClassList so 'both' mode (BothModeAerobicCard) reuses them.
// Same testIDs + i18n keys throughout.
//
// Web→RN: <section>/<div>→<View>, <button>→<PressScale>, <input type=number>→
// <TextInput inputMode="numeric">. The focus-restore refs (SC 2.4.3, web DOM
// focus) are dropped — RN focus management differs and the visual flow is
// preserved (FIDELITY FLAG). TDEEStrip is the W3a stub (W4 replaces). The
// animate-card-rise entrances + btn-grad shimmer are design-polish-wave items.

import { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { HeartPulse, Plus, Check, Activity, Trash2, Pencil } from 'lucide-react-native';
import { PressScale } from '../Press';
import { Pill } from '../pulse/Pill';
import { PulseMark } from '../pulse/PulseMark';
import { CoachKicker, CoachSurface } from './CoachSurface';
import { TDEEStrip } from '../Progres/TDEEStrip';
import {
  useAerobicStore,
  countClassesThisWeek,
  computeAerobicKcal,
  aerobicSessionsForDate,
  AEROBIC_CLASS_TYPES,
  AEROBIC_MINUTES_MIN,
  AEROBIC_MINUTES_MAX,
  aerobicTodayIso,
  aerobicMinDateIso,
  clampAerobicDateIso,
  type AerobicClassType,
  type AerobicSession,
  type SubjectiveReadiness,
} from '../../../src/react/stores/aerobicStore';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { getCurrentWeightKg } from '../../../src/react/lib/userTdee';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Class DATE — backward / retroactive logging (PWA ClassDatePicker). RN has no
// date input: a YYYY-MM-DD field clamped on commit to [today-30d, today] by the
// same store helper (the future is blocked).
export function ClassDatePicker({
  value,
  onChange,
  showHint = true,
}: {
  value: string;
  onChange: (dateISO: string) => void;
  showHint?: boolean;
}): React.JSX.Element {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const today = aerobicTodayIso();
  const isBackdated = value < today;
  const commit = (): void => {
    // Untouched: an edited class older than the backlog window keeps its day.
    if (draft === value) {
      setFocused(false);
      return;
    }
    const next = clampAerobicDateIso(draft.trim());
    setDraft(next);
    setFocused(false);
    onChange(next);
  };
  return (
    <View testID="aerobic-date-field">
      <Text style={{ fontSize: 12, color: colors.ink2, marginTop: 16, marginBottom: 4 }}>
        {t('antrenor.aerobic.dateLabel')}
      </Text>
      <TextInput
        testID="aerobic-date-input"
        accessibilityLabel={t('antrenor.aerobic.dateAriaLabel')}
        accessibilityHint={`${aerobicMinDateIso()} - ${today}`}
        value={focused ? draft : value}
        onFocus={() => {
          setDraft(value);
          setFocused(true);
        }}
        onChangeText={setDraft}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="numbers-and-punctuation"
        placeholder="YYYY-MM-DD"
        placeholderTextColor={colors.ink3}
        style={{
          width: 176,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.lineStrong,
          backgroundColor: colors.paper,
          color: colors.ink,
          fontFamily: 'SpaceMono',
          fontSize: 16,
        }}
      />
      {showHint && <Text
        testID="aerobic-date-hint"
        style={{
          fontSize: 12,
          marginTop: 4,
          color: isBackdated ? colors.aquaInk : colors.ink3,
          fontWeight: isBackdated ? '600' : '400',
        }}
      >
        {isBackdated ? t('antrenor.aerobic.dateBackdatedHint') : t('antrenor.aerobic.dateTodayHint')}
      </Text>}
    </View>
  );
}

const SUBJECTIVE_OPTIONS: ReadonlyArray<{ value: SubjectiveReadiness; labelKey: string }> = [
  { value: 'rested', labelKey: 'antrenor.aerobic.readiness.rested' },
  { value: 'normal', labelKey: 'antrenor.aerobic.readiness.normal' },
  { value: 'tired', labelKey: 'antrenor.aerobic.readiness.tired' },
];

export function AerobicCoach(): React.JSX.Element {
  const { colors } = useTheme();
  const dateISO = todayIso();
  const sessions = useAerobicStore((s) => s.sessions);
  const subjectiveByDate = useAerobicStore((s) => s.subjectiveByDate);
  const setSubjectiveReadiness = useAerobicStore((s) => s.setSubjectiveReadiness);
  const frequency = useOnboardingStore((s) => s.data.frequency);

  const [loggerOpen, setLoggerOpen] = useState(false);
  // Backward logging: the logger + the day's class list follow the picked date.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // null = today: a screen left open past midnight follows the new day.
  const classDateISO = selectedDate ?? dateISO;

  const classesThisWeek = countClassesThisWeek(sessions, new Date());
  const weeklyTarget = frequency != null ? Number(frequency) : null;
  const subjective = subjectiveByDate[dateISO] ?? null;

  const weekText =
    weeklyTarget != null
      ? t('antrenor.aerobic.weekCountTarget', { count: classesThisWeek, target: weeklyTarget })
      : t(classesThisWeek === 1 ? 'antrenor.aerobic.weekCount_one' : 'antrenor.aerobic.weekCount_other', { count: classesThisWeek });

  return (
    <View
      testID="aerobic-coach"
      accessibilityLabel={t('antrenor.aerobic.ariaLabel')}
      style={{ paddingTop: 16, paddingHorizontal: 20, paddingBottom: 24 }}
    >
      {/* Header — kicker + display title + animated mark. */}
      <View style={{ marginBottom: 16 }}>
        <CoachKicker color={colors.aquaInk}>{t('antrenor.aerobic.kicker')}</CoachKicker>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
          <Text className="font-display" style={{ fontSize: 30, fontWeight: '700', color: colors.ink }}>
            {t('tabs.antrenor.title')}
          </Text>
          <PulseMark size={34} />
        </View>
        <Text className="font-serif" style={{ fontStyle: 'italic', fontSize: 14, color: colors.ink2, marginTop: 2 }}>
          {t('antrenor.aerobic.subtitle')}
        </Text>
      </View>

      {/* Classes this week. */}
      <CoachSurface
        testID="aerobic-week-count"
        style={{ marginBottom: 16 }}
        inner={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}
      >
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 16,
            backgroundColor: colors.paper,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Activity size={28} color={colors.accent.aquaDeep} />
        </View>
        <View style={{ flex: 1 }}>
          <CoachKicker color={colors.aquaInk}>{t('antrenor.aerobic.weekKicker')}</CoachKicker>
          <Text testID="aerobic-week-val" style={{ fontSize: 30, fontWeight: '700', color: colors.ink, marginTop: 4 }}>
            {weekText}
          </Text>
        </View>
      </CoachSurface>

      {/* Log a class CTA + inline logger. */}
      {loggerOpen ? (
        <ClassLogger dateISO={classDateISO} onDateChange={setSelectedDate} onDone={() => setLoggerOpen(false)} />
      ) : (
        <PressScale
          testID="aerobic-log-cta"
          onPress={() => {
            // Re-default to today each open — no stale backdate carry-over (PWA).
            setSelectedDate(null);
            setLoggerOpen(true);
          }}
          style={{
            marginBottom: 16,
            backgroundColor: colors.brick,
            borderRadius: 16,
            paddingVertical: 16,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Plus size={20} color={colors.onBrick} />
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>
            {t('antrenor.aerobic.logCta')}
          </Text>
        </PressScale>
      )}

      {/* Today's logged classes — per-entry delete. */}
      <TodayClassList dateISO={classDateISO} />

      {/* Simplified SUBJECTIVE readiness — pure self-report, NO engine. */}
      <CoachSurface tight testID="aerobic-readiness" style={{ marginBottom: 16 }} inner={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <HeartPulse size={16} color={colors.accent.aquaDeep} />
          <CoachKicker color={colors.aquaInk}>{t('antrenor.aerobic.readinessKicker')}</CoachKicker>
        </View>
        <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 12 }}>
          {t('antrenor.aerobic.readinessQuestion')}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {SUBJECTIVE_OPTIONS.map(({ value, labelKey }) => {
            const selected = subjective === value;
            return (
              <PressScale
                key={value}
                testID={`aerobic-readiness-${value}`}
                hitSlop={{ top: 3, bottom: 3 }}
                accessibilityState={{ selected }}
                onPress={() => setSubjectiveReadiness(todayIso(), value)}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                  borderWidth: 1,
                  alignItems: 'center',
                  borderColor: selected ? colors.brick : colors.lineStrong,
                  backgroundColor: selected ? colors.paper2 : colors.paper2,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t(labelKey)}</Text>
              </PressScale>
            );
          })}
        </View>
        {subjective === 'tired' && (
          <Text testID="aerobic-readiness-tired-note" style={{ fontSize: 12, color: colors.ink3, marginTop: 12, lineHeight: 16 }}>
            {t('antrenor.aerobic.readinessTiredNote')}
          </Text>
        )}
      </CoachSurface>

      {/* Nutrition summary — shared Target-Today panel (W4 replaces the stub). */}
      <TDEEStrip />
    </View>
  );
}

/**
 * The day's logged classes, each with edit + delete (ClassItem). Renders nothing
 * when no class is logged that day. Exported so 'both' mode reuses the same list.
 */
export function TodayClassList({ dateISO }: { dateISO: string }): React.JSX.Element | null {
  const { colors } = useTheme();
  const sessions = useAerobicStore((s) => s.sessions);

  const today = aerobicSessionsForDate(sessions, dateISO);
  if (today.length === 0) return null;

  return (
    <CoachSurface tight testID="aerobic-today-list" style={{ marginBottom: 16 }} inner={{ padding: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Activity size={16} color={colors.accent.aquaDeep} />
        <CoachKicker color={colors.aquaInk}>{t(dateISO === todayIso() ? 'antrenor.aerobic.todayKicker' : 'antrenor.aerobic.dayKicker')}</CoachKicker>
      </View>
      <View style={{ gap: 8 }}>
        {today.map((s) => (
          <View
            key={s.ts}
            testID={`aerobic-today-item-${s.ts}`}
            style={{
              padding: 12,
              borderRadius: 12,
              backgroundColor: colors.paper2,
              borderWidth: 1,
              borderColor: colors.lineStrong,
            }}
          >
            <ClassItem session={s} />
          </View>
        ))}
      </View>
    </CoachSurface>
  );
}

/** One logged class with edit + two-tap delete, on the Coach and in History (PWA). */
export function ClassItem({ session: s }: { session: AerobicSession }): React.JSX.Element {
  const { colors } = useTheme();
  const removeSession = useAerobicStore((st) => st.removeSession);
  const [confirming, setConfirming] = useState(false);
  // The day picked in the open edit form; null = not editing.
  const [editDate, setEditDate] = useState<string | null>(null);

  if (editDate !== null) {
    return <ClassLogger session={s} dateISO={editDate} onDateChange={setEditDate} onDone={() => setEditDate(null)} />;
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ flex: 1, fontSize: 14, color: colors.ink }}>
        {t('antrenor.aerobic.todayItem', {
          type: t(`antrenor.aerobic.types.${s.type}`),
          minutes: s.minutes,
        })}
      </Text>
      {confirming ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <PressScale
            testID={`aerobic-delete-cancel-${s.ts}`}
            hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
            onPress={() => setConfirming(false)}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 8,
              backgroundColor: colors.paper,
              borderWidth: 1,
              borderColor: colors.lineStrong,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.ink }}>
              {t('antrenor.aerobic.deleteConfirmNo')}
            </Text>
          </PressScale>
          <PressScale
            testID={`aerobic-delete-accept-${s.ts}`}
            hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
            onPress={() => removeSession(s.ts)}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.brick }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.paper }}>
              {t('antrenor.aerobic.deleteConfirmYes')}
            </Text>
          </PressScale>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <PressScale
            testID={`aerobic-edit-${s.ts}`}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 6 }}
            accessibilityLabel={t('antrenor.aerobic.editAria')}
            onPress={() => setEditDate(s.date)}
            style={{ padding: 8, borderRadius: 8 }}
          >
            <Pencil size={16} color={colors.ink2} />
          </PressScale>
          <PressScale
            testID={`aerobic-delete-${s.ts}`}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
            accessibilityLabel={t('antrenor.aerobic.deleteAria')}
            onPress={() => setConfirming(true)}
            style={{ padding: 8, borderRadius: 8 }}
          >
            <Trash2 size={16} color={colors.ink2} />
          </PressScale>
        </View>
      )}
    </View>
  );
}

/**
 * Inline class logger — pick a TYPE (baked-in MET) + DURATION (editable with
 * memory). kcal computed live. Double-log-per-day guard. Exported for reuse by
 * BothModeAerobicCard ('both' mode shares the same logger).
 */
export function ClassLogger({
  dateISO,
  onDateChange,
  onDone,
  session,
}: {
  dateISO: string;
  /** The logged class being corrected; absent = a new one. */
  session?: AerobicSession;
  /** Backward-logging date picker hook — omit to hide the picker (fixed date). */
  onDateChange?: (dateISO: string) => void;
  onDone: () => void;
}): React.JSX.Element {
  const { colors } = useTheme();
  const lastDuration = useAerobicStore((s) => s.lastDuration);
  const logClass = useAerobicStore((s) => s.logClass);
  const updateSession = useAerobicStore((s) => s.updateSession);
  const sessions = useAerobicStore((s) => s.sessions);
  const [confirmAnother, setConfirmAnother] = useState(false);

  const [type, setType] = useState<AerobicClassType>(session?.type ?? 'aerobic');
  const [minutesDraft, setMinutesDraft] = useState<string>(String(session?.minutes ?? lastDuration));

  const minutes = Number(minutesDraft);
  const minutesValid =
    Number.isFinite(minutes) && minutes >= AEROBIC_MINUTES_MIN && minutes <= AEROBIC_MINUTES_MAX;
  const weightKg = getCurrentWeightKg();
  const kcalPreview = minutesValid ? computeAerobicKcal(type, weightKg, minutes) : null;

  const alreadyLoggedToday = aerobicSessionsForDate(sessions, dateISO).length > 0;

  function commit(): void {
    if (session) updateSession(session.ts, { date: dateISO, type, minutes, weightKg });
    else logClass({ date: dateISO, type, minutes, weightKg });
    onDone();
  }

  function handleSave(): void {
    if (!minutesValid) return;
    if (!session && alreadyLoggedToday && !confirmAnother) {
      setConfirmAnother(true);
      return;
    }
    commit();
  }

  return (
    <CoachSurface tight testID="aerobic-logger" style={{ marginBottom: 16 }} inner={{ padding: 16 }}>
      <CoachKicker color={colors.aquaInk}>{t(session ? 'antrenor.aerobic.editKicker' : 'antrenor.aerobic.loggerKicker')}</CoachKicker>

      {onDateChange && (
        <ClassDatePicker
          value={dateISO}
          showHint={!session}
          onChange={(next) => {
            setConfirmAnother(false);
            onDateChange(next);
          }}
        />
      )}

      {/* Class type picker. */}
      <Text style={{ fontSize: 12, color: colors.ink2, marginTop: 12, marginBottom: 8 }}>
        {t('antrenor.aerobic.typeLabel')}
      </Text>
      <View style={{ gap: 8 }}>
        {AEROBIC_CLASS_TYPES.map((ct) => {
          const selected = type === ct;
          return (
            <PressScale
              key={ct}
              testID={`aerobic-type-${ct}`}
              hitSlop={{ top: 3, bottom: 3 }}
              accessibilityState={{ selected }}
              onPress={() => setType(ct)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 12,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: selected ? colors.brick : colors.lineStrong,
                backgroundColor: colors.paper2,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>
                {t(`antrenor.aerobic.types.${ct}`)}
              </Text>
              {selected && <Check size={14} color={colors.brick} strokeWidth={2.6} />}
            </PressScale>
          );
        })}
      </View>

      {/* Duration (min) — editable, pre-filled from memory. */}
      <Text style={{ fontSize: 12, color: colors.ink2, marginTop: 16, marginBottom: 4 }}>
        {t('antrenor.aerobic.durationLabel')}
      </Text>
      <TextInput
        testID="aerobic-minutes-input"
        accessibilityLabel={t('antrenor.aerobic.durationAriaLabel')}
        inputMode="numeric"
        keyboardType="numeric"
        value={minutesDraft}
        onChangeText={setMinutesDraft}
        style={{
          width: 112,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderWidth: 1,
          borderColor: colors.lineStrong,
          borderRadius: 12,
          backgroundColor: colors.paper,
          color: colors.ink,
          fontSize: 16,
        }}
      />

      {/* Live kcal preview. */}
      <View testID="aerobic-kcal-preview" style={{ marginTop: 12, flexDirection: 'row' }}>
        {kcalPreview != null ? (
          <Pill color={colors.aquaInk}>{t('antrenor.aerobic.kcalPreview', { kcal: kcalPreview })}</Pill>
        ) : (
          <Text style={{ fontSize: 12, color: colors.ink3 }}>{t('antrenor.aerobic.kcalUnknown')}</Text>
        )}
      </View>

      {/* Double-log-per-day confirm. */}
      {confirmAnother && (
        <View
          testID="aerobic-already-logged"
          style={{ marginTop: 16, padding: 12, borderRadius: 12, backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.lineStrong }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
            {t(dateISO === todayIso() ? 'antrenor.aerobic.alreadyLoggedTitle' : 'antrenor.aerobic.alreadyLoggedDayTitle')}
          </Text>
          <Text style={{ fontSize: 12, color: colors.ink2, marginTop: 4 }}>
            {t('antrenor.aerobic.alreadyLoggedBody')}
          </Text>
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
            <PressScale
              testID="aerobic-already-logged-no"
              hitSlop={{ top: 5, bottom: 5 }}
              onPress={() => setConfirmAnother(false)}
              style={{ flex: 1, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 12, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                {t('antrenor.aerobic.alreadyLoggedNo')}
              </Text>
            </PressScale>
            <PressScale
              testID="aerobic-already-logged-yes"
              hitSlop={{ top: 5, bottom: 5 }}
              onPress={commit}
              style={{ flex: 1, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.brick, borderRadius: 12, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onBrick }}>
                {t('antrenor.aerobic.alreadyLoggedYes')}
              </Text>
            </PressScale>
          </View>
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
        <PressScale
          testID="aerobic-logger-cancel"
          hitSlop={{ top: 3, bottom: 3 }}
          onPress={onDone}
          style={{ paddingHorizontal: 20, paddingVertical: 12, backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 12, alignItems: 'center' }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
            {t('antrenor.aerobic.cancelCta')}
          </Text>
        </PressScale>
        <PressScale
          testID="aerobic-logger-save"
          hitSlop={{ top: 3, bottom: 3 }}
          disabled={!minutesValid}
          onPress={handleSave}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingHorizontal: 20,
            paddingVertical: 12,
            backgroundColor: colors.brick,
            borderRadius: 12,
            opacity: minutesValid ? 1 : 0.6,
          }}
        >
          <Check size={16} color={colors.onBrick} />
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>
            {t('antrenor.aerobic.saveCta')}
          </Text>
        </PressScale>
      </View>
    </CoachSurface>
  );
}
