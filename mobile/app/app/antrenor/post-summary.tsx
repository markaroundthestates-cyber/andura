// ══ POST-SUMMARY (RN port, route '/app/antrenor/post-summary') ════════════
// RN twin of src/react/routes/screens/antrenor/PostSummary.tsx — translucent
// glass over AuroraBackground + dynamic theme accent + PulseButton Done CTA.

import { useEffect, useState } from 'react';
import { BackHandler, ScrollView, View, Text } from 'react-native';
import Animated from 'react-native-reanimated';
import { Trophy, Check, Flame } from 'lucide-react-native';
import { useEntrance } from '../../../lib/motion';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { DB } from '../../../../src/db.js';
import { isEnabled } from '../../../../src/util/featureFlags.js';
import { SendToFriendsButtons } from '../../../components/SendToFriendsButtons';
import { useCoachStore } from '../../../../src/react/stores/coachStore';
import { coachPick, type CoachVoiceEndSessionRating } from '../../../../src/react/lib/coachVoice';
import { leaveSessionToHub } from '../../../lib/nav';
import { sessionMuscles } from '../../../../src/react/lib/sessionTitle';
import { getStreakStats } from '../../../../src/react/lib/prHistoryAggregate';
import { sessionKcal } from '../../../../src/react/lib/sessionKcal';
import { getCurrentWeightKg } from '../../../../src/react/lib/userTdee';
import { t } from '../../../../src/i18n/index.js';
import { useCountUp } from '../../../lib/useCountUp';
import { ConfettiBurst } from '../../../components/ConfettiBurst';
import { Kicker } from '../../../components/pulse/Kicker';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { SkinScene, SkinWindow } from '../../../components/skins/SkinScene';
import { DisplayTitle, useSignature } from '../../../components/signature';
import { WorkoutCard, WorkoutCta } from '../../../components/Workout/SignatureSurface';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import type { SessionRating } from './post-rpe';

function mapRatingToCoachKey(rating: SessionRating): CoachVoiceEndSessionRating {
  if (rating === 'usoara') return 'usor';
  if (rating === 'grea') return 'greu';
  return 'potrivit';
}

interface ParsedMeta {
  sets: number;
  dur: number;
  volume: number;
}

function parseMeta(meta: string | undefined): ParsedMeta {
  if (!meta) return { sets: 0, dur: 0, volume: 0 };
  const setsMatch = meta.match(/(\d+) (?:seturi|set|sets)/);
  const durMatch = meta.match(/(\d+) min/);
  const volMatch = meta.match(/([\d\s]+) kg$/);
  return {
    sets: setsMatch ? Number(setsMatch[1]) : 0,
    dur: durMatch ? Number(durMatch[1]) : 0,
    volume: volMatch && volMatch[1] ? Number(volMatch[1].replace(/\s/g, '')) : 0,
  };
}

function formatKg(kg: number): string {
  return kg.toLocaleString('ro-RO').replace(/\./g, ' ').replace(/,/g, '.');
}

function StatCell({ label, value, testID }: { label: string; value: string; testID: string }): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <WorkoutCard tight testID={testID} style={{ flex: 1, padding: 16 }} outerStyle={{ flex: 1 }}>
      <Text style={{ fontSize: 13, color: colors.ink2, marginBottom: 4 }}>{label}</Text>
      <Text className="font-display" style={{ fontSize: 18, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
        {value}
      </Text>
    </WorkoutCard>
  );
}

export default function PostSummary(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const lastSession = useWorkoutStore((s) => s.lastSession);
  const lastRating = useWorkoutStore((s) => s.lastRating);
  useWorkoutStore((s) => s.streak);
  const streak = getStreakStats().currentStreak; // the number History shows (classes counted in)
  const prHit = useWorkoutStore((s) => s.prHit);
  const prData = useWorkoutStore((s) => s.prData);
  const reset = useWorkoutStore((s) => s.reset);
  const persona = useCoachStore((s) => s.persona);

  // n-of-1 winner narration (web parity): an experiment that CONCLUDED on this
  // finish left a one-shot record; read it once, clear it, show it here only.
  const [nof1Line] = useState<string | null>(() => {
    try {
      if (!isEnabled('dp_nof1_v1')) return null;
      const rec = DB.get('dp-nof1-narration') as { exercise?: string; arm?: string } | null;
      if (!rec || typeof rec.exercise !== 'string' || !rec.exercise) return null;
      if (rec.arm !== 'volume' && rec.arm !== 'intensity') return null;
      DB.set('dp-nof1-narration', null); // one-shot — consumed here
      return t('postSummary.nof1.line', { respondsTo: t(`postSummary.nof1.arm.${rec.arm}`), exercise: rec.exercise });
    } catch {
      return null;
    }
  });

  const parsed = parseMeta(lastSession?.meta);
  const sets = lastSession?.sets ?? parsed.sets;
  const dur = lastSession?.durationMin ?? parsed.dur;
  const volume = lastSession?.volumeKg ?? parsed.volume;
  const kcal = sessionKcal(dur, getCurrentWeightKg());

  const setsDisplay = useCountUp(sets);
  const volumeDisplay = useCountUp(volume);
  const kcalDisplay = useCountUp(kcal ?? 0);

  const coachKey = lastRating ? mapRatingToCoachKey(lastRating as SessionRating) : null;
  const coachLine = coachKey ? coachPick('endSession', coachKey, 0) : '';

  function handleFinish(): void {
    reset();
    leaveSessionToHub();
  }

  // Hardware Back = the same exit: the screens behind this one belong to the
  // finished session, and the workout would start a new one.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      reset();
      leaveSessionToHub();
      return true;
    });
    return () => sub.remove();
  }, [reset]);

  const muscleGroups = sessionMuscles(lastSession);
  const enterHeader = useEntrance(0);
  const enterStats = useEntrance(1);

  return (
    <View testID="post-summary" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SkinScene slot="win" />
      <ScrollView contentContainerStyle={{ padding: 24, flexGrow: 1 }}>
        <SkinWindow height={230} />
        <Animated.View entering={enterHeader} style={{ alignItems: 'center', marginBottom: 24 }}>
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: 36,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 12,
              backgroundColor: colors.brick,
              shadowColor: colors.brick,
              shadowOpacity: 0.6,
              shadowRadius: 32,
              elevation: 12,
            }}
          >
            <Check size={32} color={colors.onBrick} strokeWidth={2.6} />
          </View>
          {signed ? (
            <DisplayTitle testID="summary-heading" size="name" style={{ marginTop: 4, marginBottom: 4, textAlign: 'center' }}>
              {t('postSummary.heading')}
            </DisplayTitle>
          ) : (
            <Text testID="summary-heading" className="font-display" style={{ fontSize: 30, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginTop: 4, marginBottom: 4 }}>
              {t('postSummary.heading')}
            </Text>
          )}
          <Text testID="summary-title" style={{ fontSize: 16, color: colors.ink2 }}>
            {lastSession?.title ?? t('postSummary.fallbackTitle')}
          </Text>
          {coachLine ? (
            <Text testID="summary-coach-line" style={{ fontSize: 15.5, color: colors.ink2, fontStyle: 'italic', marginTop: 8, textAlign: 'center' }}>
              {`“${coachLine}”`}
            </Text>
          ) : null}
          {nof1Line ? (
            <Text testID="summary-nof1-line" style={{ fontSize: 14, color: colors.ink2, marginTop: 8, textAlign: 'center' }}>
              {nof1Line}
            </Text>
          ) : null}
        </Animated.View>

        {prHit && (
          <View
            testID="summary-pr-banner"
            accessibilityRole="alert"
            accessibilityLabel={t('postSummary.prBannerAriaLabel')}
            style={{
              gap: 8,
              padding: 16,
              marginBottom: 16,
              borderRadius: signed ? sig.radius : 16,
              backgroundColor: withAlpha(colors.accent.ember, 0.12),
              borderWidth: 1,
              borderColor: withAlpha(colors.accent.ember, 0.45),
            }}
          >
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: '50%', top: 0 }}>
              <ConfettiBurst />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Trophy size={24} color={colors.emberInk} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: colors.emberInk }}>{t('postSummary.prNew')}</Text>
                <Text testID="summary-pr-detail" style={{ fontSize: 14, color: colors.ink2 }}>
                  {prData
                    ? // The ACTUAL achieved weight, not the delta (a reps/volume PR
                      // has deltaKg 0 → "0 kg"); legacy prData without kg falls back.
                      t('postSummary.prSummaryDetail', {
                        exercise: prData.exercise,
                        kg: prData.kg ?? prData.deltaKg,
                      })
                    : t('postSummary.prFallbackDetail', {
                        title: lastSession?.title ?? t('postSummary.fallbackTitle').toLowerCase(),
                      })}
                </Text>
              </View>
            </View>
            {prData && (
              <View testID="summary-pr-enrichment" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                <Text
                  testID="summary-pr-type-label"
                  style={{ fontSize: 12, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, fontWeight: '600', backgroundColor: withAlpha(colors.accent.ember, 0.18), color: colors.emberInk }}
                >
                  {prData.type === 'weight'
                    ? t('postSummary.prTypeLabel.weight')
                    : prData.type === 'volume'
                      ? t('postSummary.prTypeLabel.volume')
                      : t('postSummary.prTypeLabel.reps')}
                </Text>
                {prData.deltaPct !== undefined && prData.deltaPct !== 0 && (
                  <Text testID="summary-pr-delta-pct" style={{ fontSize: 12, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, fontWeight: '600', backgroundColor: colors.paper2, color: colors.ink }}>
                    {prData.deltaPct > 0 ? '+' : ''}
                    {prData.deltaPct}%
                  </Text>
                )}
                {prData.oneRMEstimate !== undefined && prData.oneRMEstimate > 0 && (
                  <Text testID="summary-pr-1rm" style={{ fontSize: 12, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, fontWeight: '600', backgroundColor: colors.paper2, color: colors.ink }}>
                    {t('postSummary.prOneRMEstimate', { kg: prData.oneRMEstimate })}
                  </Text>
                )}
              </View>
            )}
          </View>
        )}

        <Animated.View entering={enterStats} testID="summary-stats-grid" style={{ gap: 12, marginBottom: 24 }}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <StatCell label={t('postSummary.statsLabels.duration')} value={t('postSummary.statsLabels.durationValue', { min: dur })} testID="summary-duration" />
            <StatCell label={t('postSummary.statsLabels.setsLogged')} value={setsDisplay.toString()} testID="summary-sets" />
          </View>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <StatCell label={t('postSummary.statsLabels.totalVolume')} value={`${formatKg(volumeDisplay)} kg`} testID="summary-volume" />
            <StatCell label={t('postSummary.statsLabels.kcalEstimate')} value={kcal === null ? '-' : kcalDisplay.toString()} testID="summary-kcal" />
          </View>
        </Animated.View>

        {muscleGroups.length > 0 && (
          <View testID="summary-muscles" style={{ marginBottom: 24 }}>
            <View style={{ marginBottom: 12 }}>
              <Kicker>{t('postSummary.muscleGroupsHeading')}</Kicker>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {muscleGroups.map((m) => (
                <PulseCard
                  key={m.label}
                  tight
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 }}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: m.primary ? colors.brick : colors.ink3 }} />
                  <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t(`postSummary.muscles.${m.label}`)}</Text>
                </PulseCard>
              ))}
            </View>
          </View>
        )}

        {persona === 'marius' && (
          <WorkoutCard testID="summary-marius-detail" style={{ padding: 16, marginBottom: 24 }} outerStyle={{ marginBottom: 24 }}>
            <Text className="uppercase" style={{ fontSize: 14, fontWeight: '600', color: colors.ink2, marginBottom: 12 }}>
              {t('postSummary.mariusDetail.heading')}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              <View testID="marius-tonaj" style={{ minWidth: '45%' }}>
                <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 4 }}>{t('postSummary.mariusDetail.tonnage')}</Text>
                <Text className="font-mono" style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{formatKg(volume)} kg</Text>
              </View>
              {dur > 0 && (
                <View testID="marius-densitate" style={{ minWidth: '45%' }}>
                  <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 4 }}>{t('postSummary.mariusDetail.density')}</Text>
                  <Text className="font-mono" style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>
                    {t('postSummary.mariusDetail.densityValue', { kg: Math.round(volume / dur) })}
                  </Text>
                </View>
              )}
              {prData?.oneRMEstimate !== undefined && prData.oneRMEstimate > 0 && (
                <View testID="marius-1rm" style={{ minWidth: '45%' }}>
                  <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 4 }}>
                    {t('postSummary.mariusDetail.oneRMLabel', { exercise: prData.exercise })}
                  </Text>
                  <Text className="font-mono" style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>
                    {prData.oneRMEstimate} kg
                    {prData.deltaKg !== 0 && (
                      <Text style={{ fontSize: 12, color: colors.brick }}>
                        {' '}
                        {prData.deltaKg > 0 ? '+' : ''}
                        {prData.deltaKg}
                      </Text>
                    )}
                  </Text>
                </View>
              )}
            </View>
          </WorkoutCard>
        )}

        <View testID="summary-streak" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 24 }}>
          <Flame size={20} color={colors.brick} />
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>
            {t(streak === 1 ? 'postSummary.streakLabel_one' : 'postSummary.streakLabel_other', { n: streak })}
          </Text>
          <Text style={{ fontSize: 16, color: colors.ink2 }}>{t('postSummary.streakLine')}</Text>
        </View>
      </ScrollView>

      <View testID="summary-finish-footer" style={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, backgroundColor: 'transparent' }}>
        {lastSession && <SendToFriendsButtons session={lastSession} style={{ marginBottom: 8 }} />}
        <WorkoutCta testID="summary-finish" label={t('postSummary.finishCta')} onPress={handleFinish} />
      </View>
    </View>
  );
}
