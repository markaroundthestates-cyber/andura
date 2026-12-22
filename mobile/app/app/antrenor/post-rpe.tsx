// ══ POST-RPE (RN port, route '/app/antrenor/post-rpe') ════════════════════
// 1:1 RN twin of src/react/routes/screens/antrenor/PostRpe.tsx:
//   - Translucent glass PulseCards + PulseButton CTA in user's dynamic accent
//   - Full performedExercises / sessionExercises (ranList) / engineName /
//     durationSec / calibration / energyUserReported / liveSession endLive /
//     desktop feed publish parity. No automatic copy to training friends (the
//     founder dropped it with live sessions; "Trimite si lui" stays manual on
//     the summary).

import { useRef, useState } from 'react';
import { ScrollView, View, Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import { PressScale } from '../../../components/Press';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { DisplayTitle, SIGNATURE_METRICS, useSignature } from '../../../components/signature';
import { WorkoutCard, WorkoutCta } from '../../../components/Workout/SignatureSurface';
import { useWorkoutStore, energyLightForIntensityMod } from '../../../../src/react/stores/workoutStore';
import type {
  SessionExerciseBreakdown,
  LogEntry,
} from '../../../../src/react/stores/workoutStore';
import { getTodayWorkout } from '../../../../src/react/lib/engineWrappers';
import { currentSessionPlanOptions } from '../../../../src/react/lib/sessionPlan';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../../../src/react/lib/scheduleAdapterAggregate';
import { gotoPath } from '../../../lib/nav';
import {
  enrichExercisesWithPR,
  refreshPRRecordsFromLogs,
} from '../../../../src/react/lib/prRecordsWriteback';
import { endLive, liveWith } from '../../../../src/react/lib/liveSession';
import { publishDesktopFeed } from '../../../../src/react/lib/desktopFeed';
import { isEnabled } from '../../../../src/util/featureFlags.js';
import { DB, todTs } from '../../../../src/db.js';
import { toast } from '../../../../src/react/lib/toast';
import { Kicker } from '../../../components/pulse/Kicker';
import { withAlpha } from '../../../lib/tokens';
import { useTheme, ratingHue } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';
import { loadOf } from '../../../../src/engine/dp/assistedLift.js';
import { scheduleAthleteWidgetRefresh } from '../../../lib/athleteWidget';

export type SessionRating = 'usoara' | 'normala' | 'grea';

const FEED_AFTER_SAVE_MS = 8000;

interface RatingMeta {
  rating: SessionRating;
  labelKey: string;
  descriptionKey: string;
  accent: 'volt' | 'aqua' | 'ember';
}

const RATING_META: readonly RatingMeta[] = [
  { rating: 'usoara', labelKey: 'postRpe.ratings.easyLabel', descriptionKey: 'postRpe.ratings.easyDescription', accent: 'volt' },
  { rating: 'normala', labelKey: 'postRpe.ratings.rightLabel', descriptionKey: 'postRpe.ratings.rightDescription', accent: 'aqua' },
  { rating: 'grea', labelKey: 'postRpe.ratings.hardLabel', descriptionKey: 'postRpe.ratings.hardDescription', accent: 'ember' },
];

function formatKg(kg: number): string {
  return kg.toLocaleString('ro-RO').replace(/\./g, ' ').replace(/,/g, '.');
}

export default function PostRpe(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  // Finish-early intent (FinishEarlyConfirm passes finishEarly=1): the user
  // already confirmed cutting the session short, so the "log another today?"
  // re-confirm is skipped — it used to silently drop the partial session.
  const { finishEarly: finishEarlyParam } = useLocalSearchParams<{ finishEarly?: string }>();
  const finishEarly = finishEarlyParam === '1' || finishEarlyParam === 'true';
  const history = useWorkoutStore((s) => s.history);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const sessionContext = useWorkoutStore((s) => s.sessionContext);
  const sessionEnergy = useWorkoutStore((s) => s.sessionEnergy);
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const setLastRating = useWorkoutStore((s) => s.setLastRating);
  const finishSession = useWorkoutStore((s) => s.finishSession);
  const incrementStreak = useWorkoutStore((s) => s.incrementStreak);

  const [confirmAnother, setConfirmAnother] = useState(false);
  const loggedToday = sessionsHistory.some(
    (s) => Number.isFinite(s.ts) && todTs(s.ts) === todTs(Date.now()),
  );

  const [pick, setPick] = useState<SessionRating | null>(null);
  const submittingRef = useRef(false);

  async function handleSubmit(rating: SessionRating): Promise<void> {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLastRating(rating);

    const entries = Object.values(history).flat();
    const setsDone = entries.length;
    const volume = entries.reduce((acc, h) => acc + loadOf(h.engineName ?? h.exerciseName, h.kg) * h.reps, 0);
    // No sessionStart (older lifecycle path) → recover the real elapsed from the
    // earliest logged set, so a real session never records a bogus 0 min.
    const earliestSetTs = entries.reduce<number | null>((min, h) => {
      const ts = h.timestamp;
      if (typeof ts !== 'number' || !Number.isFinite(ts)) return min;
      return min === null || ts < min ? ts : min;
    }, null);
    const startTs = sessionStart ?? earliestSetTs;
    const dur = startTs !== null ? Math.max(1, Math.floor((Date.now() - startTs) / 60000)) : 0;

    // Only a live (training-together) session carries a real plan title; any other plan
    // title is the engine fallback and every logged set already names its exercise. So
    // Save reads the plan only then: the plan read alone (cache fingerprint, or a cold
    // compose) held the A13 for seconds after the tap.
    const planOptions = currentSessionPlanOptions();
    const planned = planOptions.livePlan ? await getTodayWorkout(planOptions) : null;
    if (setsDone === 0) {
      submittingRef.current = false;
      toast.show({
        message: t('postRpe.noSetsToast'),
        variant: 'error',
      });
      router.push(gotoPath('antrenor') as never);
      return;
    }

    if (loggedToday && !confirmAnother && !finishEarly) {
      submittingRef.current = false;
      setConfirmAnother(true);
      return;
    }

    const rawTitle = planned?.workoutTitle;
    // No real plan title → the generic fallback, as on web: Istoric derives
    // "Workout - <group>" from the sets actually logged (sessionDisplayTitle), so
    // an "Alta grupa" / rogue day is never labelled with the plan's session type.
    const title =
      rawTitle && rawTitle !== ENGINE_WORKOUT_TITLE_FALLBACK
        ? rawTitle
        : t('postRpe.fallbackTitle');
    const setsPart = setsDone === 1 ? `1 ${t('common.set')}` : `${setsDone} ${t('common.setsPlural')}`;
    const meta = t('postRpe.metaTemplate', {
      sets: setsPart,
      minutes: dur,
      kg: formatKg(volume),
    });

    const storeState = useWorkoutStore.getState();
    const performedExercises = storeState.performedExercises;
    const kept = storeState.sessionExercises;
    const ranList = kept && kept.sessionStart === storeState.sessionStart ? kept.list : null;

    const exercisesBase: SessionExerciseBreakdown[] = Object.entries(history)
      .map(([exIdxStr, sets]) => {
        const exIdx = Number(exIdxStr);
        const planEx = planned?.exercises[exIdx];
        const loggedEngineName = sets.find((s) => s.engineName)?.engineName;
        const loggedExerciseName = sets.find((s) => s.exerciseName)?.exerciseName;
        const performed = performedExercises[exIdx];
        const exerciseId = performed?.id ?? ranList?.[exIdx]?.id ?? planEx?.id ?? `ex-${exIdx}`;
        const exerciseName =
          loggedExerciseName ?? performed?.name ?? planEx?.name ?? t('postRpe.fallbackExerciseName', { n: exIdx + 1 });
        const engineName = loggedEngineName ?? performed?.engineName ?? planEx?.engineName ?? exerciseName;
        let totalVolume = 0;
        let peakOneRM = 0;
        const breakdownSets = sets.map((s) => {
          const loadKg = loadOf(engineName, s.kg);
          totalVolume += loadKg * s.reps;
          const oneRM = loadKg * (1 + s.reps / 30);
          if (oneRM > peakOneRM) peakOneRM = oneRM;
          return {
            kg: s.kg,
            reps: s.reps,
            rating: s.rating,
            timestamp: s.timestamp ?? Date.now(),
            ...(s.calibration ? { calibration: true } : {}),
            ...(typeof s.recKg === 'number' && s.recKg > 0 ? { recKg: s.recKg } : {}), ...(s.shortRest ? { shortRest: true as const } : {}),
            ...(s.durationSec ? { durationSec: s.durationSec } : {}),
          };
        });
        return {
          exerciseId,
          exerciseName,
          engineName,
          sets: breakdownSets,
          totalVolume,
          peakOneRM: Math.round(peakOneRM * 10) / 10,
        };
      })
      .filter((bd) => bd.sets.length > 0);

    const priorLogs = (DB.get<LogEntry[]>('logs') ?? []) as LogEntry[];
    const exercises = enrichExercisesWithPR(exercisesBase, priorLogs);

    const energy =
      sessionContext !== null
        ? energyLightForIntensityMod(sessionContext.intensityMod)
        : undefined;
    const energyUserReported =
      isEnabled('dp_deload_self_feed_fix_v1') && energy !== undefined && sessionEnergy !== null;

    // Read before finishSession clears the session picks: the host closes the
    // live session, a friend shows as done (each saved his own).
    const live = storeState.liveSession;
    const summary = {
      title,
      meta,
      ts: Date.now(),
      sets: setsDone,
      durationMin: dur,
      volumeKg: volume,
      exercises,
      ...(energy !== undefined ? { energyEmoji: energy, energy } : {}),
      ...(energyUserReported ? { energyUserReported: true } : {}),
      ...(isEnabled('dp_session_rating_on_summary_v1') ? { rating } : {}),
      ...liveWith(live),
    };

    finishSession(summary);
    // The day it was trained: finished past midnight, it still belongs to the evening it
    // started, else that scheduled day counts as missed and the streak restarts.
    incrementStreak(startTs ?? undefined);
    if (live) {
      void endLive(live, { exName: '', engineName: '', setIdx: 0, sets: 0, restEndsAt: null, joinedAt: live.startedAt });
    }

    refreshPRRecordsFromLogs();

    router.push(gotoPath('post-summary') as never);
    // The desktop feed re-plans today (seconds on an A13): publish it once the summary
    // is on screen, not in the same breath as the navigation.
    setTimeout(() => { void publishDesktopFeed(); }, FEED_AFTER_SAVE_MS);
    scheduleAthleteWidgetRefresh(FEED_AFTER_SAVE_MS + 1000);
  }

  return (
    <View testID="post-rpe" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <ScrollView contentContainerStyle={{ padding: 24, flexGrow: 1 }}>
        <Kicker color={sig.shape === 'gym' ? colors.ink : colors.aquaInk}>{t('postRpe.kicker')}</Kicker>
        {signed ? (
          <DisplayTitle size="name" style={{ marginTop: 8, marginBottom: 8 }}>
            {t('postRpe.heading')}
          </DisplayTitle>
        ) : (
          <Text className="font-display" style={{ fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginTop: 8, marginBottom: 8 }}>
            {t('postRpe.heading')}
          </Text>
        )}
        <Text testID="post-rpe-intro" style={{ fontSize: 15.5, color: colors.ink2, fontStyle: 'italic', marginBottom: 24, lineHeight: 23 }}>
          {`“${t('postRpe.intro')}”`}
        </Text>

        <View style={{ gap: 12, flex: 1 }}>
          {RATING_META.map((opt) => {
            const selected = pick === opt.rating;
            return (
              <PressScale
                key={opt.rating}
                testID={`post-rpe-rating-${opt.rating}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setPick(opt.rating)}
              >
                <PulseCard
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 16,
                    padding: 20,
                    backgroundColor: selected ? withAlpha(ratingHue(colors, opt.accent).fill, 0.12) : undefined,
                    borderWidth: 1.5,
                    borderColor: selected ? ratingHue(colors, opt.accent).fill : signed ? sig.edge : colors.line,
                    ...(signed ? { borderRadius: sig.radius } : {}),
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <Text className="font-display" style={{ fontSize: 18, fontFamily: 'SpaceGrotesk-Bold', color: selected ? ratingHue(colors, opt.accent).ink : colors.ink }}>
                      {t(opt.labelKey)}
                    </Text>
                    <Text style={{ fontSize: 14, color: colors.ink2 }}>{t(opt.descriptionKey)}</Text>
                  </View>
                  <View
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 14,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 1,
                      borderColor: selected ? ratingHue(colors, opt.accent).fill : colors.lineStrong,
                      backgroundColor: selected ? ratingHue(colors, opt.accent).fill : 'transparent',
                    }}
                  >
                    {selected && <Check size={16} color={colors.onAccent} strokeWidth={2.6} />}
                  </View>
                </PulseCard>
              </PressScale>
            );
          })}
        </View>
      </ScrollView>

      <View testID="post-rpe-footer-actions" style={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, backgroundColor: 'transparent' }}>
        {confirmAnother && (
          <WorkoutCard testID="post-rpe-already-logged" style={{ marginBottom: 16, padding: 16, borderColor: colors.lineStrong }} outerStyle={{ marginBottom: 16 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{t('postRpe.alreadyLoggedTitle')}</Text>
            <Text style={{ fontSize: 14, color: colors.ink2, marginTop: 4 }}>{t('postRpe.alreadyLoggedBody')}</Text>
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
              <PressScale
                testID="post-rpe-already-logged-no"
                accessibilityRole="button"
                onPress={() => setConfirmAnother(false)}
                style={{ flex: 1, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 12, ...(signed ? { minHeight: SIGNATURE_METRICS.minTouch, justifyContent: 'center' as const } : {}) }}
              >
                <Text style={{ textAlign: 'center', fontSize: 14, fontWeight: '600', color: colors.ink }}>{t('postRpe.alreadyLoggedNo')}</Text>
              </PressScale>
              <PressScale
                testID="post-rpe-already-logged-yes"
                accessibilityRole="button"
                onPress={() => {
                  if (pick) void handleSubmit(pick);
                }}
                style={{ flex: 1, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.brick, borderRadius: 12, ...(signed ? { minHeight: SIGNATURE_METRICS.minTouch, justifyContent: 'center' as const } : {}) }}
              >
                <Text style={{ textAlign: 'center', fontSize: 14, fontWeight: '600', color: colors.onBrick }}>{t('postRpe.alreadyLoggedYes')}</Text>
              </PressScale>
            </View>
          </WorkoutCard>
        )}
        {!confirmAnother && (
          <WorkoutCta
            testID="post-rpe-save"
            label={t('postRpe.submitCta')}
            disabled={pick === null}
            onPress={() => {
              if (pick) void handleSubmit(pick);
            }}
          />
        )}
        <Text testID="post-rpe-footer" style={{ marginTop: 14, fontSize: 12, color: colors.ink3, textAlign: 'center', lineHeight: 18 }}>
          {t('postRpe.footer')}
        </Text>
      </View>
    </View>
  );
}
