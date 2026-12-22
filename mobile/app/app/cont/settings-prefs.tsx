// ══ SETTINGS PREFS (RN port, W6a) ════════════════════════════════════════
// RN twin of src/react/routes/screens/cont/SettingsPrefs.tsx. Units (kg / lb
// disabled) + week start (L/D) + LIVE language toggle (EN default / RO opt-in)
// + Advanced drill-downs (reset-coach / redo-onboarding / schimba-faza / check-
// update). Store wires + i18n setLocale kept verbatim; every testID preserved
// (unit-*, language-*, advanced-*; week start dropped — PWA is Monday-only). Segmented toggles → Pressable
// rows with the Pulse gradient on the active half.
//
// FLAGS:
//  - LANGUAGE persistence: i18n.setLocale persists to localStorage ('sf.locale')
//    which is undefined on RN native → the in-memory locale flips (UI updates)
//    but does NOT persist across app restarts on native yet. Route through kv at
//    W-Final. On web export it persists fully (parity).
//  - CHECK-UPDATE row: web checkForUpdatesAndApply drives the service-worker
//    update flow (PWA). On RN that maps to expo-updates (W-Final). The handler
//    is kept (graceful no-op on native — the SW virtual module is absent); the
//    row stays for parity and gets the expo-updates wire at W-Final.

import { useEffect, useRef, useState } from 'react';
import { ScrollView, View, Text, Pressable, TextInput, Share } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { RotateCcw, ChevronRight, RefreshCcw, GitBranch, DownloadCloud, HeartPulse, Bug, Monitor, Share2 } from 'lucide-react-native';
import { Toggle } from '../../../components/Toggle';
import {
  debugLog,
  isDebugEnabled,
  setDebugEnabled,
  isCollectEnabled,
  setCollectEnabled,
} from '../../../../src/react/lib/debugLog';
import {
  getDesktopFeedUrl,
  enableDesktopFeed,
  disableDesktopFeed,
  isFeedMetabolicOn,
  setFeedMetabolic,
  getMetabolicDashboardUrl,
} from '../../../../src/react/lib/desktopFeed';
import { useSettingsStore } from '../../../../src/react/stores/settingsStore';
import { useNutritionStore } from '../../../../src/react/stores/nutritionStore';
import type { MetabolicEventKind } from '../../../../src/engine/metabolic/events';
import { getCurrentLocale, setLocale, t } from '../../../../src/i18n/index.js';
import { toast } from '../../../../src/react/lib/toast';
import { SubHeader } from '../../../components/SubHeader';
import { goto, goBack } from '../../../lib/nav';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { checkAndMaybeApply } from '../../../lib/updates';
import { healthPermissionMissing, syncHealthConnect } from '../../../lib/healthConnect';
import { OverlayModal } from '../../../components/OverlayModal';
import { shareTextFile } from '../../../lib/nativeFiles';

// CHECK-UPDATE handler — expo-updates twin of the web's checkForUpdatesAndApply
// (src/react/lib/swUpdate.ts). Runs an explicit OTA check + safe-apply (reload
// only when no active workout session, §D102) with toast feedback. Graceful
// no-op on web / Expo Go dev / until EAS Update is configured (Daniel-gated).
function checkForUpdatesAndApply(): void {
  void checkAndMaybeApply({ notify: true });
}

const UNIT_OPTIONS: ReadonlyArray<{ value: 'kg' | 'lb'; labelKey: string }> = [
  { value: 'kg', labelKey: 'settings.prefs.units.kg' },
  { value: 'lb', labelKey: 'settings.prefs.units.lb' },
];

type Locale = 'en' | 'ro';
const LANGUAGE_OPTIONS: ReadonlyArray<{ value: Locale; labelKey: string }> = [
  { value: 'en', labelKey: 'settings.prefs.language.english' },
  { value: 'ro', labelKey: 'settings.prefs.language.romanian' },
];


// Segmented toggle row — active half carries the Pulse gradient.
function Segment({
  label,
  selected,
  disabled,
  onPress,
  testID,
  sublabel,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
  sublabel?: string;
}) {
  const { colors } = useTheme();
  const inner = (
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 10 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: selected ? colors.onAccent : colors.ink2 }}>{label}</Text>
      {sublabel ? (
        <Text className="font-mono uppercase" style={{ fontSize: 9, letterSpacing: 0.5, opacity: 0.7, color: selected ? colors.onAccent : colors.ink2 }}>
          {sublabel}
        </Text>
      ) : null}
    </View>
  );
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ flex: 1, minHeight: 44, borderRadius: 11, overflow: 'hidden', opacity: disabled ? 0.6 : 1 }}
    >
      {selected ? (
        <LinearGradient colors={[colors.accent.volt, colors.accent.aqua]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1 }}>
          {inner}
        </LinearGradient>
      ) : (
        inner
      )}
    </Pressable>
  );
}

function Heading({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.5, fontWeight: '600', color: colors.ink3, marginBottom: 12 }}>
      {children}
    </Text>
  );
}

const METABOLIC_EVENT_KINDS: readonly MetabolicEventKind[] = [
  'creatine_start',
  'creatine_stop',
  'reverse_start',
  'intake_step',
  'medication_change',
  'illness',
  'travel_deload',
];

function todayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function SettingsPrefs() {
  const { colors } = useTheme();
  const setUnitSystem = useSettingsStore((s) => s.setUnitSystem);

  // Private Metabolic Events (V2 shadow — synced privately in wv2/nutrition).
  const metabolicEvents = useNutritionStore((s) => s.metabolicEvents ?? []);
  const addMetabolicEvent = useNutritionStore((s) => s.addMetabolicEvent);
  const removeMetabolicEvent = useNutritionStore((s) => s.removeMetabolicEvent);
  const [evDate, setEvDate] = useState<string>(() => todayLocalIso());
  const [evKind, setEvKind] = useState<MetabolicEventKind>('creatine_start');
  const activeEvents = metabolicEvents
    .filter((e) => !e.deletedAt)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.ts - a.ts));
  const eventLabel = (k: MetabolicEventKind) => t(`settings.prefs.advanced.metabolicEventKind_${k}`);

  // "Something changed?" on the Metabolic screen lands on the events (?section=events), not on
  // the units at the top. Once per arrival, like Progres ?zone=azi.
  const { section } = useLocalSearchParams<{ section?: string }>();
  const scrollRef = useRef<ScrollView>(null);
  const [advancedY, setAdvancedY] = useState<number | null>(null);
  const [eventsY, setEventsY] = useState<number | null>(null);
  const scrolledToEvents = useRef(false);
  useEffect(() => {
    if (section !== 'events' || advancedY === null || eventsY === null || scrolledToEvents.current) return;
    scrolledToEvents.current = true;
    scrollRef.current?.scrollTo({ y: Math.max(0, advancedY + eventsY - 12), animated: true });
  }, [section, advancedY, eventsY]);

  const [locale, setLocaleState] = useState<Locale>(() => getCurrentLocale() as Locale);
  const [hcBusy, setHcBusy] = useState(false);

  // D107 — interaction-log (debug) + behavioral-log collection switches (PWA).
  // Local-only flags (never cloud-synced); mirrored in state so the toggle flips now.
  const [debugOn, setDebugOn] = useState<boolean>(() => isDebugEnabled());
  const [collectOn, setCollectOn] = useState<boolean>(() => isCollectEnabled());
  // Desktop feed (Crimson) — the URL is non-null exactly when the feed is ON.
  const [feedUrl, setFeedUrl] = useState<string | null>(() => getDesktopFeedUrl());
  const [feedBusy, setFeedBusy] = useState(false);
  const [metabolicOn, setMetabolicOn] = useState<boolean>(() => isFeedMetabolicOn());
  const [metabolicBusy, setMetabolicBusy] = useState(false);

  async function handleToggleFeed(): Promise<void> {
    setFeedBusy(true);
    if (feedUrl !== null) {
      if (await disableDesktopFeed()) setFeedUrl(null);
      else toast.show({ message: t('settings.prefs.advanced.desktopFeedDisableFailed'), variant: 'error' });
    } else {
      const url = await enableDesktopFeed();
      setFeedUrl(url);
      setMetabolicOn(isFeedMetabolicOn());
      if (url === null) toast.show({ message: t('settings.prefs.advanced.desktopFeedEnableFailed'), variant: 'error' });
    }
    setFeedBusy(false);
  }

  async function handleToggleMetabolic(): Promise<void> {
    setMetabolicBusy(true);
    const ok = await setFeedMetabolic(!metabolicOn);
    setMetabolicOn(isFeedMetabolicOn());
    if (!ok) toast.show({ message: t('settings.prefs.advanced.desktopFeedMetabolicFailed'), variant: 'error' });
    setMetabolicBusy(false);
  }

  // No clipboard module in the APK: the Android share sheet carries "Copy".
  async function handleCopyFeedUrl(): Promise<void> {
    if (feedUrl === null) return;
    try {
      await Share.share({ message: feedUrl });
    } catch {
      toast.show({ message: t('settings.prefs.advanced.desktopFeedCopyFailed'), variant: 'error' });
    }
  }

  // PWA downloads the slice as a .json file; native hands the same JSON to the
  // share sheet (save to Drive / send) — last workout, last 3, or everything.
  async function handleExportDebugLog(scope: 'last' | 'last3' | 'all'): Promise<void> {
    try {
      const events = await debugLog.snapshot();
      if (events.length === 0) {
        toast.show({ message: t('settings.prefs.advanced.debugLogEmpty'), variant: 'info' });
        return;
      }
      const json = await debugLog.exportJson(scope);
      await shareTextFile(`andura-debug-${scope === 'all' ? 'full' : scope}.json`, json, 'application/json');
      toast.show({ message: t('settings.prefs.advanced.debugLogDownloaded'), variant: 'success' });
    } catch {
      toast.show({ message: t('settings.prefs.advanced.debugLogDownloadFailed'), variant: 'error' });
    }
  }

  const [hcAsk, setHcAsk] = useState(false);
  async function handleHealthConnectSync(): Promise<void> {
    if (hcBusy) return;
    setHcBusy(true);
    const missing = await healthPermissionMissing();
    setHcBusy(false);
    if (missing) setHcAsk(true);
    else await runHealthConnectSync(true);
  }
  // "Not now" still imports what was allowed earlier (only the background access may be missing).
  async function runHealthConnectSync(ask: boolean): Promise<void> {
    setHcAsk(false);
    setHcBusy(true);
    const res = await syncHealthConnect({ requestIfMissing: ask });
    setHcBusy(false);
    if (!ask && !res.ok) return;
    if (res.ok) {
      const msg =
        res.addedWeight > 0 || res.addedKcal > 0
          ? t('settings.prefs.advanced.healthConnectAdded', { kg: res.addedWeight, kcal: res.addedKcal })
          : t('settings.prefs.advanced.healthConnectUpToDate');
      toast.show({ message: msg, variant: 'success' });
    } else if (res.reason === 'denied') {
      toast.show({ message: t('settings.prefs.advanced.healthConnectDenied'), variant: 'info' });
    } else if (res.reason === 'unavailable') {
      toast.show({ message: t('settings.prefs.advanced.healthConnectUnavailable'), variant: 'error' });
    } else if (res.reason === 'error') {
      toast.show({ message: t('settings.prefs.advanced.healthConnectFailed'), variant: 'error' });
    }
  }
  function handleLocaleChange(next: Locale): void {
    if (next === locale) return;
    setLocale(next);
    setLocaleState(next);
  }

  const advancedRows: ReadonlyArray<{
    testID: string;
    target: 'reset-coach-confirm' | 'redo-onboarding-confirm' | 'schimba-faza-confirm';
    Icon: typeof RefreshCcw;
    titleKey: string;
    descKey: string;
  }> = [
    { testID: 'advanced-reset-coach', target: 'reset-coach-confirm', Icon: RefreshCcw, titleKey: 'settings.prefs.advanced.resetCoach', descKey: 'settings.prefs.advanced.resetCoachDesc' },
    { testID: 'advanced-redo-onboarding', target: 'redo-onboarding-confirm', Icon: RotateCcw, titleKey: 'settings.prefs.advanced.redoOnboarding', descKey: 'settings.prefs.advanced.redoOnboardingDesc' },
    { testID: 'advanced-schimba-faza', target: 'schimba-faza-confirm', Icon: GitBranch, titleKey: 'settings.prefs.advanced.schimbaFaza', descKey: 'settings.prefs.advanced.schimbaFazaDesc' },
  ];

  return (
    <View testID="settings-prefs" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader title={t('settings.prefs.title')} onBack={goBack} testIdBack="settings-prefs-back" />

      <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
        {/* UNITS */}
        <Heading>{t('settings.prefs.units.heading')}</Heading>
        <View style={{ flexDirection: 'row', gap: 6, borderRadius: 14, padding: 4, backgroundColor: colors.surface.glass2 }}>
          {UNIT_OPTIONS.map((opt) => {
            const disabled = opt.value === 'lb';
            const selected = opt.value === 'kg';
            return (
              <Segment
                key={opt.value}
                testID={`unit-${opt.value}`}
                label={t(opt.labelKey)}
                selected={selected}
                disabled={disabled}
                onPress={() => { if (!disabled) setUnitSystem(opt.value); }}
              />
            );
          })}
        </View>
        <Text style={{ fontSize: 12, color: colors.ink2, marginTop: 8, marginBottom: 16 }}>{t('settings.prefs.units.note')}</Text>

        {/* WEEK START — removed: the PWA is Monday-only (calendar, meso weeks). */}

        {/* LANGUAGE */}
        <Heading>{t('settings.prefs.language.bilingualHeading')}</Heading>
        <View style={{ flexDirection: 'row', gap: 6, borderRadius: 14, padding: 4, backgroundColor: colors.surface.glass2, marginBottom: 16 }}>
          {LANGUAGE_OPTIONS.map((opt) => (
            <Segment
              key={opt.value}
              testID={`language-${opt.value}`}
              label={t(opt.labelKey)}
              selected={locale === opt.value}
              onPress={() => handleLocaleChange(opt.value)}
              sublabel={opt.value === 'en' ? t('settings.prefs.language.default') : undefined}
            />
          ))}
        </View>

        {/* ADVANCED */}
        <Heading>{t('settings.prefs.advanced.heading')}</Heading>
        <View testID="advanced-card" onLayout={(e) => setAdvancedY(e.nativeEvent.layout.y)} style={{ backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.line, borderRadius: 18, overflow: 'hidden' }}>
          {advancedRows.map((row) => {
            const Icon = row.Icon;
            return (
              <Pressable
                key={row.testID}
                testID={row.testID}
                accessibilityRole="button"
                onPress={() => goto(row.target)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}
              >
                <Icon size={20} color={colors.ink} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t(row.titleKey)}</Text>
                  <Text style={{ fontSize: 12, color: colors.ink2 }}>{t(row.descKey)}</Text>
                </View>
                <ChevronRight size={20} color={colors.ink2} strokeWidth={1.6} />
              </Pressable>
            );
          })}
          <Pressable
            testID="advanced-health-connect"
            accessibilityRole="button"
            disabled={hcBusy}
            onPress={() => { void handleHealthConnectSync(); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line, opacity: hcBusy ? 0.6 : 1 }}
          >
            <HeartPulse size={20} color={colors.ink} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t('settings.prefs.advanced.healthConnect')}</Text>
              <Text style={{ fontSize: 12, color: colors.ink2 }}>
                {hcBusy ? t('settings.prefs.advanced.healthConnectSyncing') : t('settings.prefs.advanced.healthConnectDesc')}
              </Text>
            </View>
            <ChevronRight size={20} color={colors.ink2} strokeWidth={1.6} />
          </Pressable>
          <Pressable
            testID="advanced-check-update"
            accessibilityRole="button"
            onPress={() => checkForUpdatesAndApply()}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}
          >
            <DownloadCloud size={20} color={colors.ink} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t('settings.prefs.advanced.checkUpdate')}</Text>
              <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('settings.prefs.advanced.checkUpdateDesc')}</Text>
            </View>
            <ChevronRight size={20} color={colors.ink2} strokeWidth={1.6} />
          </Pressable>

          {/* D107 — debug interaction-log + collection switches (PWA). */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <Bug size={20} color={colors.ink} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t('settings.prefs.advanced.debugLog')}</Text>
              <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('settings.prefs.advanced.debugLogDesc')}</Text>
            </View>
            <Toggle
              checked={debugOn}
              onToggle={() => {
                setDebugEnabled(!debugOn);
                setDebugOn(!debugOn);
              }}
              ariaLabel={t('settings.prefs.advanced.debugLog')}
              testId="advanced-debug-toggle"
            />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <DownloadCloud size={20} color={colors.ink} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t('settings.prefs.advanced.collect')}</Text>
              <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('settings.prefs.advanced.collectDesc')}</Text>
            </View>
            <Toggle
              checked={collectOn}
              onToggle={() => {
                setCollectEnabled(!collectOn);
                setCollectOn(!collectOn);
              }}
              ariaLabel={t('settings.prefs.advanced.collect')}
              testId="advanced-collect-toggle"
            />
          </View>

          {/* Desktop feed (Crimson) — opt-in; ON shows the feed URL + share/copy. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <Monitor size={20} color={colors.ink} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t('settings.prefs.advanced.desktopFeed')}</Text>
              <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('settings.prefs.advanced.desktopFeedDesc')}</Text>
            </View>
            <Toggle
              checked={feedUrl !== null}
              disabled={feedBusy}
              onToggle={() => void handleToggleFeed()}
              ariaLabel={t('settings.prefs.advanced.desktopFeed')}
              testId="advanced-desktop-feed-toggle"
            />
          </View>
          {feedUrl !== null && (
            <View style={{ gap: 8, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}>
              <Text selectable testID="advanced-desktop-feed-url" className="font-mono" style={{ fontSize: 12, color: colors.ink2 }}>
                {feedUrl}
              </Text>
              <Pressable
                testID="advanced-desktop-feed-copy"
                hitSlop={{ top: 8, bottom: 8 }}
                accessibilityRole="button"
                onPress={() => void handleCopyFeedUrl()}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingVertical: 8 }}
              >
                <Share2 size={16} color={colors.ink2} />
                <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('settings.prefs.advanced.desktopFeedCopy')}</Text>
              </Pressable>
            </View>
          )}
          {feedUrl !== null && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t('settings.prefs.advanced.desktopFeedMetabolic')}</Text>
                <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('settings.prefs.advanced.desktopFeedMetabolicDesc')}</Text>
                {metabolicOn && (
                  <Text selectable testID="advanced-desktop-feed-metabolic-url" className="font-mono" style={{ fontSize: 12, color: colors.ink2, marginTop: 4 }}>
                    {getMetabolicDashboardUrl()}
                  </Text>
                )}
              </View>
              <Toggle
                checked={metabolicOn}
                disabled={metabolicBusy}
                onToggle={() => void handleToggleMetabolic()}
                ariaLabel={t('settings.prefs.advanced.desktopFeedMetabolic')}
                testId="advanced-desktop-feed-metabolic-toggle"
              />
          </View>
          )}

          {/* Private Metabolic Events — synced privately in wv2/nutrition, never published to public feed. */}
          <View testID="advanced-metabolic-events" onLayout={(e) => setEventsY(e.nativeEvent.layout.y)} style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
            <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>
              {t('settings.prefs.advanced.metabolicEventsTitle')}
            </Text>
            <Text style={{ fontSize: 12, color: colors.ink2, marginTop: 2 }}>
              {t('settings.prefs.advanced.metabolicEventsDesc')}
            </Text>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
              <TextInput
                value={evDate}
                onChangeText={setEvDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.ink3}
                testID="metabolic-event-date"
                accessibilityLabel={t('settings.prefs.advanced.metabolicEventsDateAria')}
                style={{
                  flex: 1,
                  fontSize: 13,
                  color: colors.ink,
                  backgroundColor: colors.paper,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                }}
              />
              <Pressable
                testID="metabolic-event-add"
                hitSlop={{ top: 6, bottom: 6 }}
                accessibilityRole="button"
                onPress={() => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(evDate.trim())) {
                    addMetabolicEvent(evDate.trim(), evKind);
                  }
                }}
                style={{
                  backgroundColor: colors.brick,
                  borderRadius: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.onBrick }}>
                  {t('settings.prefs.advanced.metabolicEventsAdd')}
                </Text>
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {METABOLIC_EVENT_KINDS.map((k) => {
                const selected = evKind === k;
                return (
                  <Pressable
                    key={k}
                    testID={`metabolic-event-kind-${k}`}
                    hitSlop={{ top: 3, bottom: 3, left: 3, right: 3 }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setEvKind(k)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: selected ? colors.brick : colors.line,
                      backgroundColor: selected ? withAlpha(colors.brickDark, 0.16) : colors.paper,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: selected ? '600' : '400', color: selected ? colors.ink : colors.ink2 }}>
                      {eventLabel(k)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {activeEvents.length > 0 && (
              <View testID="metabolic-event-list" style={{ marginTop: 12, gap: 6 }}>
                {activeEvents.map((ev) => (
                  <View
                    key={ev.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      backgroundColor: colors.paper,
                      borderWidth: 1,
                      borderColor: colors.line,
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 12, color: colors.ink }}>
                      <Text className="font-mono" style={{ color: colors.ink2 }}>{ev.date}</Text>
                      {' · '}
                      {eventLabel(ev.kind)}
                    </Text>
                    <Pressable
                      testID={`metabolic-event-del-${ev.id}`}
                      hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
                      accessibilityRole="button"
                      onPress={() => removeMetabolicEvent(ev.id)}
                      style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                    >
                      <Text style={{ fontSize: 12, color: colors.ink2, textDecorationLine: 'underline' }}>
                        {t('settings.prefs.advanced.metabolicEventsDelete')}
                      </Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
          {/* Debug log exports — last workout, last 3, full (PWA). */}
          <View style={{ gap: 8, paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.line }}>
            {([
              { scope: 'last' as const, testID: 'advanced-debug-copy', key: 'settings.prefs.advanced.debugLogDownloadLast' },
              { scope: 'last3' as const, testID: 'advanced-debug-copy-last3', key: 'settings.prefs.advanced.debugLogCopyLast3' },
              { scope: 'all' as const, testID: 'advanced-debug-copy-all', key: 'settings.prefs.advanced.debugLogCopyAll' },
            ]).map((b) => (
              <Pressable
                key={b.scope}
                testID={b.testID}
                hitSlop={{ top: 4, bottom: 4 }}
                accessibilityRole="button"
                onPress={() => void handleExportDebugLog(b.scope)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingVertical: 8 }}
              >
                <Share2 size={16} color={colors.ink2} />
                <Text style={{ fontSize: 12, color: colors.ink2 }}>{t(b.key)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>
      {hcAsk && (
        <OverlayModal onRequestClose={() => { void runHealthConnectSync(false); }}>
          <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(5, 7, 14, 0.68)' }}>
            <View
              testID="health-connect-ask"
              accessibilityViewIsModal
              style={{ backgroundColor: colors.surface.sheet, borderRadius: 22, borderWidth: 1, borderColor: colors.line, padding: 22, gap: 12 }}
            >
              <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '600', color: colors.ink }}>
                {t('settings.prefs.advanced.healthConnectAskTitle')}
              </Text>
              <Text style={{ fontSize: 14, lineHeight: 21, color: colors.ink2 }}>
                {t('settings.prefs.advanced.healthConnectAskBody')}
              </Text>
              <Pressable
                testID="health-connect-ask-continue"
                accessibilityRole="button"
                onPress={() => { void runHealthConnectSync(true); }}
                style={{ alignItems: 'center', borderRadius: 999, paddingVertical: 14, backgroundColor: colors.accent.volt }}
              >
                <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onAccent }}>{t('settings.prefs.advanced.healthConnectAskContinue')}</Text>
              </Pressable>
              <Pressable
                testID="health-connect-ask-later"
                accessibilityRole="button"
                onPress={() => { void runHealthConnectSync(false); }}
                style={{ alignItems: 'center', borderRadius: 999, paddingVertical: 14, borderWidth: 1, borderColor: colors.line }}
              >
                <Text style={{ fontSize: 16, color: colors.ink }}>{t('settings.prefs.advanced.healthConnectAskLater')}</Text>
              </Pressable>
            </View>
          </View>
        </OverlayModal>
      )}
    </View>
  );
}
