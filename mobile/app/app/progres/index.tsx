// ══ PROGRES (RN port) — tab root '/app/progres' ══════════════════════════
// RN twin of src/react/routes/screens/progres/Progres.tsx. The 6-zone story
// (AZI hero / RECUPERARE body map / OBIECTIV / COMPOZITIE / ACTIUNI / TENDINTA),
// the recovery-zone gate (trainingType + recoveryGroups), the getCoachToday alert
// fetch, and the Sparkline trend feed are all kept verbatim. Markup → ScrollView/
// View/Text/Pressable + lucide-react-native icons + the shared pulse Sparkline/
// Kicker/Pill. Engine wires + store-calls + i18n keys + testIDs preserved.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ScrollView, View, Text, Pressable } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import Animated, { FadeInUp, FadeIn } from 'react-native-reanimated';
import { ChevronRight, Flame, Scale, LineChart } from 'lucide-react-native';
import { useProgresStore } from '../../../../src/react/stores/progresStore';
import { useOnboardingStore } from '../../../../src/react/stores/onboardingStore';
import { isMetabolicScreenOn } from '../../../../src/react/lib/metabolicScreen';
import { goto } from '../../../lib/nav';
import { TDEEStrip } from '../../../components/Progres/TDEEStrip';
import { ProjectionStrip } from '../../../components/Progres/ProjectionStrip';
import { GoalForecastBlock } from '../../../components/Progres/GoalForecastBlock';
import { LiftTrendCard } from '../../../components/Progres/LiftTrendCard';
import { WeekSummaryCard } from '../../../components/Progres/WeekSummaryCard';
import { BodyFatStrip } from '../../../components/Progres/BodyFatStrip';
import { useMuscleRecoveryGroups } from '../../../components/Progres/MuscleRecoveryGrid';
import { MuscleBodyMap } from '../../../components/Progres/MuscleBodyMap';
import { WeekSetsCard } from '../../../components/Progres/WeekSetsCard';
import { ObiectivCard } from '../../../components/Progres/ObiectivCard';
import { ObiectivGoalCard } from '../../../components/Progres/ObiectivGoalCard';
import { GoalPivotBanner } from '../../../components/Progres/GoalPivotBanner';
import { AlertsBanner } from '../../../components/Antrenor/AlertsBanner';
import { Sparkline } from '../../../components/pulse/Sparkline';
import { Kicker } from '../../../components/pulse/Kicker';
import { SkinStrip } from '../../../components/skins/SkinLoop';
import { Pill } from '../../../components/pulse/Pill';
import { ProgresCard } from '../../../components/Progres/ProgresCard';
import { DisplayTitle, SIGNATURE_METRICS, SectionLabel, SignatureButton, SignatureSegmented, useSignature } from '../../../components/signature';
import { useTheme } from '../../../lib/theme';
import { PressScale } from '../../../components/Press';
import { getProactiveAlerts } from '../../../../src/react/lib/engineWrappers';
import { proactiveContext } from '../../../../src/react/lib/proactiveContext';
import type { ProactiveAlert } from '../../../../src/react/lib/engineWrappers';
import { getCurrentLocale, t } from '../../../../src/i18n/index.js';

// Zone heading — quiet mono eyebrow over each section (11px uppercase ink3); with a
// Signature skin, the spaced accent section label.
function ZoneHeading({ children, testID }: { children: string; testID: string }): ReactNode {
  const { colors } = useTheme();
  const sig = useSignature();
  if (sig.shape !== 'plain') {
    return (
      <SectionLabel testID={testID} style={{ marginBottom: 10 }}>
        {children}
      </SectionLabel>
    );
  }
  return (
    <Text
      testID={testID}
      className="font-mono font-semibold uppercase"
      style={{ color: colors.ink3, fontSize: 11, letterSpacing: 1.5, marginBottom: 12 }}
    >
      {children}
    </Text>
  );
}

export default function Progres(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const gym = sig.shape === 'gym';
  // Signature screens sit on the narrower 15 dp gutter.
  const pad = signed ? SIGNATURE_METRICS.gutter : 24;
  const trendInk = signed ? sig.accent : colors.aquaInk;
  const weightLog = useProgresStore((s) => s.weightLog);

  const [alerts, setAlerts] = useState<ProactiveAlert[]>([]);
  useEffect(() => {
    setAlerts(getProactiveAlerts(proactiveContext()));
  }, []);

  const sortedWeightLog = useMemo(
    () =>
      [...weightLog].sort((a, b) => {
        const dateCmp = (a.date ?? '').localeCompare(b.date ?? '');
        if (dateCmp !== 0) return dateCmp;
        return (a.ts ?? 0) - (b.ts ?? 0);
      }),
    [weightLog],
  );
  const lastWeight = sortedWeightLog[sortedWeightLog.length - 1];
  const recoveryGroups = useMuscleRecoveryGroups();
  // The home-screen widget's calorie tap opens Progres at the calorie zone (?zone=azi).
  const { zone } = useLocalSearchParams<{ zone?: string }>();
  const scrollRef = useRef<ScrollView>(null);
  const [aziY, setAziY] = useState<number | null>(null);
  // Once per arrival: zones above settle their height after the first layout, and a
  // re-scroll on each settle would yank the user back while they scroll away.
  const scrolledToZone = useRef(false);
  useEffect(() => {
    if (signed || zone !== 'azi') { scrolledToZone.current = false; return; }
    if (aziY === null || scrolledToZone.current) return;
    scrolledToZone.current = true;
    scrollRef.current?.scrollTo({ y: Math.max(0, aziY - 12), animated: true });
  }, [zone, aziY, signed]);

  const trainingType = useOnboardingStore((s) => s.data.trainingType ?? 'gym');
  const showRecoveryZone = trainingType !== 'aerobic' && recoveryGroups.length > 0;
  const ro = signed && getCurrentLocale() === 'ro';
  const [section, setSection] = useState(zone === 'azi' ? 'nutrition' : 'recovery');
  useEffect(() => {
    if (signed && zone === 'azi') setSection('nutrition');
  }, [signed, zone]);
  const active = !showRecoveryZone && section === 'recovery' ? 'body' : section;
  const tabs = [
    ...(showRecoveryZone ? [{ key: 'recovery', label: ro ? 'Refacere' : 'Recovery' }] : []),
    { key: 'body', label: ro ? 'Corp' : 'Body' },
    { key: 'strength', label: ro ? 'Forta' : 'Strength' },
    { key: 'nutrition', label: ro ? 'Nutritie' : 'Nutrition' },
  ];

  const sparkData = useMemo(
    () => sortedWeightLog.map((w) => ({ day: w.date, kg: w.kg })),
    [sortedWeightLog],
  );
  const firstWeight = sortedWeightLog[0];
  const trendDelta =
    lastWeight && firstWeight && sortedWeightLog.length >= 2
      ? +(lastWeight.kg - firstWeight.kg).toFixed(1)
      : null;

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      ref={scrollRef}
      testID="progres-home"
      style={{ flex: 1, backgroundColor: 'transparent' }}
      contentContainerStyle={{ padding: pad, paddingTop: 24, paddingBottom: 48 }}
    >
      {/* Pulse header — display wordmark + italic tagline (Signature: brand label + display title). */}
      <SkinStrip kind="progress" bleed={pad} lead={signed ? 36 : 24}>
      {signed ? (
        <Animated.View entering={FadeInUp.duration(420)} style={{ marginBottom: 4 }}>
          <SectionLabel header={false} style={gym ? { color: sig.text } : undefined}>Andura</SectionLabel>
          <DisplayTitle size="name" style={{ marginTop: 4 }}>{t('tabs.progres.title')}</DisplayTitle>
        </Animated.View>
      ) : (
      <Animated.Text
        entering={FadeInUp.duration(420)}
        className="font-display"
        style={{ color: colors.ink, fontFamily: 'SpaceGrotesk-Bold', fontSize: 30, marginBottom: 2 }}
      >
        {t('tabs.progres.title')}
      </Animated.Text>
      )}
      {!signed && (<>
      <Animated.Text
        entering={FadeInUp.duration(420).delay(60)}
        className="font-body"
        style={{ color: signed ? sig.textMuted : colors.ink2, fontSize: 14, fontStyle: 'italic', marginBottom: signed ? 12 : 4 }}
      >
        {t('tabs.progres.subtitle')}
      </Animated.Text>
      </>)}
      </SkinStrip>
      {gym && (
        <SignatureSegmented
          style={{ marginTop: 6, marginBottom: 12 }}
          value={active}
          onChange={setSection}
          options={tabs.map(({ key, label }) => ({ key, label, testID: `focus-${key}` }))}
        />
      )}
      {signed && !gym && (
        <View style={{ flexDirection: 'row', marginBottom: 6 }}>
          {tabs.map(({ key, label }) => (
            <PressScale key={key} testID={`focus-${key}`} accessibilityRole="tab"
              accessibilityState={{ selected: active === key }} onPress={() => setSection(key)}
              style={{ flex: 1, minHeight: 48, justifyContent: 'center', alignItems: 'center',
                borderBottomWidth: 2, borderBottomColor: active === key ? sig.accent : 'transparent' }}>
              <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 13, color: active === key ? sig.accent : colors.ink2 }}>{label}</Text>
            </PressScale>
          ))}
        </View>
      )}

      {/* The finished week, folded (PWA: under the header; Signature: the Strength tab). */}
      {(!signed || active === 'strength') && <WeekSummaryCard />}

      {/* ── ZONE 1: RECUPERARE — anatomical muscle recovery body map (PWA top). */}
      {showRecoveryZone && (!signed || active === 'recovery') && (
        <Animated.View entering={FadeInUp.duration(440).delay(100)} testID="progres-zone-recovery">
      {!signed && (<>
          <ZoneHeading testID="progres-zone-recovery-heading">{t('progres.zone.recuperare')}</ZoneHeading>
      </>)}
          <MuscleBodyMap />
          <WeekSetsCard />
        </Animated.View>
      )}

      {/* ── ZONE 2: OBIECTIV — Goal selector first, then Target Weight (PWA). ── */}
      {(!signed || active === 'body') && (<>
      <Animated.View entering={FadeInUp.duration(440).delay(180)} testID="progres-zone-obiectiv">
      {!signed && (<>
        <ZoneHeading testID="progres-zone-obiectiv-heading">{t('progres.zone.obiectiv')}</ZoneHeading>
      </>)}
        {/* #15 dp_auto_pivot_v1 — near-ceiling goal-pivot suggestion (null when none). */}
        <GoalPivotBanner />
        <ObiectivGoalCard />
        <ObiectivCard />
      </Animated.View>
      </>)}

      {/* ── ZONE 3: COMPOZITIE — BodyFat + Projection + GoalForecast (no legacy HeatMapWeekly). */}
      {(!signed || active === 'body' || active === 'strength') && (<>
      <Animated.View entering={FadeInUp.duration(440).delay(260)} testID="progres-zone-compozitie">
      {!signed && (<>
        <ZoneHeading testID="progres-zone-compozitie-heading">{t('progres.zone.compozitie')}</ZoneHeading>
      </>)}
      {(!signed || active === 'body') && (<>
        <BodyFatStrip />
        <ProjectionStrip />
      </>)}
        <GoalForecastBlock section={signed ? (active === 'body' ? 'body' : 'strength') : undefined} />
      {(!signed || active === 'strength') && (<>

        <LiftTrendCard />
      </>)}
      </Animated.View>
      </>)}

      {/* ── ZONE 4: AZI — merged "Target Today" hero. ─────────────────────── */}
      {(!signed || active === 'nutrition') && (<>
      <Animated.View
        entering={FadeInUp.duration(440).delay(340)}
        testID="progres-zone-azi"
        onLayout={(e) => setAziY(e.nativeEvent.layout.y)}
      >
      {!signed && (<>
        <ZoneHeading testID="progres-zone-azi-heading">{t('progres.zone.azi')}</ZoneHeading>
      </>)}
        <TDEEStrip />
        {isMetabolicScreenOn() && (signed ? (
          <SignatureButton
            testID="cta-metabolic"
            variant="secondary"
            label={t('progres.metabolic.row')}
            onPress={() => goto('metabolic')}
            trailingIcon={<ChevronRight size={18} color={sig.accent} />}
            style={{ marginBottom: 16 }}
          />
        ) : (
          <PressScale
            testID="cta-metabolic"
            accessibilityRole="button"
            onPress={() => goto('metabolic')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 16,
              borderRadius: 14, borderWidth: 1, borderColor: colors.lineStrong }}
          >
            <Flame size={20} color={colors.brick} />
            <Text style={{ flex: 1, fontFamily: 'Manrope-SemiBold', fontSize: 15, color: colors.ink }}>{t('progres.metabolic.row')}</Text>
            <ChevronRight size={18} color={colors.ink2} />
          </PressScale>
        ))}
      </Animated.View>
      </>)}

      {/* ── ZONE 5: TENDINTA — weight trend Sparkline (>=2 points). ───────── */}
      {(!signed || active === 'body') && sparkData.length >= 2 && (
        <Animated.View entering={FadeIn.duration(480).delay(400)} testID="progres-zone-tendinta">
      {!signed && (<>
          <ZoneHeading testID="progres-zone-tendinta-heading">{t('progres.zone.tendinta')}</ZoneHeading>
      </>)}
          <ProgresCard
            glow="aqua"
            testID="progres-trend-sparkline"
            style={{ padding: 16, marginBottom: 16 }}
            accessibilityLabel={t('progres.weight.trendAriaLabel')}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <Kicker color={trendInk}>{t('progres.weight.trendTitle')}</Kicker>
              {trendDelta !== null && (
                <Pill color={trendDelta <= 0 ? colors.olive : colors.emberInk}>
                  {trendDelta > 0 ? '+' : ''}
                  {trendDelta} kg
                </Pill>
              )}
            </View>
            <Sparkline data={sparkData} color={trendInk} />
          </ProgresCard>
        </Animated.View>
      )}

      {/* ── ZONE 6: ACTIUNI — alerts + log/measure CTAs. ──────────────────── */}
      <Animated.View entering={FadeInUp.duration(440).delay(460)} testID="progres-zone-actiuni">
      {!signed && (<>
        <ZoneHeading testID="progres-zone-actiuni-heading">{t('progres.zone.actiuni')}</ZoneHeading>
      </>)}
        {alerts.length > 0 && (
          <Text
            testID="alerte-azi-label"
            className="uppercase font-semibold"
            style={{ color: colors.ink2, fontSize: 12, letterSpacing: 0.4, marginBottom: 8 }}
          >
            {t('progres.alertsToday')}
          </Text>
        )}
        <AlertsBanner alerts={alerts} />
      {(!signed || active === 'body' || active === 'recovery') && (<>
        {signed ? (
          <SignatureButton
            testID="cta-log-weight"
            label={t('progres.logWeightToday')}
            onPress={() => goto('log-weight')}
            trailingIcon={<Scale size={20} color={sig.onAccent} />}
            style={{ marginBottom: 12 }}
          />
        ) : (
        <PressScale testID="cta-log-weight" onPress={() => goto('log-weight')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 12,
            borderRadius: 14, backgroundColor: colors.brick }}>
          <Scale size={20} color={colors.paper} />
          <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 16, color: colors.paper }}>{t('progres.logWeightToday')}</Text>
        </PressScale>
        )}
      </>)}
        {lastWeight && (!signed || active === 'body') && (signed ? (
          <SignatureButton
            testID="cta-weight-timeline"
            variant="secondary"
            label={t('progres.viewWeightTrend')}
            onPress={() => goto('weight-timeline')}
            trailingIcon={<LineChart size={20} color={sig.accent} />}
            style={{ marginBottom: 12 }}
          />
        ) : (
          <PressScale
            onPress={() => goto('weight-timeline')}
            testID="cta-weight-timeline"
            style={{
              width: '100%',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              padding: 16,
              marginBottom: 12,
              borderRadius: 14,
              backgroundColor: colors.paper2,
              borderWidth: 1,
              borderColor: colors.lineStrong,
            }}
          >
            <LineChart size={20} color={colors.ink} />
            <Text className="font-semibold" style={{ fontSize: 16, color: colors.ink }}>
              {t('progres.viewWeightTrend')}
            </Text>
          </PressScale>
        ))}
      </Animated.View>
    </ScrollView>
  );
}
