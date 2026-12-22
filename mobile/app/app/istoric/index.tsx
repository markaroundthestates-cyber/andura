import { useEffect, useState } from 'react';
// ══ ISTORIC — Tab 3 of 4 (RN port) ════════════════════════════════════════
// RN twin of src/react/routes/screens/istoric/Istoric.tsx. Landing for the
// history tab: streak/sessions/records stat trio (accent-tinted, count-up),
// CalendarHeatmap, RatingsStrip90Day, and expandable session and record lists.
//
// §F-istoric-08 — Romanian no-diacritics weekday/month via the i18n bundle
// (weekdays.relativeShort + months.short), format "<Weekday> · <DD> <mon>".

import { ScrollView, View, Text, Pressable } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { router } from 'expo-router';
import { History, Flame, Trophy, ChevronDown, type LucideIcon } from 'lucide-react-native';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { useOnboardingStore } from '../../../../src/react/stores/onboardingStore';
import { useAerobicStore } from '../../../../src/react/stores/aerobicStore';
import { getPRHistoryAll, getStreakStats } from '../../../../src/react/lib/prHistoryAggregate';
import { classRows } from '../../../../src/react/lib/classRows';
import { getArchivedSessionCount } from '../../../../src/react/lib/dexieMigration';
import { CalendarHeatmap } from '../../../components/Istoric/CalendarHeatmap';
import { RatingsStrip90Day } from '../../../components/Istoric/RatingsStrip90Day';
import { VirtualSessionList, type SessionRow } from '../../../components/Istoric/VirtualSessionList';
import { useCountUp } from '../../../lib/useCountUp';
import type { PulseGlowVariant } from '../../../components/pulse/PulseCard';
import { Card } from '../../../components/cont/fields';
import { DisplayTitle, SectionLabel, SignatureSegmented, useSignature } from '../../../components/signature';
import { useTheme } from '../../../lib/theme';
import { getCurrentLocale, t } from '../../../../src/i18n/index.js';

// §F-istoric-08 — weekday + month labels via i18n. Guard NaN/Invalid → em-dash.
function formatDate(ts: number): string {
  if (!Number.isFinite(ts)) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const weekday = t(`weekdays.relativeShort.${d.getDay()}`);
  const day = d.getDate();
  const month = t(`months.short.${d.getMonth()}`);
  return `${weekday} · ${day} ${month}`;
}

export default function Istoric() {
  const { colors } = useTheme();
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  // Classes only: a class is this user's session. null for everyone else.
  const classesOnly = useOnboardingStore((s) => s.data.trainingType === 'aerobic');
  const classes = useAerobicStore((s) => s.sessions);
  const emptyKey = classesOnly ? 'emptyClasses' : 'empty';
  // Subscribe to streak via selector so the trio re-renders on change.
  useWorkoutStore((s) => s.streak);

  const sorted: SessionRow[] = [...sessionsHistory, ...classRows(classes)].sort((a, b) => b.ts - a.ts);
  const stats = getStreakStats();
  // Sessions past the store's 500 cap live in the archive: the lifetime tile adds
  // them (PWA Istoric parity); 0 until the count resolves.
  const [archivedCount, setArchivedCount] = useState(0);
  useEffect(() => {
    let alive = true;
    getArchivedSessionCount().then((n) => { if (alive) setArchivedCount(n); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const prHistory = getPRHistoryAll();
  const [tab, setTab] = useState<'sessions' | 'records'>('sessions');
  const [openRecord, setOpenRecord] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const count = tab === 'sessions' ? sorted.length : prHistory.length;
  const preview = 3;
  const signature = useSignature();
  const skinned = signature.shape !== 'plain';
  const [day, setDay] = useState<{ key: string; timestamps: number[] } | null>(null);
  const filterDay = skinned && day && tab === 'sessions' ? day : null;
  const pickTab = (key: 'sessions' | 'records'): void => {
    if (key !== tab) setExpanded(false);
    setTab(key);
  };

  return (
    <ScrollView
      testID="istoric-home"
      style={{ flex: 1, backgroundColor: 'transparent' }}
      contentContainerStyle={{ padding: 22 }}
    >
      {skinned ? (
        <Animated.View entering={FadeInUp.duration(420)} style={{ marginBottom: 16 }}>
          <SectionLabel header={false} style={signature.shape === 'gym' ? { color: signature.text } : undefined}>Andura</SectionLabel>
          <DisplayTitle size="name" style={{ marginTop: 4 }}>{t('tabs.istoric.title')}</DisplayTitle>
        </Animated.View>
      ) : (
        <Animated.Text
          entering={FadeInUp.duration(420)}
          className="font-display"
          style={{ fontSize: 30, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginBottom: 16 }}
        >
          {t('tabs.istoric.title')}
        </Animated.Text>
      )}

      {/* Streak stats trio — staggered card-rise (volt/aqua/ember). */}
      <View testID="istoric-stats-grid" style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
        <HistStat icon={Flame} color={colors.olive} glow="volt" value={stats.currentStreak} label={t('istoric.landing.statDaysStreak')} testId="stats-streak" delayMs={80} />
        <HistStat icon={History} color={colors.aquaInk} glow="aqua" value={stats.totalSessions + archivedCount + classes.length} label={t('istoric.landing.statTotalSessions')} testId="stats-total" delayMs={150} />
        <HistStat icon={Trophy} color={colors.emberInk} glow="ember" value={stats.prCount} label={t('istoric.landing.statRecords')} testId="stats-pr" delayMs={220} />
      </View>

      <Animated.View entering={FadeInUp.duration(460).delay(300)}>
        <CalendarHeatmap accent={skinned ? signature.accent : undefined} selected={filterDay?.key} onDay={skinned ? value => {
          setDay(value);
          // Picking a day shows its sessions; clearing (second tap, month change) leaves the tab alone.
          if (value) {
            setTab('sessions');
            setExpanded(false);
          }
        } : undefined} />
      </Animated.View>

      {(!skinned || signature.shape === 'gym') && (<>
      <Animated.View entering={FadeInUp.duration(460).delay(380)}>
        <RatingsStrip90Day />
      </Animated.View>
      </>)}

      {skinned ? (
        <SignatureSegmented
          accessibilityLabel={t('istoric.landing.segAriaLabel')}
          style={{ marginBottom: 8 }}
          value={tab}
          onChange={pickTab}
          options={(['sessions', 'records'] as const).map((key) => ({
            key,
            label: t(key === 'sessions' ? 'istoric.landing.segSessions' : 'istoric.landing.segRecords'),
            testID: `istoric-tab-${key}`,
          }))}
        />
      ) : (
      <View role="tablist" accessibilityLabel={t('istoric.landing.segAriaLabel')} style={{ flexDirection: 'row', backgroundColor: colors.surface.glass2, borderRadius: 28, padding: 4, marginBottom: 16 }}>
        {(['sessions', 'records'] as const).map((key) => (
          <Pressable key={key} testID={`istoric-tab-${key}`} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
            onPress={() => {
              if (key !== tab) setExpanded(false);
              setTab(key);
            }}
            style={{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 24, backgroundColor: tab === key ? colors.accent.volt : 'transparent' }}>
            <Text style={{ fontFamily: 'SpaceMono-Bold', fontSize: 12, color: tab === key ? colors.onAccent : colors.ink2 }}>
              {t(key === 'sessions' ? 'istoric.landing.segSessions' : 'istoric.landing.segRecords')}
            </Text>
          </Pressable>
        ))}
      </View>
      )}

      {tab === 'records' && prHistory.length === 0 && (
        <Animated.View
          entering={FadeInUp.duration(320)}
          testID="istoric-records-empty"
          style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 48 }}
        >
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 32,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 16,
              backgroundColor: colors.paper2,
            }}
          >
            <Trophy size={28} color={colors.brick} />
          </View>
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink, marginBottom: 4, textAlign: 'center' }}>
            {t('istoric.prWallScreen.emptyTitle')}
          </Text>
          <Text style={{ fontSize: 14, color: colors.ink2, maxWidth: 280, textAlign: 'center' }}>
            {t('istoric.prWallScreen.emptyBody')}
          </Text>
        </Animated.View>
      )}
      {tab === 'records' && prHistory.length > 0 && (
        <Animated.View entering={FadeInUp.duration(240)} testID="istoric-pr-wall">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Trophy size={16} color={colors.emberInk} />
              <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>
                {t('istoric.landing.recordsHeading', { n: prHistory.length })}
              </Text>
            </View>
          </View>
          <View style={{ gap: 8 }}>
            {(expanded ? prHistory : prHistory.slice(0, preview)).map((pr, idx) => (
              <Card tight key={`${pr.exerciseId}-${pr.sessionTs}-${idx}`}>
                <Pressable testID={`pr-row-${idx}`} accessibilityRole="button" accessibilityState={{ expanded: openRecord === idx }}
                  hitSlop={4} onPress={() => setOpenRecord((prev) => prev === idx ? null : idx)}
                  style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 8 }}>
                  <Text numberOfLines={1} style={{ flex: 1, fontFamily: 'Manrope-Medium', color: colors.ink }}>{pr.exerciseName}</Text>
                  <ChevronDown size={16} color={colors.ink3} style={{ transform: [{ rotate: openRecord === idx ? '180deg' : '0deg' }] }} />
                </Pressable>
                {openRecord === idx && (
                  <Text testID={`pr-row-detail-${idx}`} className="font-mono" style={{ fontSize: 13, color: colors.ink2, paddingHorizontal: 12, paddingBottom: 12 }}>
                    {t('istoric.landing.recordSummary', { kg: pr.kg, reps: pr.reps, oneRM: pr.oneRMEstimate })}
                  </Text>
                )}
              </Card>
            ))}
          </View>
        </Animated.View>
      )}

      {tab === 'sessions' && (sorted.length === 0 ? (
        <Animated.View entering={FadeInUp.duration(460).delay(600)} testID="istoric-empty" style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 48 }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 32,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 16,
              backgroundColor: colors.paper2,
            }}
          >
            <History size={28} color={colors.brick} />
          </View>
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink, marginBottom: 4, textAlign: 'center' }}>
            {t(`istoric.landing.${emptyKey}Title`)}
          </Text>
          <Text style={{ fontSize: 14, color: colors.ink2, maxWidth: 280, textAlign: 'center' }}>
            {t(`istoric.landing.${emptyKey}Body`)}
          </Text>
        </Animated.View>
      ) : (
        <View testID="istoric-sessions">
          <VirtualSessionList
            sorted={filterDay ? sorted.filter(s => s.aerobic ? s.aerobic.date === filterDay.key : filterDay.timestamps.includes(s.ts)) : expanded ? sorted : sorted.slice(0, preview)}
            formatDate={formatDate}
            onSelect={(ts) => router.push(`/app/istoric/${ts}` as never)}
          />
        </View>
      ))}
      {filterDay && (
        <Pressable onPress={() => setDay(null)} accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }}>
          <Text style={{ color: colors.ink }}>{filterDay.key}   ·   {getCurrentLocale() === 'ro' ? 'Toate sesiunile' : 'All sessions'}  ×</Text>
        </Pressable>
      )}
      {!filterDay && count > preview && (
        <Pressable testID="istoric-expand" accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
          style={{ padding: 14, flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ fontFamily: 'Manrope-SemiBold', color: colors.brickDark }}>
            {expanded ? t('istoric.landing.showLess') : t('istoric.landing.showAllCount', { n: count })}
          </Text>
          <ChevronDown size={16} color={colors.brickDark} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />
        </Pressable>
      )}
    </ScrollView>
  );
}

// Pulse stat tile — accent-tinted radial wash approximated with a tinted
// surface (RN has no radial-gradient primitive without expo-linear-gradient;
// the soft tint reads on-brand) + colored icon + animated count-up + label.
function HistStat({
  icon: Icon,
  color,
  glow,
  value,
  label,
  testId,
  delayMs,
}: {
  icon: LucideIcon;
  color: string;
  glow: PulseGlowVariant;
  value: number;
  label: string;
  testId: string;
  delayMs: number;
}) {
  const { colors } = useTheme();
  const display = useCountUp(value);
  const shape = useSignature().shape;
  if (shape !== 'plain') {
    return (
      <View style={{ flex: 1, paddingVertical: 8 }}>
        <Text testID={testId} style={{ color: colors.ink, fontFamily: 'SpaceGrotesk-Bold', fontSize: 22 }}>{display}</Text>
        <Text style={{ color: shape === 'gym' ? colors.ink : colors.ink2, fontSize: 12 }}>{label}</Text>
      </View>
    );
  }
  return (
    <Animated.View entering={FadeInUp.duration(440).delay(delayMs)} style={{ flex: 1 }}>
      <Card
        tight
        glow={glow}
        style={{
          paddingHorizontal: 8,
          paddingVertical: 16,
          alignItems: 'center',
        }}
      >
        <Icon size={18} color={color} />
        <Text testID={testId} className="font-display" style={{ fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginTop: 6 }}>
          {display}
        </Text>
        <Text style={{ fontSize: 11, color: colors.ink2, marginTop: 2, textAlign: 'center' }}>{label}</Text>
      </Card>
    </Animated.View>
  );
}
