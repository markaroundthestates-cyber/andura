// ══ SCHEDULE DAY PREVIEW SHEET (RN port) ═══════════════════════════════════
// RN twin of src/react/components/Calendar/ScheduleDayPreviewSheet.tsx. Tapping
// a day on the weekly schedule (Calendar7Day) when NOT in edit mode opens this
// bottom sheet. The app has a clock, like the web:
//   - a day that ALREADY HAS a logged session (past or today) → "what you did":
//     the real exercises with the sets actually performed (read-only history);
//   - REST day                     → rest copy (engine not invoked);
//   - PAST training day, no session → honest "missed" state (no proposal);
//   - TODAY/FUTURE training day     → the live engine proposal (getWorkoutForDay),
//     each row expandable to the per-set prescription + "I can't do this"
//     (persistent exclusion, then the proposal recomputes with an alternative).
// Same testIDs as the web (schedule-day-preview-*).

import { useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import { Layers, Clock, ChevronDown, Ban } from 'lucide-react-native';
import {
  getWorkoutForDay,
  resolveSessionTitle,
  dateForWeekdayIndex,
} from '../../../src/react/lib/engineWrappers';
import { excludeExercise } from '../../../src/react/lib/excludeExercise';
import { PressScale } from '../Press';
import type { PlannedWorkoutOutput, PlannedExercise } from '../../../src/react/lib/engineWrappers';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../../src/react/lib/scheduleAdapterAggregate';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import type { LastSessionSummary } from '../../../src/react/stores/workoutStore';
import { localKey } from '../../../src/react/lib/useSessionsByDate';
import type { DayKind } from '../../../src/react/stores/scheduleStore';
import { ExerciseMedia } from '../ExerciseMedia';
import { Kicker } from '../pulse/Kicker';
import { radius, withAlpha } from '../../lib/tokens';
import { useTheme, type ThemeColors } from '../../lib/theme';
import { exercisesUnderLoad, plannedSet } from '../../../src/react/lib/sessionLoad';
import { isPerHandLoad, savedLiftName } from '../../../src/react/lib/exerciseDisplay';
import { t } from '../../../src/i18n/index.js';

interface ScheduleDayPreviewSheetProps {
  /** Open boolean — parent (Calendar7Day) owns it. */
  open: boolean;
  /** Monday-first weekday index 0..6 of the tapped day. null when closed. */
  dayIdx: number | null;
  /** Live schedule kind for that day — drives rest vs training routing. */
  dayKind: DayKind;
  onClose: () => void;
}

// Previewed weekday vs TODAY, compared at LOCAL midnight (same mapping the engine
// uses for the date, same localKey the calendar uses for day matching).
type DayPhase = 'past' | 'today' | 'future';

function classifyPhase(dayIdx: number): DayPhase {
  const previewKey = localKey(dateForWeekdayIndex(dayIdx).getTime());
  const todayKey = localKey(Date.now());
  if (previewKey < todayKey) return 'past';
  if (previewKey > todayKey) return 'future';
  return 'today';
}

// The logged session for the previewed local date (first match), or null.
function findLoggedSession(dayIdx: number): LastSessionSummary | null {
  const previewKey = localKey(dateForWeekdayIndex(dayIdx).getTime());
  const history = useWorkoutStore.getState().sessionsHistory;
  return history.find((s) => localKey(s.ts) === previewKey) ?? null;
}

// Same detail copy as WorkoutPreview: a time/carry hold shows a duration, the rep
// band when the engine carries one, bodyweight-aware.
function exerciseDetail(ex: PlannedExercise): string {
  if (ex.targetSec != null) {
    if (ex.metricType === 'carry') {
      return ex.targetKg > 0
        ? t('workout.preview.exerciseDetailCarryWeighted', { sets: ex.sets, seconds: ex.targetSec, kg: ex.targetKg })
        : t('workout.preview.exerciseDetailCarry', { sets: ex.sets, seconds: ex.targetSec });
    }
    return ex.targetKg > 0
      ? t('workout.preview.exerciseDetailTimeAdded', { sets: ex.sets, seconds: ex.targetSec, kg: ex.targetKg })
      : t('workout.preview.exerciseDetailTime', { sets: ex.sets, seconds: ex.targetSec });
  }
  const reps = ex.repsBand ?? ex.targetReps;
  if (ex.isBodyweight) {
    return ex.targetKg > 0
      ? t('workout.preview.exerciseDetailBodyweightAdded', { sets: ex.sets, kg: ex.targetKg, reps })
      : t('workout.preview.exerciseDetailBodyweight', { sets: ex.sets, reps });
  }
  const key = isPerHandLoad(ex.engineName ?? ex.name)
    ? 'workout.preview.exerciseDetailPerHand'
    : 'workout.preview.exerciseDetail';
  return t(key, { sets: ex.sets, kg: ex.targetKg, reps });
}

// Per-SET label for the expanded detail (same metric gating as the row summary).
function perSetLabel(ex: PlannedExercise, n: number): string {
  if (ex.targetSec != null) {
    return ex.targetKg > 0
      ? t('calendar.dayPreview.plannedSetTimeAdded', { n, seconds: ex.targetSec, kg: ex.targetKg })
      : t('calendar.dayPreview.plannedSetTime', { n, seconds: ex.targetSec });
  }
  const reps = ex.repsBand ?? ex.targetReps;
  const slot = plannedSet(ex, n - 1);
  const shaped = slot.kg !== ex.targetKg || slot.reps !== ex.targetReps;
  return ex.isBodyweight
    ? t('calendar.dayPreview.plannedSetBw', { n, reps })
    : t('calendar.dayPreview.plannedSet', { n, kg: slot.kg, reps: shaped ? slot.reps : reps });
}

// Resolve the localized session title the same way WorkoutPreview does.
function resolveTitle(workout: PlannedWorkoutOutput): string {
  const raw = workout.workoutTitle;
  const engineFallbackSentinel = t('coachToday.engineFallbackTitle');
  const isFallback =
    raw === ENGINE_WORKOUT_TITLE_FALLBACK ||
    raw === 'Antrenament azi' ||
    raw === engineFallbackSentinel;
  return raw && !isFallback ? raw : resolveSessionTitle(workout.sessionType);
}

function IndexBadge({ n }: { n: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        bottom: -4,
        right: -4,
        width: 20,
        height: 20,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.paper,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: withAlpha(colors.brick, 0.16),
      }}
    >
      <Text className="font-mono" style={{ fontSize: 10, fontWeight: '700', color: colors.brick }}>
        {n}
      </Text>
    </View>
  );
}

const listStyle = (colors: ThemeColors) => ({
  backgroundColor: colors.surface.base,
  borderWidth: 1,
  borderColor: colors.line,
  borderRadius: radius.DEFAULT,
  overflow: 'hidden' as const,
  marginBottom: 16,
});

export function ScheduleDayPreviewSheet({
  open,
  dayIdx,
  dayKind,
  onClose,
}: ScheduleDayPreviewSheetProps): React.JSX.Element | null {
  const { colors } = useTheme();
  const [workout, setWorkout] = useState<PlannedWorkoutOutput | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [loggedSession, setLoggedSession] = useState<LastSessionSummary | null>(null);
  // Which proposed row is expanded (per-set detail + "can't do"). null = none.
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  // Bumped after an exclusion to recompute the proposal with an alternative.
  const [reloadKey, setReloadKey] = useState<number>(0);
  // Name of the exercise just excluded (transient confirmation).
  const [swappedName, setSwappedName] = useState<string | null>(null);

  const phase: DayPhase | null = dayIdx === null ? null : classifyPhase(dayIdx);
  const isPast = phase === 'past';

  useEffect(() => {
    if (!open || dayIdx === null) return;
    // A day that already has a logged session shows what was done (today included).
    const done = classifyPhase(dayIdx) === 'future' ? null : findLoggedSession(dayIdx);
    if (done) {
      setWorkout(null);
      setLoggedSession(done);
      setLoading(false);
      return;
    }
    if (dayKind === 'rest' || classifyPhase(dayIdx) === 'past') {
      // Rest: nothing to propose. Past training day with no session: missed —
      // the live proposal engine is deliberately NOT invoked for the past.
      setWorkout(null);
      setLoggedSession(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setWorkout(null);
    setLoggedSession(null);
    getWorkoutForDay(dayIdx)
      .then((w) => {
        if (!cancelled) {
          setWorkout(w);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWorkout(null);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, dayIdx, dayKind, reloadKey]);

  // Reset the expand + swap confirmation when the day changes or the sheet opens/
  // closes (not on a reloadKey recompute — the confirmation must survive it).
  useEffect(() => {
    setExpandedIdx(null);
    setSwappedName(null);
  }, [dayIdx, open]);

  function handleCantDo(ex: PlannedExercise): void {
    excludeExercise(ex.engineName ?? ex.name, ex.name, 'calendar', () => {
      setSwappedName(null);
      setReloadKey((k) => k + 1);
    });
    setSwappedName(ex.name);
    setExpandedIdx(null);
    setReloadKey((k) => k + 1);
  }

  if (!open || dayIdx === null) return null;

  const isRest = dayKind === 'rest';
  const date = dateForWeekdayIndex(dayIdx);
  const kindLabel = isRest
    ? t('calendar.dayPreview.restKind')
    : t('calendar.dayPreview.trainingKind');
  // The kg the session will ask for (a deload week runs lighter than the plan's target).
  const exercises = workout ? exercisesUnderLoad(workout.exercises, workout.intensityMod, workout) : [];
  const hasSession = !isRest && !isPast && workout !== null && exercises.length > 0;
  const loggedExercises = loggedSession?.exercises ?? [];
  const hasLogged = loggedSession !== null && loggedExercises.length > 0;
  const isMissed = isPast && !isRest && !hasLogged;

  const bodyText = { fontSize: 14, lineHeight: 21, color: colors.ink2, marginTop: 8 } as const;
  const titleText = { fontSize: 20, fontWeight: '700' as const, color: colors.ink, marginTop: 4 };

  return (
    <OverlayModal visible={open} onRequestClose={onClose}>
      {/* The backdrop is a SIBLING behind the sheet, not its parent: a ScrollView inside a
          Pressable waits for the JS responder, so the list did not scroll while the JS
          thread was busy composing (A13 2026-12-19). */}
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID="schedule-day-preview-backdrop"
          accessible={false}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
        />
        <View style={{ maxHeight: '80%' }}>
        <View
          testID="schedule-day-preview-sheet"
          accessibilityViewIsModal
          accessibilityLabel={t('calendar.dayPreview.ariaLabel')}
          style={{
            backgroundColor: colors.paper,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            padding: 20,
            flexShrink: 1,
          }}
        >
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            {/* The sheet covers the week strip: this line alone says which day is open. */}
            <Text
              testID="schedule-day-preview-day"
              accessibilityRole="header"
              className="font-display"
              style={{ fontSize: 22, fontWeight: '700', color: colors.brick, marginBottom: 4 }}
            >
              {`${t(`weekdays.full.${date.getDay()}`)}, ${date.getDate()} ${t(`months.fullGenitive.${date.getMonth()}`)}`}
            </Text>
            <Kicker color={colors.olive}>{kindLabel}</Kicker>

            {hasSession && (
              <Text testID="schedule-day-preview-title" className="font-display" style={titleText}>
                {resolveTitle(workout)}
              </Text>
            )}

            {/* Logged session — "what you did" + the real session title. */}
            {hasLogged && (
              <>
                <View style={{ marginTop: 4 }}>
                  <Kicker color={colors.aquaInk}>{t('calendar.dayPreview.doneTitle')}</Kicker>
                </View>
                <Text testID="schedule-day-preview-done-title" className="font-display" style={titleText}>
                  {loggedSession.title}
                </Text>
              </>
            )}

            {/* Meta row (count + duration range) — only for a real proposed session. */}
            {hasSession && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 8, marginBottom: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Layers size={14} color={colors.ink2} />
                  <Text style={{ fontSize: 14, color: colors.ink2 }}>
                    {t('calendar.dayPreview.metaCount', { n: exercises.length })}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Clock size={14} color={colors.ink2} />
                  <Text style={{ fontSize: 14, color: colors.ink2 }}>
                    {t('calendar.dayPreview.metaDurationRange', {
                      lo: Math.max(0, workout.estimatedDuration - 10),
                      hi: workout.estimatedDuration + 10,
                    })}
                  </Text>
                </View>
              </View>
            )}

            {isRest && !hasLogged && (
              <Text testID="schedule-day-preview-rest" style={bodyText}>
                {t('calendar.dayPreview.restBody')}
              </Text>
            )}

            {!isRest && !isPast && loading && (
              <Text
                testID="schedule-day-preview-loading"
                accessibilityLiveRegion="polite"
                style={{ ...bodyText, fontStyle: 'italic', color: colors.ink3 }}
              >
                {t('workout.preview.loading')}
              </Text>
            )}

            {!isRest && !isPast && !loading && !hasSession && !hasLogged && (
              <Text testID="schedule-day-preview-empty" style={bodyText}>
                {t('calendar.dayPreview.emptyBody')}
              </Text>
            )}

            {isMissed && (
              <Text testID="schedule-day-preview-missed" style={bodyText}>
                {t('calendar.dayPreview.missed')}
              </Text>
            )}

            {/* PROPOSED list — tap a row for the per-set detail + "I can't do this". */}
            {hasSession && (
              <>
                <View style={{ marginTop: 12, marginBottom: 8 }}>
                  <Kicker>{t('calendar.dayPreview.exercisesHeading')}</Kicker>
                </View>
                <View testID="schedule-day-preview-list" style={listStyle(colors)}>
                  {exercises.map((ex, i) => {
                    const isOpen = expandedIdx === i;
                    const setCount = Number.isFinite(ex.sets) && ex.sets > 0 ? ex.sets : 1;
                    return (
                      <View
                        key={ex.id}
                        testID="schedule-day-preview-exercise"
                        style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.line }}
                      >
                        <PressScale
                          testID={`schedule-day-preview-exercise-toggle-${i}`}
                          hitSlop={{ top: 2, bottom: 2 }}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isOpen }}
                          onPress={() => setExpandedIdx(isOpen ? null : i)}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 44 }}
                        >
                          <View style={{ position: 'relative' }}>
                            <ExerciseMedia
                              engineName={ex.engineName ?? ex.name}
                              variant="thumbnail"
                              testId={`schedule-day-preview-media-${i}`}
                            />
                            <IndexBadge n={i + 1} />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                              {ex.name}
                            </Text>
                            {ex.sub && (
                              <Text style={{ fontSize: 12, color: colors.ink3, marginTop: 2 }}>{ex.sub}</Text>
                            )}
                            <Text className="font-mono" style={{ fontSize: 12, color: colors.ink3, marginTop: 2 }}>
                              {exerciseDetail(ex)}
                            </Text>
                          </View>
                          <View style={{ transform: [{ rotate: isOpen ? '180deg' : '0deg' }] }}>
                            <ChevronDown size={16} color={colors.ink3} />
                          </View>
                        </PressScale>
                        {isOpen && (
                          <View testID={`schedule-day-preview-detail-${i}`} style={{ paddingHorizontal: 12, paddingBottom: 12, marginTop: -4 }}>
                            <View style={{ marginBottom: 6 }}>
                              <Kicker>{t('calendar.dayPreview.perSetHeading')}</Kicker>
                            </View>
                            <View style={{ gap: 2, marginBottom: 12 }}>
                              {Array.from({ length: setCount }, (_, si) => (
                                <Text
                                  key={si}
                                  testID={`schedule-day-preview-set-${i}-${si}`}
                                  className="font-mono"
                                  style={{ fontSize: 12, color: colors.ink2 }}
                                >
                                  {perSetLabel(ex, si + 1)}
                                </Text>
                              ))}
                            </View>
                            <PressScale
                              testID={`schedule-day-preview-cantdo-${i}`}
                              hitSlop={{ top: 2, bottom: 2 }}
                              accessibilityRole="button"
                              onPress={() => handleCantDo(ex)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 6,
                                paddingVertical: 10,
                                minHeight: 44,
                                borderRadius: radius.sm,
                                borderWidth: 1,
                                borderColor: colors.line,
                                backgroundColor: colors.surface.base,
                              }}
                            >
                              <Ban size={16} color={colors.emberInk} />
                              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.emberInk }}>
                                {t('calendar.dayPreview.cantDo')}
                              </Text>
                            </PressScale>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
                {swappedName && (
                  <Text
                    testID="schedule-day-preview-swapped"
                    accessibilityLiveRegion="polite"
                    style={{ fontSize: 14, lineHeight: 21, color: colors.ink2, marginBottom: 12 }}
                  >
                    {t('calendar.dayPreview.swapped', { name: swappedName })}
                  </Text>
                )}
                <Text
                  testID="schedule-day-preview-live-note"
                  style={{ fontSize: 14, fontStyle: 'italic', lineHeight: 21, color: colors.ink3, marginBottom: 12 }}
                >
                  {t('calendar.dayPreview.liveNote')}
                </Text>
              </>
            )}

            {/* Logged session — the REAL exercises with the sets actually performed. */}
            {hasLogged && (
              <>
                <View style={{ marginTop: 12, marginBottom: 8 }}>
                  <Kicker>{t('calendar.dayPreview.performedHeading')}</Kicker>
                </View>
                <View testID="schedule-day-preview-logged-list" style={listStyle(colors)}>
                  {loggedExercises.map((ex, i) => (
                    <View
                      key={ex.exerciseId}
                      testID="schedule-day-preview-logged-exercise"
                      style={{
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        gap: 12,
                        padding: 12,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: colors.line,
                      }}
                    >
                      <View style={{ position: 'relative' }}>
                        <ExerciseMedia
                          engineName={ex.engineName ?? ex.exerciseName}
                          variant="thumbnail"
                          testId={`schedule-day-preview-logged-media-${i}`}
                        />
                        <IndexBadge n={i + 1} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                          {savedLiftName(ex.exerciseName, ex.engineName)}
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 2, marginTop: 2 }}>
                          {ex.sets.map((s, si) => (
                            <Text
                              key={si}
                              testID="schedule-day-preview-logged-set"
                              className="font-mono"
                              style={{ fontSize: 12, color: colors.ink3 }}
                            >
                              {t('calendar.dayPreview.performedSet', { kg: s.kg, reps: s.reps })}
                            </Text>
                          ))}
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              </>
            )}

            <PressScale
              testID="schedule-day-preview-close"
              hitSlop={{ top: 2, bottom: 2 }}
              accessibilityRole="button"
              onPress={onClose}
              style={{ marginTop: 4, paddingVertical: 10, minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={{ textAlign: 'center', fontSize: 14, color: colors.ink2 }}>
                {t('calendar.dayPreview.closeCta')}
              </Text>
            </PressScale>
          </ScrollView>
        </View>
        </View>
      </View>
    </OverlayModal>
  );
}
