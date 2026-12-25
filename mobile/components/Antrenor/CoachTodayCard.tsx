// ══ COACH TODAY CARD (RN port) — Workout Mode ═════════════════════════════
// RN twin of src/react/components/Antrenor/CoachTodayCard.tsx. The big "today's
// session" card on the Antrenor home. ALL engine/store logic is kept 1:1 (the
// title/quote/lagging/why/calibration/return derivations, the today-session
// double-log guard, the reveal options). Only the markup is RN.
//
// Web→RN notes:
//   - Navigation: react-router useNavigate → mobile/lib/nav gotoReplace-style
//     goto(); the override link routes to 'schedule-override' identically.
//   - haptic(): the web motion.ts haptic is window/navigator-guarded so it is a
//     safe no-op under RN today; W-Final swaps it for expo-haptics (FLAG).
//   - The volt glow corner (.coach-glow) + pulse-grad-bg/pulse-shine gradient
//     CTA shimmer are dropped/approximated (FIDELITY FLAG, design-polish wave):
//     the Start CTA uses the volt→aqua LinearGradient fill (the signature look).
//   - Ripple is the W2b RN Ripple (android_ripple — no inline overlay).

import { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Clock, Layers, Dumbbell, ArrowRight, CheckCircle2, Trash2, Plus, Sparkles } from 'lucide-react-native';
import { router } from 'expo-router';
import { tod, todTs } from '../../../src/db.js';
import type { PlannedWorkoutOutput } from '../../../src/react/lib/engineWrappers';
import * as engineWrappers from '../../../src/react/lib/engineWrappers';
import { coachPick } from '../../../src/react/lib/coachVoice';
import { composeCoachInsight, getPlanAllocationByGroup, leadCoachInsight } from '../../../src/react/lib/coachInsight';
import { BIG11_EN_TO_RO_MAP } from '../../../src/engine/periodization/constants.js';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../../src/react/lib/scheduleAdapterAggregate';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { haptic } from '../../lib/motion';
import { PressScale } from '../Press';
import { PulseButton } from '../pulse/PulseButton';
import { SignatureButton } from '../signature';
import { CoachKicker, CoachSurface, useSignatureOn } from './CoachSurface';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { gotoPath } from '../../lib/nav';
import { useTutorialAnchor } from '../Tutorial/anchors';
import { sessionShortTitle } from '../../lib/sessionShortTitle';
import { getCurrentLocale, t } from '../../../src/i18n/index.js';

interface Props {
  onStart: () => void;
  workout?: PlannedWorkoutOutput | null;
  /** Signature: the day title is the Coach hero's, not repeated in the card. */
  titleInHero?: boolean;
}

/** Title of today's session: the engine's, or the session type's, or the generic one. */
export function coachTodayTitle(workout: PlannedWorkoutOutput | null | undefined): string {
  const rawWorkoutTitle = workout?.workoutTitle;
  const isEngineFallback =
    rawWorkoutTitle === ENGINE_WORKOUT_TITLE_FALLBACK ||
    rawWorkoutTitle === 'Antrenament azi' ||
    rawWorkoutTitle === t('coachToday.engineFallbackTitle');
  const sessionType = workout?.sessionType;
  return rawWorkoutTitle && !isEngineFallback
    ? rawWorkoutTitle
    : sessionType
      ? engineWrappers.resolveSessionTitle?.(sessionType) ?? t('coachToday.fallbackTitle')
      : t('coachToday.fallbackTitle');
}

function formatDaysSince(hours: number, days: number): string {
  if (hours < 24) return t('coachToday.daysSince.hoursFmt', { n: Math.max(1, Math.round(hours)) });
  if (days <= 1) return t('coachToday.daysSince.yesterday');
  if (days <= 6) return t('coachToday.daysSince.daysFmt', { n: days });
  return t('coachToday.daysSince.lastWeek');
}

export function CoachTodayCard({ onStart, workout, titleInHero = false }: Props): React.JSX.Element {
  const { colors } = useTheme();
  const signature = useSignatureOn();
  const startCtaAnchor = useTutorialAnchor('coach-today-start-cta');
  const sessionType = workout?.sessionType;
  const title = coachTodayTitle(workout);
  const duration = workout?.estimatedDuration ?? 0;
  const exerciseCount = workout?.exerciseCount ?? 0;
  const intensityMod = workout?.intensityMod ?? 'normal';
  const intensityLabel = t(`coachToday.intensity.${intensityMod}`);

  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  // LOCAL date (db.js tod), as on the PWA: the quote recomputes at local midnight.
  const todayDate = tod();
  const planAllocation = useMemo(
    () => getPlanAllocationByGroup(workout?.exercises),
    [workout?.exercises],
  );
  const coachQuote = useMemo<string>(() => {
    try {
      const dynamic =
        engineWrappers.getCoachTodayQuote?.(planAllocation.allocatedGroups) ?? null;
      if (dynamic !== null) {
        const whenLabel = formatDaysSince(dynamic.elapsedHours, dynamic.daysSince);
        return t('coachToday.recoveredQuote', { group: dynamic.recoveredLabel, when: whenLabel });
      }
    } catch {
    }
    return coachPick('preview', undefined, 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read by the engine from the store
  }, [sessionsHistory, todayDate, planAllocation]);
  const recoveryCutGroupsRo = useMemo<Set<string>>(
    () =>
      new Set<string>(
        (workout?.coachAdaptations ?? [])
          .filter((a) => a?.kind === 'recovery-cut' && typeof a.group === 'string')
          .map((a) => a.group as string),
      ),
    [workout?.coachAdaptations],
  );
  const laggingSignal = useMemo<string | null>(() => {
    try {
      return engineWrappers.getLaggingSignal?.(planAllocation, recoveryCutGroupsRo) ?? null;
    } catch {
      return null;
    }
  }, [planAllocation, recoveryCutGroupsRo]);

  const calibrationSig = useMemo(() => {
    try {
      return engineWrappers.getCalibrationMaturity?.() ?? null;
    } catch {
      return null;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read by the engine from the store
  }, [sessionsHistory]);
  const calibrationImmature = calibrationSig !== null;

  const coachWhyLine = useMemo<string | null>(() => {
    try {
      return composeCoachInsight(workout?.coachAdaptations, {
        allocation: planAllocation,
        calibrationImmature,
      });
    } catch {
      return null;
    }
  }, [workout?.coachAdaptations, planAllocation, calibrationImmature]);

  const leadInsight = useMemo(() => {
    try {
      return leadCoachInsight(workout?.coachAdaptations, { allocation: planAllocation, calibrationImmature });
    } catch {
      return null;
    }
  }, [workout?.coachAdaptations, planAllocation, calibrationImmature]);

  const calibrationLine = calibrationSig == null ? null
    : calibrationSig.sessionsCount === 0 ? t('coachCalibration.first')
    : calibrationSig.sessionsToNext != null
      ? t('coachCalibration.withCount')
      : t('coachCalibration.noCount');

  const returnLine = useMemo<string | null>(() => {
    try {
      const sig = engineWrappers.getReturnAfterMissSignal?.() ?? null;
      if (sig === null) return null;
      return sig.missedDays === 1
        ? t('coachReturn.line_one')
        : t('coachReturn.line_other', { n: sig.missedDays });
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsHistory]);

  // Intra-week make-up note (PWA parity) — names the groups the engine ADDED to
  // today's session to catch up on the week; gentler "behind" note otherwise.
  // Same gates as the PWA: suppressed on a deload day, only groups today's plan
  // trains, never a group that is recovery-cut today. Pure derivation.
  const weekMakeupNote = useMemo<string | null>(() => {
    try {
      const mk = workout?.weekMakeup;
      if (!mk) return null;
      const isDeloadToday = (workout?.coachAdaptations ?? []).some((a) => a?.kind === 'deload');
      if (isDeloadToday) return null;
      const labelOf = (g: string): string => {
        const k = `coachToday.weekMakeup.label.${g}`;
        const label = t(k);
        return label === k ? g : label;
      };
      const allocated = planAllocation.allocatedGroups;
      const toRo = (enGroup: string): string =>
        (BIG11_EN_TO_RO_MAP as Record<string, string>)[enGroup] ?? enGroup;
      const positive = (m: Record<string, number>): string[] =>
        Object.entries(m)
          .filter(([, v]) => typeof v === 'number' && v > 0)
          .map(([g]) => g)
          .filter((g) => allocated.has(toRo(g)))
          .filter((g) => !recoveryCutGroupsRo.has(toRo(g)));
      const joinGroups = (groups: string[]): string =>
        groups.map(labelOf).join(t('coachToday.weekMakeup.groupsJoin'));
      const added = positive(mk.added ?? {});
      if (added.length >= 3) return t('coachToday.weekMakeup.addedMany');
      if (added.length >= 1) return t('coachToday.weekMakeup.added', { groups: joinGroups(added) });
      const behind = positive(mk.behind ?? {});
      if (behind.length >= 1 && behind.length < 3) {
        return t('coachToday.weekMakeup.behind', { groups: joinGroups(behind) });
      }
      return null;
    } catch {
      return null;
    }
  }, [workout?.weekMakeup, workout?.coachAdaptations, recoveryCutGroupsRo, planAllocation]);

  const todaySession = useMemo(
    () =>
      sessionsHistory.find(
        (s) => Number.isFinite(s.ts) && todTs(s.ts) === todTs(Date.now()),
      ) ?? null,
    [sessionsHistory],
  );
  const deleteSession = useWorkoutStore((s) => s.deleteSession);
  const completed = signature && todaySession;
  const dayName = completed ? sessionShortTitle(completed) : '';
  const ro = signature && getCurrentLocale() === 'ro';
  const [traceOpen, setTraceOpen] = useState(false);
  const trace = Array.isArray(workout?.decisionTrace) ? workout.decisionTrace : [];
  const [revealOptions, setRevealOptions] = useState(false);
  // Signature shows one line, the one that matters most (a lighter day first), and keeps
  // the rest behind "Why today's plan". The standard theme lists every note.
  const eases = leadInsight?.kind === 'deload' || leadInsight?.kind === 'recovery-cut';
  const leadLine = (eases ? leadInsight.line : null)
    ?? (returnLine ? t('coachReturn.short') : null)
    ?? leadInsight?.line ?? laggingSignal ?? weekMakeupNote ?? coachQuote;
  const hasNotes = Boolean(coachWhyLine || laggingSignal || calibrationLine || returnLine || weekMakeupNote);

  const handleDeleteToday = (): void => {
    if (todaySession) deleteSession(todaySession.ts);
    setRevealOptions(false);
  };

  // The PWA hands the scheduled session type to ScheduleOverride (location
  // state); the native screen reads it from the route params.
  const handleOverride = (): void => {
    router.push({
      pathname: gotoPath('schedule-override'),
      params: sessionType ? { scheduledSessionType: sessionType } : {},
    } as never);
  };

  // Honest +/-10 min band around the estimate, floored at 0 — same as the PWA.
  const minLow = Math.max(0, duration - 10);
  const minHigh = duration + 10;
  const metaRow = (
    <View style={{ flexDirection: 'row', gap: 10, marginTop: 14, alignItems: 'flex-start' }}>
      <View style={{ flex: 0.78, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Clock size={14} color={colors.ink3} />
        <Text testID="coach-today-duration" style={{ fontFamily: 'Manrope', fontSize: 14, lineHeight: 20, color: colors.ink3, flexShrink: 1 }}>
          {t('coachToday.durationRange', { lo: minLow, hi: minHigh })}
        </Text>
      </View>
      <View style={{ flex: 0.92, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Layers size={14} color={colors.ink3} />
        <Text style={{ fontFamily: 'Manrope', fontSize: 14, lineHeight: 20, color: colors.ink3, flexShrink: 1 }}>
          {t(exerciseCount === 1 ? 'coachToday.exercisesCount_one' : 'coachToday.exercisesCount_other', { n: exerciseCount })}
        </Text>
      </View>
      <View testID="coach-today-intensity" style={{ flex: 1.30, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Dumbbell size={14} color={colors.ink3} />
        <Text style={{ fontFamily: 'Manrope', fontSize: 14, lineHeight: 20, color: colors.ink3, flexShrink: 1 }}>{intensityLabel}</Text>
      </View>
    </View>
  );

  // Shares fit "Standard" / "Ridicata" whole at 360 dp; Android cuts instead of shrinking.
  const stat = (value: string, label: string, testID: string, share: number): React.JSX.Element => (
    <View testID={testID} accessible accessibilityLabel={`${value} ${label}`} style={{ flex: share }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: 'SpaceGrotesk-Bold', fontSize: 20, lineHeight: 26, color: colors.ink }}>{value}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: 'Manrope', fontSize: 12, lineHeight: 17, color: colors.ink2 }}>{label}</Text>
    </View>
  );
  const divider = <View style={{ width: 1, marginVertical: 4, backgroundColor: colors.lineStrong }} />;
  const exercisesLabel = t(exerciseCount === 1 ? 'coachToday.exercisesCount_one' : 'coachToday.exercisesCount_other', { n: exerciseCount })
    .replace(String(exerciseCount), '').trim();
  const statRow = (
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 10 }}>
      {stat(`${minLow}-${minHigh}`, t('coachToday.stats.minutes'), 'coach-today-duration', 1.05)}
      {divider}
      {stat(String(exerciseCount), exercisesLabel, 'coach-today-exercises', 0.72)}
      {divider}
      {stat(t(`coachToday.stats.${intensityMod}`), t('coachToday.stats.intensity'), 'coach-today-intensity', 1.33)}
    </View>
  );

  const lagging = laggingSignal && (
    <Text
      testID="coach-today-lagging"
      className="font-serif"
      style={{
        fontFamily: 'SpaceGrotesk-Medium',
        fontStyle: 'italic',
        marginTop: 8,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: withAlpha(colors.accent.ember, 0.35),
        fontSize: 12,
        lineHeight: 17,
        color: colors.quoteWarn,
      }}
    >
      {`“${laggingSignal}”`}
    </Text>
  );
  const notes = (
    <>
      {coachWhyLine && (
        <View testID="coach-why-line" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 14 }}>
          <Sparkles size={16} color={colors.olive} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontFamily: 'Manrope', fontSize: 14, lineHeight: 22, color: colors.ink2 }}>{coachWhyLine}</Text>
        </View>
      )}
      {calibrationLine && (
        <View testID="coach-calibration-line" style={{ marginTop: 8 }}>
          <Text style={{ fontFamily: 'Manrope', fontSize: 12, lineHeight: 17, color: colors.ink3 }}>{calibrationLine}</Text>
        </View>
      )}
      {returnLine && (
        <View testID="coach-return-line" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10 }}>
          <Sparkles size={16} color={colors.aquaInk} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontFamily: 'Manrope', fontSize: 14, lineHeight: 21, color: colors.ink2 }}>{returnLine}</Text>
        </View>
      )}
      {weekMakeupNote && (
        <View testID="coach-week-makeup-note" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10 }}>
          <Sparkles size={16} color={colors.aquaInk} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontFamily: 'Manrope', fontSize: 14, lineHeight: 21, color: colors.ink2 }}>{weekMakeupNote}</Text>
        </View>
      )}
    </>
  );

  return (
    <CoachSurface
      glow="volt"
      seal
      style={{ marginBottom: 10 }}
      inner={{ padding: 18 }}
      accessibilityLabel={t('coachToday.ariaLabel')}
    >
      {completed && (
        <View>
          <CoachKicker color={colors.olive}>{ro ? 'Antrenament finalizat' : 'Workout complete'}</CoachKicker>
          <Text style={{ color: colors.ink, fontFamily: 'SpaceGrotesk-Bold', fontSize: 19, marginVertical: 10 }}>
            {dayName}
          </Text>
          <Text style={{ color: colors.ink2, fontSize: 14, marginBottom: 14 }}>{completed.meta}</Text>
          <SignatureButton testID="focus-summary" label={ro ? 'Vezi rezumatul' : 'View summary'}
            onPress={() => router.push(`/app/istoric/${completed.ts}?from=antrenor` as never)} />
        </View>
      )}
      {!completed && (<>
      <CoachKicker color={colors.olive}>{t('coachToday.kicker')}</CoachKicker>
      {!(signature && titleInHero) && (
        <Text testID="coach-today-title" className="font-display" style={{ fontSize: 22, fontFamily: 'SpaceGrotesk-Bold', lineHeight: 28, marginTop: 6, color: colors.ink }}>
          {title}
        </Text>
      )}
      {signature ? (
        <>
          {/* No plan (yet): the row keeps its place, without numbers nobody computed. */}
          {workout ? statRow : <View style={{ height: 53 }} />}
          <Text testID="coach-today-lead" style={{ fontFamily: 'Manrope-Medium', fontSize: 14, lineHeight: 20, marginTop: 12, color: colors.ink }}>
            {leadLine}
          </Text>
        </>
      ) : (
      <Text
        testID="coach-today-quote"
        className="font-serif"
        style={{
          fontFamily: 'SpaceGrotesk-Medium',
          fontStyle: 'italic',
          marginTop: 8,
          lineHeight: 23,
          letterSpacing: -0.1,
          fontSize: 15,
          color: colors.quote,
        }}
      >
        {`“${coachQuote}”`}
      </Text>
      )}
      </>)}
      {/* After a logged session (Focus) the plan's quote and meta give way to the real numbers
          above; the coach's warnings and notes below stay in both states. */}
      {!signature && lagging}
      {!completed && !signature && (workout ? metaRow : <View style={{ height: 34 }} />)}
      {!signature && notes}
      {(trace.length > 0 || (signature && hasNotes)) && (
        <View testID="coach-today-trace" style={{ marginTop: signature ? 2 : 14 }}>
          <PressScale accessibilityRole="button" accessibilityState={{ expanded: traceOpen }}
            accessibilityLabel={t('coachToday.decisionTrace.ariaLabel')}
            onPress={() => setTraceOpen((open) => !open)}
            style={signature ? { minHeight: 48, justifyContent: 'center' } : undefined}>
            <Text style={{ fontFamily: 'Manrope-Medium', fontSize: 12, color: colors.ink3 }}>
              {t('coachToday.decisionTrace.toggle')}
            </Text>
          </PressScale>
          {signature && traceOpen && lagging}
          {signature && traceOpen && notes}
          {traceOpen && trace.map((entry, i) => {
            const key = 'coachToday.decisionTrace.factor.' + entry.factor;
            const label = t(key);
            return (
              <View key={i} style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                <Text style={{ fontFamily: 'Manrope-Medium', color: colors.ink2, fontSize: 12 }}>{label === key ? entry.factor : label}</Text>
                <Text style={{ fontFamily: 'Manrope', color: colors.ink3, fontSize: 12, flex: 1 }}>{String(entry.value)}</Text>
              </View>
            );
          })}
        </View>
      )}
      {todaySession ? (
        <View style={{ marginTop: 16 }}>
          <PressScale
            testID="coach-session-logged"
            accessibilityState={{ expanded: revealOptions }}
            onPress={() => {
              haptic(12);
              setRevealOptions((v) => !v);
            }}
            style={{
              borderWidth: 1,
              borderColor: withAlpha(colors.accent.volt, 0.45),
              backgroundColor: withAlpha(colors.accent.volt, 0.11),
              borderRadius: 999,
              paddingVertical: 15,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <CheckCircle2 size={18} color={colors.olive} />
            <Text style={{ fontSize: 16, fontFamily: 'Manrope-SemiBold', color: colors.olive, lineHeight: 24 }}>
              {signature ? (ro ? 'Optiuni sesiune' : 'Session options') : t('coachToday.sessionLogged')}
            </Text>
          </PressScale>
          {revealOptions && (
            <Animated.View entering={FadeInDown.duration(180)} style={{ gap: 10, marginTop: 10 }}>
              <PressScale
                testID="coach-session-delete"
                hitSlop={{ top: 3, bottom: 3 }}
                onPress={handleDeleteToday}
                style={{
                  borderWidth: 1,
                  borderColor: withAlpha(colors.accent.ember, 0.45),
                  borderRadius: 999,
                  paddingVertical: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Trash2 size={16} color={colors.emberInk} />
                <Text style={{ fontSize: 14, fontFamily: 'Manrope-SemiBold', color: colors.emberInk }}>
                  {t('coachToday.deleteSessionToday')}
                </Text>
              </PressScale>
              <PressScale
                testID="coach-session-add-second"
                hitSlop={{ top: 3, bottom: 3 }}
                onPress={() => {
                  haptic(12);
                  onStart();
                }}
                style={{
                  borderWidth: 1,
                  borderColor: colors.lineStrong,
                  borderRadius: 999,
                  paddingVertical: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Plus size={16} color={colors.ink2} />
                <Text style={{ fontSize: 14, fontFamily: 'Manrope-SemiBold', color: colors.ink2 }}>
                  {t('coachToday.addSecondToday')}
                </Text>
              </PressScale>
            </Animated.View>
          )}
        </View>
      ) : (
        <>
          <View ref={startCtaAnchor} collapsable={false} style={{ marginTop: 16 }}>
            {signature ? (
              <SignatureButton
                testID="coach-today-start-cta"
                label={t('coachToday.startCta')}
                onPress={() => {
                  haptic(12);
                  onStart();
                }}
              />
            ) : (
              <PulseButton
                testID="coach-today-start-cta"
                label={t('coachToday.startCta')}
                trailingIcon={<ArrowRight size={18} color={colors.onAccent} />}
                onPress={() => {
                  haptic(12);
                  onStart();
                }}
                style={{ borderRadius: 999 }}
              />
            )}
          </View>
          <PressScale
            testID="coach-today-override"
            onPress={handleOverride}
            style={signature ? { marginTop: 4, minHeight: 48, alignItems: 'center', justifyContent: 'center' } : { marginTop: 10, alignItems: 'center' }}
          >
            <Text style={{ fontFamily: 'Manrope', fontSize: 14, color: colors.ink3, textDecorationLine: 'underline' }}>
              {t('coachToday.overrideCta')}
            </Text>
          </PressScale>
        </>
      )}
    </CoachSurface>
  );
}
