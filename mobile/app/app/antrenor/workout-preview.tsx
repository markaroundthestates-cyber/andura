// ══ WORKOUT PREVIEW (RN port, route '/app/antrenor/workout-preview') ══════
// 1:1 RN twin of src/react/routes/screens/antrenor/WorkoutPreview.tsx:
//   - Store-first sessionEnergy + timeBudgetMin
//   - todayIsRest (`trainOnRestDay: true`), differentMuscleCluster, livePlan
//   - setSessionPlanOptions + startLiveSession(workout, trainWith) on Start
//   - Bundled offline ExerciseMedia thumbnails + warmup ramp under exercise #1
//   - Tempo cue row, honest empty state (no fake Push demo list), per-hand /
//     metric / bodyweight / repsBand detail labels
//   - Translucent glass over AuroraBackground + dynamic theme accent

import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View, Text, ActivityIndicator } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Animated from 'react-native-reanimated';
import { Clock, Layers, TrendingUp, Flame, Check, Zap } from 'lucide-react-native';
import { gotoPath, goBack } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { useEntrance } from '../../../lib/motion';
import { isPerHandLoad, toExerciseDisplay } from '../../../../src/react/lib/exerciseDisplay';
import { answerProposal, startedWith } from '../../../../src/engine/liftProposalStorage.js';
import { coachPick } from '../../../../src/react/lib/coachVoice';
import { getTodayWorkout, resolveSessionTitle } from '../../../../src/react/lib/engineWrappers';
import { leftForNextText } from '../../../../src/react/lib/leftForNext';
import { pickedMinutes } from '../../../../src/react/lib/pickedTime';
import type { PlannedWorkoutOutput } from '../../../../src/react/lib/engineWrappers';
import { ENGINE_WORKOUT_TITLE_FALLBACK, computePlannedVolumeKg } from '../../../../src/react/lib/scheduleAdapterAggregate';
import { exercisesUnderLoad, warmupUnderLoad } from '../../../../src/react/lib/sessionLoad';
import { recomposeWithBusyTypes } from '../../../../src/react/lib/substitution';
import { ExerciseMedia } from '../../../components/ExerciseMedia';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { useScheduleStore } from '../../../../src/react/stores/scheduleStore';
import type { LivePlan, SessionPlanOptions } from '../../../../src/react/stores/workoutStore';
import { holdInvite, leaveLive, markInviteAnswered, startLiveSession } from '../../../../src/react/lib/liveSession';
import { useGym } from '../../../components/skins/GymScene';
import { SkinStrip } from '../../../components/skins/SkinLoop';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { CoachKicker, CoachSurface, useSignatureOn } from '../../../components/Antrenor/CoachSurface';
import { WhatChanged } from '../../../components/Antrenor/WhatChanged';
import { DisplayTitle, SignatureButton } from '../../../components/signature';
import { withAlpha } from '../../../lib/tokens';
import { useTheme, themeInk } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

type IntensityMod = 'plus' | 'normal' | 'minus';

interface IntensityBanner {
  accent: 'volt' | 'aqua' | 'ember';
  msg: string;
}

// What really happens to the weights: an adjusted day lists scaled kg, the energy check
// alone never moves them (it only counts in the number of sets).
function bannerFor(load: IntensityMod, adjustedByUser: boolean, energy: IntensityMod, lowered: boolean): IntensityBanner {
  if (load === 'plus') {
    return { accent: 'volt', msg: t('workout.preview.intensityBanner.plus') };
  }
  if (load === 'minus') {
    const key = !lowered ? 'minusSame' : adjustedByUser ? 'minus' : 'deload';
    return { accent: 'ember', msg: t(`workout.preview.intensityBanner.${key}`) };
  }
  if (energy === 'plus') {
    return { accent: 'volt', msg: t('workout.preview.intensityBanner.energyHigh') };
  }
  if (energy === 'minus') {
    return { accent: 'ember', msg: t('workout.preview.intensityBanner.energyLow') };
  }
  return { accent: 'aqua', msg: t('workout.preview.intensityBanner.normal') };
}

function formatVolume(kg: number): string {
  return kg.toLocaleString('ro-RO').replace(/,/g, ' ').replace(/\./g, ' ');
}

function localizeTempoCue(tempoCue: {
  line: string;
  notation: string | null;
  cueId: string | null;
  persona: string | null;
}): string {
  const { cueId, persona, notation, line } = tempoCue;
  if (!cueId) return line;
  const cueKey = `workout.tempoCue.cues.${cueId}`;
  const cue = t(cueKey);
  if (!cue || cue === cueKey) return line;
  const useNotation = persona !== 'maria' && typeof notation === 'string' && notation.length > 0;
  const body = useNotation ? t('workout.tempoCue.line', { notation, cue }) : cue;
  const personaKey = `workout.tempoCue.persona.${persona ?? 'gigica'}`;
  const toned = t(personaKey, { body });
  return toned && toned !== personaKey ? toned : body;
}

function parseJsonParam<T>(raw: string | string[] | undefined): T | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export default function WorkoutPreview(): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const signature = useSignatureOn();
  const gym = useGym();
  // Over a character strip the stats cross the picture: full ink and a shadow, as on Coach.
  const statColor = signature ? colors.ink : colors.ink2;
  const statText = { fontSize: 14, color: statColor, ...(signature && !gym ? { textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 } : {}) };
  const params = useLocalSearchParams<{
    intensityMod?: string;
    overrideKind?: string;
    differentMuscleCluster?: string;
    cause?: string;
    painContext?: string;
    equipmentContext?: string;
    livePlan?: string;
  }>();

  const setSessionContext = useWorkoutStore((s) => s.setSessionContext);
  const setSessionPlanOptions = useWorkoutStore((s) => s.setSessionPlanOptions);
  const sessionEnergy = useWorkoutStore((s) => s.sessionEnergy);
  const timeBudgetMin = useWorkoutStore(() => pickedMinutes());

  const stateIntensityMod = params.intensityMod as IntensityMod | undefined;
  const overrideKind = params.overrideKind as 'easier' | 'harder' | 'different-muscle' | undefined;
  const differentMuscleCluster =
    typeof params.differentMuscleCluster === 'string' && params.differentMuscleCluster.length > 0
      ? params.differentMuscleCluster
      : undefined;
  const painContext = parseJsonParam<{ region: string; intensity: 1 | 2 | 3 }>(params.painContext);
  const equipmentContext = parseJsonParam<{ busyCoarseTypes?: string[] }>(params.equipmentContext);
  const livePlan = useMemo(() => parseJsonParam<LivePlan>(params.livePlan), [params.livePlan]);

  const intensityMod: IntensityMod =
    stateIntensityMod ?? (sessionEnergy?.intensityMod as IntensityMod | undefined) ?? 'normal';
  const busyCoarseTypes = equipmentContext?.busyCoarseTypes ?? [];
  const wantDifferentMuscle = overrideKind === 'different-muscle';
  const calendarRest = useScheduleStore((s) => s.days[(new Date().getDay() + 6) % 7] === 'rest');
  // The engine keeps this planned day free: ask as for a rest day, once, not "Reincearca" for good.
  const [engineRest, setEngineRest] = useState<boolean>(false);
  const todayIsRest = calendarRest || engineRest;

  const planOptions = useMemo<SessionPlanOptions | null>(
    () =>
      livePlan
        ? { livePlan }
        : todayIsRest
          ? {
              ...(wantDifferentMuscle ? { differentMuscle: true } : {}),
              ...(wantDifferentMuscle && differentMuscleCluster ? { differentMuscleCluster } : {}),
              trainOnRestDay: true,
            }
          : wantDifferentMuscle
            ? {
                differentMuscle: true,
                ...(differentMuscleCluster ? { differentMuscleCluster } : {}),
              }
            : null,
    [livePlan, todayIsRest, wantDifferentMuscle, differentMuscleCluster],
  );

  const [workout, setWorkout] = useState<PlannedWorkoutOutput | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<boolean>(false);
  const [reloadKey, setReloadKey] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    // Yield one frame so navigation transition stays 60fps before engine compose.
    const timer = setTimeout(() => {
      getTodayWorkout(planOptions ?? {})
        .then((w) => {
          if (!cancelled && w === null && !livePlan && !todayIsRest) setEngineRest(true);
          else if (!cancelled) {
            setWorkout(w);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setError(true);
            setLoading(false);
          }
        });
    }, 16);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [planOptions, reloadKey, livePlan, todayIsRest]);

  const engineFallbackSentinel = t('coachToday.engineFallbackTitle');
  const rawWorkoutTitle = workout?.workoutTitle;
  const isEngineFallback =
    rawWorkoutTitle === ENGINE_WORKOUT_TITLE_FALLBACK ||
    rawWorkoutTitle === 'Antrenament azi' ||
    rawWorkoutTitle === engineFallbackSentinel;
  const title = rawWorkoutTitle && !isEngineFallback ? rawWorkoutTitle : resolveSessionTitle(workout?.sessionType);

  const userIntensity: 'minus' | 'plus' | undefined =
    overrideKind === 'easier' ? 'minus' : overrideKind === 'harder' ? 'plus' : undefined;
  const engineIntensityMod: IntensityMod =
    painContext ? 'minus' : userIntensity ?? workout?.intensityMod ?? 'normal';
  // The engine already sized the session (a deload cuts its sets), so the minutes are
  // its own number, the same one the Coach card shows.
  const duration = workout?.estimatedDuration ?? 0;
  const leftLine = livePlan || loading ? null : leftForNextText(workout);
  const coachLine = coachPick('preview', undefined, 0);

  const listed =
    workout?.exercises && busyCoarseTypes.length > 0
      ? recomposeWithBusyTypes(workout.exercises, busyCoarseTypes)
      : workout?.exercises;
  // The kg the session will ask for, not the plan before the deload / "Mai usor" scale.
  const displayExercises =
    listed && workout ? exercisesUnderLoad(listed, engineIntensityMod, workout) : listed;
  // After a break the plan is already under his last load, so an ease may move nothing.
  const lowered = !listed || listed.some((ex, i) => (displayExercises?.[i]?.targetKg ?? ex.targetKg) < ex.targetKg);
  const banner = bannerFor(engineIntensityMod, !!painContext || userIntensity !== undefined, intensityMod, lowered);
  const warmupSteps = workout
    ? warmupUnderLoad(workout.warmup?.warmupSets ?? [], listed?.[0], engineIntensityMod, workout)
    : [];
  // Tonnage moves with those kg (bodyweight rows do not change under the scale).
  const volume = Math.round(
    (workout?.volumeKg ?? 0) +
      (computePlannedVolumeKg(displayExercises ?? []) ?? 0) -
      (computePlannedVolumeKg(listed ?? []) ?? 0),
  );

  // Left without Start: the invite asks again.
  useEffect(() => (livePlan ? holdInvite(livePlan) : undefined), [livePlan]);

  function handleStart(): void {
    if (livePlan) markInviteAnswered({ host: livePlan.host, plan: livePlan });
    setSessionContext({
      intensityMod,
      painContext: painContext ?? null,
      ...(userIntensity ? { userIntensity } : {}),
    });
    setSessionPlanOptions(planOptions);
    startedWith(proposal);
    // Back here from the workout under way (missing machines): the same session goes on.
    const { sessionTrainWith: trainWith, sessionStart: running } = useWorkoutStore.getState();
    if (running === null) {
      const hosting = !livePlan && workout !== null && trainWith.length > 0;
      void leaveLive(hosting); // the paused one this Start replaces
      if (livePlan) {
        useWorkoutStore.getState().setLiveSession({ host: livePlan.host, startedAt: livePlan.startedAt });
      } else if (hosting) {
        void startLiveSession(workout, trainWith);
      }
    }
    router.push(gotoPath('workout') as never);
  }

  const hasNoPlan = !loading && (!displayExercises || displayExercises.length === 0);
  const byExclusions = hasNoPlan && workout?.emptiedByExclusions === true;
  const exerciseCount = workout?.exerciseCount ?? displayExercises?.length ?? 5;
  // "Try X instead of Y?" — not in a session shared with friends or adjusted for pain.
  const sharedToday = useWorkoutStore((s) => s.sessionTrainWith.length > 0);
  const [answered, setAnswered] = useState<boolean>(false);
  const asked = !hasNoPlan && !loading && !answered && !livePlan && !sharedToday && !painContext ? workout?.liftProposal : undefined;
  // Only with that lift in the list below (a missing machine may have replaced it): else it waits.
  const proposal = displayExercises?.some((ex) => (ex.engineName ?? ex.name) === asked?.from) ? asked : undefined;
  function handleProposal(answer: 'yes' | 'no'): void {
    if (!proposal) return;
    answerProposal(proposal, answer);
    setAnswered(true);
    if (answer === 'yes') setReloadKey((k) => k + 1);
  }

  const enterHero = useEntrance(0);
  const enterBanner = useEntrance(1);
  const enterList = useEntrance(2);
  const enterCta = useEntrance(3);

  const rows = (displayExercises ?? []).map((ex, i) => ({
    key: ex.id,
    name: ex.name,
    engineName: ex.engineName ?? ex.name,
    sub: ex.swapReason ? t('workout.preview.swappedPrefix', { reason: ex.swapReason }) : ex.sub,
    detail:
      ex.targetSec != null
        ? ex.metricType === 'carry'
          ? ex.targetKg > 0
            ? t('workout.preview.exerciseDetailCarryWeighted', { sets: ex.sets, seconds: ex.targetSec, kg: ex.targetKg })
            : t('workout.preview.exerciseDetailCarry', { sets: ex.sets, seconds: ex.targetSec })
          : ex.targetKg > 0
            ? t('workout.preview.exerciseDetailTimeAdded', { sets: ex.sets, seconds: ex.targetSec, kg: ex.targetKg })
            : t('workout.preview.exerciseDetailTime', { sets: ex.sets, seconds: ex.targetSec })
        : ex.isBodyweight
          ? ex.targetKg > 0
            ? t('workout.preview.exerciseDetailBodyweightAdded', {
                sets: ex.sets,
                kg: ex.targetKg,
                reps: ex.repsBand ?? ex.targetReps,
              })
            : t('workout.preview.exerciseDetailBodyweight', {
                sets: ex.sets,
                reps: ex.repsBand ?? ex.targetReps,
              })
          : isPerHandLoad(ex.engineName ?? ex.name)
            ? t('workout.preview.exerciseDetailPerHand', {
                sets: ex.sets,
                kg: ex.targetKg,
                reps: ex.repsBand ?? ex.targetReps,
              })
            : t('workout.preview.exerciseDetail', {
                sets: ex.sets,
                kg: ex.targetKg,
                reps: ex.repsBand ?? ex.targetReps,
              }),
    idx: i,
  }));

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader
        title={t('workout.preview.todaysSessionKicker')}
        onBack={goBack}
        testIdBack="workout-preview-back"
      />
      <ScrollView
        testID="workout-preview"
        accessibilityState={{ busy: loading }}
        style={{ flex: 1, backgroundColor: 'transparent' }}
        contentContainerStyle={{ paddingTop: 12, paddingHorizontal: 20, paddingBottom: 28 }}
      >
        {error && (
          <View
            testID="preview-error-banner"
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
            style={{
              padding: 12,
              borderRadius: 14,
              borderWidth: 1,
              marginBottom: 16,
              backgroundColor: colors.status.dangerBg,
              borderColor: colors.status.dangerBorder,
            }}
          >
            <Text style={{ fontSize: 15, color: colors.ink }}>{t('workout.preview.errorBanner')}</Text>
          </View>
        )}

        <SkinStrip kind="preview" bleed={20} lead={12}>
        <Animated.View
          entering={enterHero}
          testID="preview-hero"
          accessibilityLabel={t('workout.preview.ariaLabel')}
          style={{ marginBottom: 16 }}
        >
          <CoachKicker color={colors.brick} over>{t('workout.preview.todaysSessionKicker')}</CoachKicker>
          {signature ? (
            <DisplayTitle testID="preview-title" size="name" style={{ marginTop: 6 }}>
              {title}
            </DisplayTitle>
          ) : (
            <Text className="font-display" style={{ fontSize: 25, fontFamily: 'SpaceGrotesk-Bold', marginTop: 6, color: colors.ink }}>
              {title}
            </Text>
          )}
          {!hasNoPlan && !loading && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, columnGap: 16, rowGap: 6 }}>
              <View testID="preview-duration" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Clock size={14} color={statColor} />
                <Text style={statText}>~ {duration} min</Text>
              </View>
              <View testID="preview-exercise-count" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Layers size={14} color={statColor} />
                <Text style={statText}>
                  {t('workout.preview.exercisesCount', { n: exerciseCount })}
                </Text>
              </View>
              <View testID="preview-volume" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TrendingUp size={14} color={statColor} />
                <Text style={statText}>{formatVolume(volume)} kg</Text>
              </View>
            </View>
          )}
          {livePlan && (
            <Text testID="preview-live-with" style={{ fontSize: 14, color: colors.ink2, marginTop: 8 }}>
              {t('live.previewWith', { name: livePlan.hostName })}
            </Text>
          )}
          {!hasNoPlan && !loading && timeBudgetMin !== null && duration < timeBudgetMin - 5 && (
            <Text testID="preview-budget-honest" style={{ fontSize: 14, color: colors.ink2, marginTop: 8 }}>
              {t('workout.preview.budgetHonest', { budget: timeBudgetMin, n: duration })}
            </Text>
          )}
          {leftLine && (
            <Text testID="preview-left-for-next" style={{ fontSize: 14, color: colors.ink2, marginTop: 8 }}>
              {leftLine}
            </Text>
          )}
          {proposal && (
            <View testID="preview-proposal" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
              <Text style={{ flex: 1, fontSize: 14, color: colors.ink2 }}>
                {t('workout.preview.proposal.ask', { to: toExerciseDisplay(proposal.to).name, from: toExerciseDisplay(proposal.from).name })}{' '}
                {t(`workout.preview.proposal.${proposal.reason}`)}
              </Text>
              {(['yes', 'no'] as const).map((a) => (
                <PressScale
                  key={a}
                  testID={`preview-proposal-${a}`}
                  accessibilityRole="button"
                  accessibilityLabel={t(`workout.preview.proposal.${a}`)}
                  onPress={() => handleProposal(a)}
                  style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: colors.line }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t(`workout.preview.proposal.${a}`)}</Text>
                </PressScale>
              ))}
            </View>
          )}
        </Animated.View>
        </SkinStrip>

        <Animated.View
          entering={enterBanner}
          accessibilityRole="text"
          accessibilityLiveRegion="polite"
          accessibilityLabel={t('workout.preview.intensityBanner.ariaLabel')}
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 12,
            padding: 14,
            borderRadius: 16,
            borderWidth: 1,
            marginBottom: 16,
            backgroundColor: isDark ? withAlpha(colors.accent[banner.accent], 0.12) : withAlpha(colors.accent[banner.accent], 0.10),
            borderColor: withAlpha(colors.accent[banner.accent], 0.35),
          }}
        >
          <Zap size={18} color={themeInk(colors, banner.accent)} fill={themeInk(colors, banner.accent)} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontSize: 14, lineHeight: 21, color: colors.ink }}>{banner.msg}</Text>
        </Animated.View>

        {workout?.warmup && (
          <CoachSurface
            testID="preview-warmup-row"
            accessibilityLabel={t('workout.preview.warmupAriaLabel')}
            style={{ marginBottom: 14 }}
            inner={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 }}
          >
            <Flame size={16} color={colors.brick} />
            <Text style={{ flex: 1, fontStyle: 'italic', fontSize: 14, lineHeight: 21, color: colors.ink2 }}>
              {workout.warmup.durationMin > 0
                ? t('workout.preview.warmupLine', { min: workout.warmup.durationMin })
                : workout.warmup.line}
            </Text>
          </CoachSurface>
        )}

        {workout?.tempoCue && (
          <CoachSurface
            testID="preview-tempo-row"
            accessibilityLabel={t('workout.preview.tempoAriaLabel')}
            style={{ marginBottom: 16 }}
            inner={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 }}
          >
            <Clock size={16} color={colors.brick} />
            <Text style={{ flex: 1, fontStyle: 'italic', fontSize: 14, lineHeight: 21, color: colors.ink2 }}>
              {localizeTempoCue(workout.tempoCue)}
            </Text>
          </CoachSurface>
        )}

        {loading ? (
          <CoachSurface style={{ marginBottom: 16 }} inner={{ padding: 28, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <ActivityIndicator size="small" color={colors.brick} />
            <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('workout.loading')}</Text>
          </CoachSurface>
        ) : hasNoPlan ? (
          <CoachSurface testID="preview-empty-plan" style={{ marginBottom: 16 }} inner={{ padding: 20 }}>
            <Text className="font-display" style={{ fontSize: 18, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
              {t(byExclusions ? 'workout.preview.emptyPlan.excludedHeading' : 'workout.preview.emptyPlan.heading')}
            </Text>
            <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 20, marginTop: 8, marginBottom: 16 }}>
              {t(byExclusions ? 'workout.preview.emptyPlan.excludedBody' : 'workout.preview.emptyPlan.body')}
            </Text>
            <View style={{ gap: 10 }}>
              {byExclusions && (
                <SignatureButton
                  testID="preview-empty-exclusions"
                  label={t('workout.preview.emptyPlan.excludedCta')}
                  onPress={() => router.push(gotoPath('aparate-lipsa') as never)}
                />
              )}
              <SignatureButton
                testID="preview-empty-retry"
                variant={byExclusions ? 'secondary' : 'primary'}
                label={t('workout.preview.emptyPlan.retry')}
                onPress={() => setReloadKey((k) => k + 1)}
              />
              <PressScale
                testID="preview-empty-manual"
                accessibilityRole="button"
                onPress={() => router.push(gotoPath('schedule-override') as never)}
                style={{
                  paddingVertical: 14,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.lineStrong,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: '600', color: colors.ink }}>
                  {t('workout.preview.emptyPlan.manual')}
                </Text>
              </PressScale>
            </View>
          </CoachSurface>
        ) : (
          <>
            {workout && displayExercises && !livePlan && (
              <WhatChanged workout={workout} exercises={displayExercises} pain={!!painContext} userIntensity={userIntensity} />
            )}
            <View style={{ marginBottom: 10 }}>
              <CoachKicker>{t('workout.preview.exercisesHeading')}</CoachKicker>
            </View>
            <Animated.View entering={enterList}>
              <CoachSurface testID="preview-exercise-list" style={{ marginBottom: 16 }}>
                {rows.map((item, i) => (
                  <View
                    key={item.key}
                    testID="preview-exercise-row"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      padding: 12,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: colors.line,
                    }}
                  >
                    <View style={{ position: 'relative' }}>
                      <ExerciseMedia
                        engineName={item.engineName}
                        variant="thumbnail"
                        testId={`preview-exercise-media-${item.idx}`}
                      />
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
                          backgroundColor: isDark ? withAlpha(colors.paper2, 0.94) : colors.paper,
                        }}
                      >
                        <Text className="font-mono" style={{ fontSize: 10, fontWeight: '700', color: colors.brick }}>
                          {item.idx + 1}
                        </Text>
                      </View>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                        {item.name}
                      </Text>
                      {item.sub ? (
                        <Text testID="preview-exercise-sub" style={{ fontSize: 12, color: colors.ink3, marginTop: 2 }}>
                          {item.sub}
                        </Text>
                      ) : null}
                      <Text className="font-mono" style={{ fontSize: 12, color: colors.ink3, marginTop: 2 }}>
                        {item.detail}
                      </Text>
                      {item.idx === 0 && warmupSteps.length > 0 && (
                        <View
                          testID="warmup-ramp"
                          accessibilityLabel={t('workout.preview.warmupRampAriaLabel')}
                          style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5, marginTop: 4 }}
                        >
                          <Flame size={12} color={colors.brick} />
                          <Text style={{ fontSize: 11, fontWeight: '600', color: colors.ink3 }}>
                            {t('workout.preview.warmupRampLabel')}
                          </Text>
                          <Text className="font-mono" style={{ fontSize: 11, color: colors.ink3 }}>
                            {warmupSteps
                              .map((s) => t('workout.preview.warmupRampStep', { kg: s.kg, reps: s.reps }))
                              .join(' → ')}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                ))}
              </CoachSurface>
            </Animated.View>

            {coachLine ? (
              <Text
                testID="preview-coach-line"
                style={{ fontSize: 15.5, fontStyle: 'italic', color: colors.ink2, marginBottom: 14, lineHeight: 22 }}
              >
                {`“${coachLine}”`}
              </Text>
            ) : null}

            <Text
              testID="preview-closing-note"
              style={{ fontSize: 13.5, fontStyle: 'italic', lineHeight: 20, color: colors.ink3, marginBottom: 18 }}
            >
              {t('workout.preview.closingNote')}
            </Text>

            <Animated.View entering={enterCta}>
              {signature ? (
                <SignatureButton testID="preview-start-cta" label={t('workout.preview.confirmStartCta')} onPress={handleStart} />
              ) : (
                <PulseButton
                  testID="preview-start-cta"
                  label={t('workout.preview.confirmStartCta')}
                  icon={<Check size={19} color={colors.onAccent} />}
                  onPress={handleStart}
                />
              )}
            </Animated.View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
