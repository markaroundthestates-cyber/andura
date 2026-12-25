// ══ ANTRENOR HOME (RN port, route '/app/antrenor') ════════════════════════
// RN twin of src/react/routes/screens/antrenor/Antrenor.tsx. The Coach home: a
// single vertical scroll stack (ResumeSession / Reactivate / Patterns / Alerts
// / ReadinessOrb hero / PR banner / CoachToday|CoachRest / Calendar7Day /
// Both-mode aerobic / PRWall). ALL store + engine logic is kept 1:1 (the §44-C1
// inline mode derivation, the schedule-reactive getCoachToday effect, the
// showReactivate / showWorkoutCard gates, the HIGH-CODE-07 error banner). Same
// testIDs (antrenor-home, antrenor-header-date, antrenor-error-banner,
// readiness-hero, readiness-empty-microcopy) + i18n keys.
//
// Web→RN: react-router useNavigate → mobile/lib/nav goto(); <section>→ScrollView
// + <View>; the persona-N CSS wrapper class is dropped (the persona scaling was
// a CSS-var transform with no RN equivalent yet — design-polish wave).

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, View, Text, Pressable, Image, InteractionManager } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated from 'react-native-reanimated';
import { Zap, ArrowRight } from 'lucide-react-native';
import { useEntrance } from '../../../lib/motion';
import { gymScroll, useGym } from '../../../components/skins/GymScene';
import { useWorkoutStore, getCurrentMode } from '../../../../src/react/stores/workoutStore';
import { leaveLive } from '../../../../src/react/lib/liveSession';
import { useCoachStore } from '../../../../src/react/stores/coachStore';
import { useScheduleStore } from '../../../../src/react/stores/scheduleStore';
import { useOnboardingStore } from '../../../../src/react/stores/onboardingStore';
import { useAerobicStore } from '../../../../src/react/stores/aerobicStore';
import { useSettingsStore } from '../../../../src/react/stores/settingsStore';
import { getCoachToday } from '../../../../src/react/lib/coachDirectorAggregate';
import type { CoachTodayOutput } from '../../../../src/react/lib/coachDirectorAggregate';
import { planFingerprint } from '../../../../src/react/lib/planCache';
import { newComposeRun, ComposeSuperseded } from '../../../../src/engine/composeSteps.js';
import type { ComposeRun } from '../../../../src/engine/composeSteps.js';
import { getTodayReadiness } from '../../../../src/engine/readiness.js';
import { kv } from '../../../../src/storage/kv';
import { t } from '../../../../src/i18n/index.js';
import { goto } from '../../../lib/nav';
import { useTheme } from '../../../lib/theme';
import { SkinWindow } from '../../../components/skins/SkinScene';
import { rescheduleRestFromStore } from '../../../lib/restNotification';
import { getUserProfileDisplay } from '../../../components/cont/userProfile';
import { AerobicCoach } from '../../../components/Antrenor/AerobicCoach';
import { BothModeAerobicCard } from '../../../components/Antrenor/BothModeAerobicCard';
import { ResumeSessionCard } from '../../../components/Antrenor/ResumeSessionCard';
import { RejoinLine } from '../../../components/Antrenor/RejoinLine';
import { ReactivateCard } from '../../../components/Antrenor/ReactivateCard';
import { CoachTodayCard, coachTodayTitle } from '../../../components/Antrenor/CoachTodayCard';
import { sessionShortTitle } from '../../../lib/sessionShortTitle';
import { tod, todTs } from '../../../../src/db.js';
import { SignatureCoachHero } from '../../../components/Antrenor/SignatureCoachHero';
import { Decor, SIGNATURE_METRICS, useSignature } from '../../../components/signature';
import { CoachRestCard } from '../../../components/Antrenor/CoachRestCard';
import { DeloadWeekNotice } from '../../../components/Antrenor/DeloadWeekNotice';
import { ReadinessVerdict } from '../../../components/Antrenor/ReadinessVerdict';
import { PRNotificationBanner } from '../../../components/Antrenor/PRNotificationBanner';
import { PatternsBanner } from '../../../components/Antrenor/PatternsBanner';
import { AlertsBanner } from '../../../components/Antrenor/AlertsBanner';
import { Calendar7Day } from '../../../components/Calendar7Day';
import { ReadinessOrb } from '../../../components/pulse/ReadinessOrb';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { PulseMark } from '../../../components/pulse/PulseMark';
import { Kicker } from '../../../components/pulse/Kicker';
import { UserAvatar } from '../../../components/Avatar/UserAvatar';
import { TutorialGate } from '../../../components/Tutorial/TutorialGate';
import { useTutorialAnchor } from '../../../components/Tutorial/anchors';

const FOURTEEN_DAYS_MS = 14 * 86400000;
const COACH_SNAPSHOT_KEY = 'wv2-rn-coach-snapshot-v1';
const IS_JEST = typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
// The first-frame snapshot (perf: the compose takes seconds on the A13) is only
// trusted for the SAME day AND the same plan inputs (planCache fingerprint:
// storage + session history + time budget + last rating). A day-only key showed
// a plan composed before the energy-check / a new session / a time-budget pick
// until the slow recompute landed — e.g. a 30-50 min band while the PWA, which
// always composes fresh, already showed 28-48.
type CoachSnapshot = { day: string; fp: string; data: CoachTodayOutput };
let _cachedCoach: CoachSnapshot | null = null;

function snapshotStillValid(snap: { day?: string; fp?: string } | null): boolean {
  if (!snap || snap.day !== todayLocalKey() || typeof snap.fp !== 'string') return false;
  return snap.fp === planFingerprint();
}

function todayLocalKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// Same-process snapshot: the fingerprint's per-key hashes are warm, so the check
// is cheap enough for the first frame.
function readMemoryCoachSnapshot(): CoachTodayOutput | null {
  if (!_cachedCoach) return null;
  return snapshotStillValid(_cachedCoach) ? _cachedCoach.data : null;
}

// Cold start: the first fingerprint hashes the whole store, so this runs just
// after the first frame (the compose that follows reuses the warmed hashes).
function readPersistedCoachSnapshot(): CoachTodayOutput | null {
  if (_cachedCoach) return readMemoryCoachSnapshot();
  if (IS_JEST) return null;
  try {
    const raw = kv.getItem(COACH_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { day?: string; fp?: string; data?: CoachTodayOutput };
    if (parsed?.data && snapshotStillValid(parsed)) {
      _cachedCoach = { day: parsed.day as string, fp: parsed.fp as string, data: parsed.data };
      return parsed.data;
    }
  } catch {
    // Ignore malformed snapshot and fall back to fresh engine compute.
  }
  return null;
}

// What a compose started from. Taken BEFORE it runs: the compose yields, so a set, an
// energy check or a sync can land in the middle, and a stamp read at the end would mark
// the older plan valid for the newer state.
type SnapshotStamp = { day: string; fp: string | null };
function snapshotStamp(): SnapshotStamp {
  try {
    return { day: todayLocalKey(), fp: planFingerprint() };
  } catch {
    return { day: todayLocalKey(), fp: null };
  }
}

function writePersistedCoachSnapshot(data: CoachTodayOutput, { day, fp }: SnapshotStamp): void {
  if (fp === null) {
    _cachedCoach = null;
    return;
  }
  const snap: CoachSnapshot = { day, fp, data };
  _cachedCoach = snap;
  if (IS_JEST) return;
  try {
    kv.setItem(COACH_SNAPSHOT_KEY, JSON.stringify(snap));
  } catch {
    // Soft-fail snapshot persistence.
  }
}

function formatHeaderDate(now: Date): string {
  if (Number.isNaN(now.getTime())) return '—';
  const weekday = t(`weekdays.full.${now.getDay()}`);
  const day = now.getDate();
  const month = t(`months.short.${now.getMonth()}`);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const sep = t('antrenor.header.dateSeparator');
  return `${weekday}, ${day} ${month} ${sep} ${hh}:${mm}`;
}

export default function Antrenor(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signature = sig.shape !== 'plain';
  const trainingType = useOnboardingStore((s) => s.data.trainingType ?? 'gym');
  const phase = useWorkoutStore((s) => s.phase);
  const exIdx = useWorkoutStore((s) => s.exIdx);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const pausedSnapshot = useWorkoutStore((s) => s.pausedSnapshot);
  const lastSession = useWorkoutStore((s) => s.lastSession);
  const sessionsHistoryLen = useWorkoutStore((s) => s.sessionsHistory.length);
  // A class logged or deleted on this screen changes what is recovering.
  const loggedClasses = useAerobicStore((s) => (trainingType === 'both' ? s.sessions : null));
  const prHit = useWorkoutStore((s) => s.prHit);
  const resumeSession = useWorkoutStore((s) => s.resumeSession);
  const discardSession = useWorkoutStore((s) => s.discardSession);
  // A pause mid-rest cancelled the OS alert; resuming re-arms it for the time left
  // (the countdown keeps running here on the hub, before the workout reopens).
  const energyCtaAnchor = useTutorialAnchor('readiness-energy-check-cta');
  const handleResume = useCallback((): void => {
    resumeSession();
    rescheduleRestFromStore(useWorkoutStore.getState());
  }, [resumeSession]);
  const mode = getCurrentMode({ phase, sessionStart, pausedSnapshot, lastSession, exIdx });
  const pausedSnap = mode.kind === 'paused' ? mode.snapshot : null;
  const schedContext = useCoachStore((s) => s.schedContext);
  const reactivateDismissed = useCoachStore((s) => s.reactivateDismissed);
  const dismissReactivate = useCoachStore((s) => s.dismissReactivate);
  const scheduleDays = useScheduleStore((s) => s.days);
  const scheduleEditMode = useScheduleStore((s) => s.editMode);
  const setScheduleEditMode = useScheduleStore((s) => s.setEditMode);
  // Rest-day "train today" override scrolls the week calendar into view (PWA
  // calendarRef.scrollIntoView): the ScrollView ref + the calendar's layout y.
  const scrollRef = useRef<ScrollView>(null);
  const calendarY = useRef<number>(0);
  const avatarId = useSettingsStore((s) => s.avatarId ?? null);
  const profileInitial = getUserProfileDisplay().initial;

  const [coach, setCoach] = useState<CoachTodayOutput | null>(() => readMemoryCoachSnapshot());
  // Cold start: the compose waits until the persisted snapshot was read AND committed.
  // Started on its own timer it could run first: the snapshot's render then queued
  // behind seconds of synchronous compose and the hero appeared only with the fresh plan.
  const [coldReadDone, setColdReadDone] = useState<boolean>(() => _cachedCoach !== null || IS_JEST);
  useEffect(() => {
    if (coldReadDone) return undefined;
    const timer = setTimeout(() => {
      const snap = readPersistedCoachSnapshot();
      if (snap) setCoach((prev) => prev ?? snap);
      setColdReadDone(true);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [coachError, setCoachError] = useState<boolean>(false);
  // A day planned in the calendar for which the engine has no workout: a rest day then, not a
  // card with made-up minutes. Read when the plan arrives, so a day toggled later still swaps at once.
  const [noPlanToday, setNoPlanToday] = useState<boolean>(false);
  const [readinessTick, setReadinessTick] = useState<number>(0);

  // The refresh still composing. A newer trigger (focus, cloud sync, schedule) supersedes
  // it: the compose yields between steps now, so the sync callback lands mid-compose and
  // the old run stops at its next step instead of finishing a plan nobody will show.
  const coachRunRef = useRef<ComposeRun | null>(null);
  const refreshCoach = useCallback(() => {
    if (scheduleEditMode || !coldReadDone) return () => {};
    let cancelled = false;
    const run = () => {
      if (coachRunRef.current) coachRunRef.current.superseded = true;
      const coachRun = newComposeRun();
      coachRunRef.current = coachRun;
      const stamp = snapshotStamp();
      getCoachToday({ run: coachRun })
        .then((c) => {
          if (!cancelled && !coachRun.superseded) {
            writePersistedCoachSnapshot(c, stamp);
            setCoach(c);
            setNoPlanToday(c.isRestDay && useScheduleStore.getState().days[(new Date().getDay() + 6) % 7] === 'training');
            setCoachError(false);
            setReadinessTick((n) => n + 1);
          }
        })
        .catch((e: unknown) => {
          if (!cancelled && !(e instanceof ComposeSuperseded)) setCoachError(true);
        });
    };
    if (IS_JEST) {
      run();
      return () => {
        cancelled = true;
      };
    }
    // After the running interactions (tab switch, entrance animations); the compose
    // itself yields between steps (composeSteps), so taps get through while it runs.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(run, _cachedCoach ? 32 : 16);
    });
    return () => {
      cancelled = true;
      task.cancel();
      if (timer !== null) clearTimeout(timer);
    };
  }, [scheduleEditMode, coldReadDone]);

  // Re-evaluate readiness + plan whenever Antrenor regains focus (e.g. returning
  // from energy-check) so ReadinessOrb updates immediately.
  useFocusEffect(
    useCallback(() => {
      setReadinessTick((n) => n + 1);
      return refreshCoach();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the three are why it runs again
    }, [refreshCoach, scheduleDays, sessionsHistoryLen, loggedClasses]),
  );

  // Re-evaluate when background Firebase cloud sync finishes pulling `readiness`
  // or `logs` into DB (fixes cold-boot race where Antrenor mounted before sync).
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onSynced = (): void => {
      setReadinessTick((n) => n + 1);
      refreshCoach();
    };
    window.addEventListener('andura:synced', onSynced);
    return () => {
      window.removeEventListener('andura:synced', onSynced);
    };
  }, [refreshCoach]);

  // Left open overnight and brought back: another day, another plan. The sync above would
  // redo it, but only with signal.
  const shownDay = useRef(todayLocalKey());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || shownDay.current === todayLocalKey()) return;
      shownDay.current = todayLocalKey();
      setReadinessTick((n) => n + 1);
      refreshCoach();
    });
    return () => sub.remove();
  }, [refreshCoach]);

  const readiness = coach?.readiness ?? null;
  // readinessTick guarantees fresh DB.get('readiness') read after focus / cloud sync.
  void readinessTick;
  const energyCheckDoneToday = getTodayReadiness() != null;
  // Today's check exists but the plan (and its readiness read) is still composing:
  // a neutral loading line, never the "run today's energy check" prompt.
  const readinessLoading = coach === null && !coachError && energyCheckDoneToday;
  const hasTrainedBefore = sessionsHistoryLen > 0;

  const enterHeader = useEntrance(0);
  const enterHero = useEntrance(1);
  const gym = useGym();
  useEffect(() => () => gymScroll.setValue(0), []);
  const enterCoach = useEntrance(2);
  const enterCalendar = useEntrance(3);

  const showReactivate =
    lastSession !== null &&
    Date.now() - lastSession.ts > FOURTEEN_DAYS_MS &&
    !reactivateDismissed &&
    pausedSnap === null;

  const todayIdx = (new Date().getDay() + 6) % 7;
  const todayScheduleKind = scheduleDays[todayIdx];
  const doneToday = useWorkoutStore((st) => st.sessionsHistory.find((s) => Number.isFinite(s.ts) && todTs(s.ts) === tod()));
  const showWorkoutCard =
    todayScheduleKind !== undefined
      ? todayScheduleKind === 'training' && (!noPlanToday || doneToday !== undefined)
      : coach !== null
        ? !coach.isRestDay
        : schedContext === 'workout';

  // Signature hero title: today's session once the plan is in (never a provisional one),
  // the one he did once it is done (the plan then is an optional second session), the
  // recovery title on a rest day.
  const heroTitle = showWorkoutCard ? (doneToday ? sessionShortTitle(doneToday) : coach ? coachTodayTitle(coach.plannedWorkout) : null) : t(hasTrainedBefore ? 'coachRest.title' : 'coachRest.firstTitle');

  const handleStart = (): void => {
    goto(energyCheckDoneToday ? 'time-budget' : 'energy-check');
  };

  // Same rule as Start (PWA): skip the energy-check once it is done today.
  const handleReactivateStart = (): void => {
    goto(energyCheckDoneToday ? 'time-budget' : 'energy-check');
  };

  // Rest-day full-session override (PWA parity): the week calendar is the single
  // control for "am I training today". Open its edit mode and scroll it into view
  // so the user picks today; the live schedule then swaps in CoachTodayCard.
  const handleOverrideToCalendar = (): void => {
    setScheduleEditMode(true);
    scrollRef.current?.scrollTo({ y: Math.max(0, calendarY.current - 120), animated: true });
  };

  if (trainingType === 'aerobic') {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: 'transparent' }} contentContainerStyle={{ flexGrow: 1 }}>
        <AerobicCoach />
      </ScrollView>
    );
  }

  // Error / resume / reactivate outrank everything below the header (Signature renders them inside the hero, above the ring).
  const priorityCards = (
    <>
      {coachError && (
        <View
          testID="antrenor-error-banner"
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={{
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
            marginBottom: 16,
            backgroundColor: colors.status.dangerBg,
            borderColor: colors.status.dangerBorder,
          }}
        >
          <Text style={{ fontSize: 16, color: colors.ink }}>{t('antrenor.errorBanner')}</Text>
        </View>
      )}

      {pausedSnap && (
        <ResumeSessionCard snapshot={pausedSnap} onResume={handleResume} onDiscard={() => { void leaveLive(); discardSession(); }} />
      )}

      <RejoinLine />

      {showReactivate && lastSession && (
        <ReactivateCard
          lastSession={lastSession}
          onStart={handleReactivateStart}
          onDismiss={dismissReactivate}
        />
      )}
    </>
  );

  return (
    <ScrollView
      ref={scrollRef}
      testID="antrenor-home"
      onScroll={gym ? (e) => gymScroll.setValue(e.nativeEvent.contentOffset.y) : undefined}
      scrollEventThrottle={16}
      accessibilityLabel={t('antrenor.ariaLabel')}
      style={{ flex: 1, backgroundColor: 'transparent' }}
      contentContainerStyle={{ paddingTop: signature ? 4 : 16, paddingHorizontal: signature ? SIGNATURE_METRICS.gutter : 20, paddingBottom: 24 }}
    >
      {signature ? (
        <Animated.View entering={enterHeader}>
          <SignatureCoachHero
            dateLabel={formatHeaderDate(new Date())}
            title={heroTitle}
            subtitle={t('antrenor.subtitle')}
            readiness={readiness}
            energyCheckDoneToday={energyCheckDoneToday}
            readinessLoading={readinessLoading}
            hasTrainedBefore={hasTrainedBefore}
            energyCtaAnchor={energyCtaAnchor}
            avatarId={avatarId}
            profileInitial={profileInitial}
            priority={priorityCards}
          />
        </Animated.View>
      ) : (
      <>
      {/* Pulse header — mono date eyebrow, display title + PulseMark, serif subtitle. */}
      <Animated.View entering={enterHeader} style={{ marginBottom: 16 }}>
        <Text
          testID="antrenor-header-date"
          className="font-mono"
          style={{ fontSize: 11, letterSpacing: 0.6, color: colors.ink3 }}
        >
          {formatHeaderDate(new Date())}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
          <Text className="font-display" style={{ fontSize: 30, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
            {t('tabs.antrenor.title')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <PulseMark size={34} />
            <Pressable
              onPress={() => goto('cont')}
              testID="antrenor-header-avatar"
              hitSlop={7}
              accessibilityRole="button"
              accessibilityLabel={t('cont.avatar.headerLabel')}
            >
              <UserAvatar own avatarId={avatarId} initial={profileInitial} size={34} />
            </Pressable>
          </View>
        </View>
        <Text className="font-serif" style={{ fontFamily: 'SpaceGrotesk', fontStyle: 'italic', fontSize: 14, color: colors.ink2, marginTop: 2 }}>
          {t('antrenor.subtitle')}
        </Text>
      </Animated.View>

      <SkinWindow height={150} />
      </>
      )}

      {!signature && priorityCards}

      <PatternsBanner banners={coach?.patternsBanner ?? []} />
      <AlertsBanner alerts={coach?.alerts ?? []} />

      {/* Pulse readiness HERO — translucent glass card + aqua wash + tappable orb + energy-check CTA.
          Signature: the readiness ring lives in the hero above. */}
      {!signature && (
      <Animated.View entering={enterHero}>
        <PulseCard
          glow="aqua"
          testID="readiness-hero"
          style={{
            padding: 16,
            marginBottom: 16,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <Pressable
            onPress={() => goto('energy-check')}
            testID="readiness-orb-rerun"
            accessibilityRole="button"
            accessibilityLabel={t('antrenor.energyCheckRerunAria')}
          >
            <ReadinessOrb
              score={readiness ? readiness.score : null}
              label={t('stats.readiness')}
              canPR={readiness?.canPR ?? false}
            />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Kicker color={colors.aquaInk}>{t('readinessVerdictWidget.ariaLabel')}</Kicker>
            {readiness ? (
              <>
                <View style={{ marginTop: 6 }}>
                  <ReadinessVerdict readiness={readiness} />
                </View>
                {readiness.canPR && (
                  <View
                    testID="pulse-pill"
                    style={{
                      alignSelf: 'flex-start',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      marginTop: 6,
                      paddingHorizontal: 11,
                      paddingVertical: 5,
                      borderRadius: 999,
                      backgroundColor: colors.accent.volt,
                    }}
                  >
                    <Zap size={12} color={colors.onAccent} fill={colors.onAccent} />
                    <Text
                      className="font-mono uppercase"
                      style={{ flexShrink: 1, fontFamily: 'SpaceMono-Bold', fontSize: 11, lineHeight: 16, letterSpacing: 0.6, color: colors.onAccent }}
                    >
                      {t('antrenor.primedForPr')}
                    </Text>
                  </View>
                )}
              </>
            ) : readinessLoading ? (
              <Text
                testID="readiness-loading"
                className="font-serif"
                style={{ fontFamily: 'SpaceGrotesk', fontStyle: 'italic', fontSize: 14, color: colors.ink2, marginTop: 6 }}
              >
                {t('common.loading')}
              </Text>
            ) : (
              <Text
                testID="readiness-empty-microcopy"
                className="font-serif"
                style={{ fontFamily: 'SpaceGrotesk', fontStyle: 'italic', fontSize: 14, color: colors.ink2, marginTop: 6 }}
              >
                {t(hasTrainedBefore ? 'antrenor.readinessEmptyReturning' : 'antrenor.readinessEmpty')}
              </Text>
            )}
            {!energyCheckDoneToday && (
              <View ref={energyCtaAnchor} collapsable={false} style={{ marginTop: 12 }}>
                <PulseButton
                  compact
                  testID="readiness-energy-check-cta"
                  label={t('antrenor.energyCheckCta')}
                  onPress={() => goto('energy-check')}
                  trailingIcon={<ArrowRight size={14} color={colors.onAccent} />}
                />
              </View>
            )}
          </View>
        </PulseCard>
      </Animated.View>
      )}

      <PRNotificationBanner prHit={prHit} />

      <Animated.View entering={enterCoach}>
        {showWorkoutCard ? (
          <>
            <CoachTodayCard onStart={handleStart} workout={coach?.plannedWorkout ?? null} titleInHero={heroTitle !== null} />
            {coach?.plannedWorkout?.intensityMod === 'minus' && (
              <DeloadWeekNotice workout={coach.plannedWorkout} />
            )}
          </>
        ) : (
          <CoachRestCard
            onLightSession={handleStart}
            onOverride={handleOverrideToCalendar}
            restReason={coach?.restReason ?? null}
            neverTrained={!hasTrainedBefore}
            titleInHero
          />
        )}
      </Animated.View>

      <Animated.View
        entering={enterCalendar}
        testID="antrenor-calendar-anchor"
        onLayout={(e) => {
          calendarY.current = e.nativeEvent.layout.y;
        }}
      >
        <Calendar7Day />
      </Animated.View>

      {trainingType === 'both' && <BothModeAerobicCard />}

      {/* Signature: the pack's crest between two hairlines closes the page (ornament only). */}
      {signature && sig.emblem ? (
        <Decor testID="antrenor-signature-crest" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 8, opacity: 0.8 }}>
          <View style={{ width: 56, height: 1, backgroundColor: sig.accent, opacity: 0.5 }} />
          <Image source={sig.emblem} style={{ width: 18, height: 18 }} resizeMode="contain" />
          <View style={{ width: 56, height: 1, backgroundColor: sig.accent, opacity: 0.5 }} />
        </Decor>
      ) : null}

      {/* First-session coach-marks (web parity): once for a never-trained user who
          has not seen them; renders in the app-root overlay layer. */}
      <TutorialGate />
    </ScrollView>
  );
}
