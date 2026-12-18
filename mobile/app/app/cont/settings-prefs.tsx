// ══ SETTINGS PREFS (RN port, W6a) ════════════════════════════════════════
// RN twin of src/react/routes/screens/cont/SettingsPrefs.tsx. Units (kg / lb
// disabled) + week start (L/D) + LIVE language toggle (EN default / RO opt-in)
// + Advanced drill-downs (reset-coach / redo-onboarding / schimba-faza / check-
// update). Store wires + i18n setLocale kept verbatim; every testID preserved
// (unit-*, week-start-*, language-*, advanced-*). Segmented toggles → Pressable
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

import { useState } from 'react';
import { ScrollView, View, Text, Pressable, TextInput } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { RotateCcw, ChevronRight, RefreshCcw, GitBranch, DownloadCloud, HeartPulse } from 'lucide-react-native';
import { useSettingsStore } from '../../../../src/react/stores/settingsStore';
import type { WeekStart } from '../../../../src/react/stores/settingsStore';
import { useNutritionStore } from '../../../../src/react/stores/nutritionStore';
import type { MetabolicEventKind } from '../../../../src/engine/metabolic/events';
import { getCurrentLocale, setLocale, t } from '../../../../src/i18n/index.js';
import { toast } from '../../../../src/react/lib/toast';
import { SubHeader } from '../../../components/SubHeader';
import { goto, goBack } from '../../../lib/nav';
import { dark, accent } from '../../../lib/tokens';
import { checkAndMaybeApply } from '../../../lib/updates';
import { syncHealthConnect } from '../../../lib/healthConnect';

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

const WEEK_START_OPTIONS: ReadonlyArray<{ value: WeekStart; labelKey: string }> = [
  { value: 'L', labelKey: 'settings.prefs.weekStart.monday' },
  { value: 'D', labelKey: 'settings.prefs.weekStart.sunday' },
];

type Locale = 'en' | 'ro';
const LANGUAGE_OPTIONS: ReadonlyArray<{ value: Locale; labelKey: string }> = [
  { value: 'en', labelKey: 'settings.prefs.language.english' },
  { value: 'ro', labelKey: 'settings.prefs.language.romanian' },
];

const SURFACE_2 = 'rgba(33,39,60,0.78)';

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
  const inner = (
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 10 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: selected ? dark.onAccent : dark.ink2 }}>{label}</Text>
      {sublabel ? (
        <Text className="font-mono uppercase" style={{ fontSize: 9, letterSpacing: 0.5, opacity: 0.7, color: selected ? dark.onAccent : dark.ink2 }}>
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
        <LinearGradient colors={[accent.volt, accent.aqua]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1 }}>
          {inner}
        </LinearGradient>
      ) : (
        inner
      )}
    </Pressable>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.5, fontWeight: '600', color: dark.ink3, marginBottom: 12 }}>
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
  const setUnitSystem = useSettingsStore((s) => s.setUnitSystem);
  const weekStart = useSettingsStore((s) => s.weekStart);
  const setWeekStart = useSettingsStore((s) => s.setWeekStart);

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

  const [locale, setLocaleState] = useState<Locale>(() => getCurrentLocale() as Locale);
  const [hcBusy, setHcBusy] = useState(false);

  async function handleHealthConnectSync(): Promise<void> {
    if (hcBusy) return;
    setHcBusy(true);
    const res = await syncHealthConnect({ requestIfMissing: true });
    setHcBusy(false);
    if (res.ok) {
      const msg =
        res.addedWeight > 0 || res.addedKcal > 0
          ? `Health Connect: +${res.addedWeight} kg, +${res.addedKcal} kcal`
          : 'Health Connect: up to date';
      toast.show({ message: msg, variant: 'success' });
    } else if (res.reason === 'denied') {
      toast.show({ message: 'Health Connect permissions not granted', variant: 'info' });
    } else if (res.reason === 'unavailable') {
      toast.show({ message: 'Health Connect is not available on this device', variant: 'error' });
    } else if (res.reason === 'error') {
      toast.show({ message: 'Health Connect sync failed', variant: 'error' });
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
    <View testID="settings-prefs" style={{ flex: 1, backgroundColor: dark.paper }}>
      <SubHeader title={t('settings.prefs.title')} onBack={goBack} testIdBack="settings-prefs-back" />

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20 }}>
        {/* UNITS */}
        <Heading>{t('settings.prefs.units.heading')}</Heading>
        <View style={{ flexDirection: 'row', gap: 6, borderRadius: 14, padding: 4, backgroundColor: SURFACE_2 }}>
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
        <Text style={{ fontSize: 12, color: dark.ink2, marginTop: 8, marginBottom: 16 }}>{t('settings.prefs.units.note')}</Text>

        {/* WEEK START */}
        <Heading>{t('settings.prefs.weekStart.heading')}</Heading>
        <View style={{ flexDirection: 'row', gap: 6, borderRadius: 14, padding: 4, backgroundColor: SURFACE_2, marginBottom: 16 }}>
          {WEEK_START_OPTIONS.map((opt) => (
            <Segment
              key={opt.value}
              testID={`week-start-${opt.value}`}
              label={t(opt.labelKey)}
              selected={weekStart === opt.value}
              onPress={() => setWeekStart(opt.value)}
            />
          ))}
        </View>

        {/* LANGUAGE */}
        <Heading>{`${t('settings.prefs.language.heading')} / Language`}</Heading>
        <View style={{ flexDirection: 'row', gap: 6, borderRadius: 14, padding: 4, backgroundColor: SURFACE_2, marginBottom: 16 }}>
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
        <View style={{ backgroundColor: dark.paper2, borderWidth: 1, borderColor: dark.line, borderRadius: 18, overflow: 'hidden' }}>
          {advancedRows.map((row) => {
            const Icon = row.Icon;
            return (
              <Pressable
                key={row.testID}
                testID={row.testID}
                accessibilityRole="button"
                onPress={() => goto(row.target)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dark.line }}
              >
                <Icon size={20} color={dark.ink} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '500', color: dark.ink }}>{t(row.titleKey)}</Text>
                  <Text style={{ fontSize: 12, color: dark.ink2 }}>{t(row.descKey)}</Text>
                </View>
                <ChevronRight size={20} color={dark.ink2} strokeWidth={1.6} />
              </Pressable>
            );
          })}
          <Pressable
            testID="advanced-health-connect"
            accessibilityRole="button"
            disabled={hcBusy}
            onPress={() => { void handleHealthConnectSync(); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dark.line, opacity: hcBusy ? 0.6 : 1 }}
          >
            <HeartPulse size={20} color={dark.ink} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '500', color: dark.ink }}>Health Connect</Text>
              <Text style={{ fontSize: 12, color: dark.ink2 }}>
                {hcBusy ? 'Syncing weight & calories...' : 'Sync weight & calories directly on Android'}
              </Text>
            </View>
            <ChevronRight size={20} color={dark.ink2} strokeWidth={1.6} />
          </Pressable>
          <Pressable
            testID="advanced-check-update"
            accessibilityRole="button"
            onPress={() => checkForUpdatesAndApply()}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dark.line }}
          >
            <DownloadCloud size={20} color={dark.ink} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '500', color: dark.ink }}>{t('settings.prefs.advanced.checkUpdate')}</Text>
              <Text style={{ fontSize: 12, color: dark.ink2 }}>{t('settings.prefs.advanced.checkUpdateDesc')}</Text>
            </View>
            <ChevronRight size={20} color={dark.ink2} strokeWidth={1.6} />
          </Pressable>

          {/* Private Metabolic Events — synced privately in wv2/nutrition, never published to public feed. */}
          <View testID="advanced-metabolic-events" style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
            <Text style={{ fontSize: 14, fontWeight: '500', color: dark.ink }}>
              {t('settings.prefs.advanced.metabolicEventsTitle')}
            </Text>
            <Text style={{ fontSize: 12, color: dark.ink2, marginTop: 2 }}>
              {t('settings.prefs.advanced.metabolicEventsDesc')}
            </Text>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
              <TextInput
                value={evDate}
                onChangeText={setEvDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={dark.ink3}
                testID="metabolic-event-date"
                accessibilityLabel={t('settings.prefs.advanced.metabolicEventsDateAria')}
                style={{
                  flex: 1,
                  fontSize: 13,
                  color: dark.ink,
                  backgroundColor: dark.paper,
                  borderWidth: 1,
                  borderColor: dark.line,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                }}
              />
              <Pressable
                testID="metabolic-event-add"
                accessibilityRole="button"
                onPress={() => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(evDate.trim())) {
                    addMetabolicEvent(evDate.trim(), evKind);
                  }
                }}
                style={{
                  backgroundColor: dark.brick,
                  borderRadius: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: dark.onAccent }}>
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
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setEvKind(k)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: selected ? dark.brick : dark.line,
                      backgroundColor: selected ? 'rgba(229,72,77,0.16)' : dark.paper,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: selected ? '600' : '400', color: selected ? dark.ink : dark.ink2 }}>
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
                      backgroundColor: dark.paper,
                      borderWidth: 1,
                      borderColor: dark.line,
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 12, color: dark.ink }}>
                      <Text className="font-mono" style={{ color: dark.ink2 }}>{ev.date}</Text>
                      {' · '}
                      {eventLabel(ev.kind)}
                    </Text>
                    <Pressable
                      testID={`metabolic-event-del-${ev.id}`}
                      accessibilityRole="button"
                      onPress={() => removeMetabolicEvent(ev.id)}
                      style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                    >
                      <Text style={{ fontSize: 12, color: dark.ink2, textDecorationLine: 'underline' }}>
                        {t('settings.prefs.advanced.metabolicEventsDelete')}
                      </Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
