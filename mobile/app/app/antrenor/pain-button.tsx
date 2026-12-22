// ══ PAIN BUTTON (RN port, route '/app/antrenor/pain-button') ══════════════
// RN twin of src/react/routes/screens/antrenor/PainButton.tsx. Pain region
// selector + intensity (1/2/3) with the CDL append-only persistence the
// Recovery Engine reads next session (DB('pain-cdl'), §43-H2) AND the live
// session context hand-off. ALL store/engine logic kept 1:1: persistPainCdl
// (soft-fail I/O, newest-first, rolling cap), the in-session vs pre-session
// branch (mid-session pain → setSessionContext('minus' + painContext) → back to
// /workout; pre-session → workout-preview), the reassurance toast. haptic/
// edgeFlash come from the shared web motion module — both are guarded no-ops on
// native today (W-Final swaps in expo-haptics). Web read location.state.from →
// RN reads the `from` param. painContext / intensityMod forwarded to
// workout-preview as params (painContext JSON-encoded — WorkoutPreview parses
// it). testIDs kept (pain-button / -back / pain-continue / pain-exit /
// pain-medical-cue + data-region/-intensity → per-option testID).

import { useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { gotoPath } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { toast } from '../../../../src/react/lib/toast';
import { DB } from '../../../../src/db.js';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { pinPain, clearPainPin, getPainPins } from '../../../../src/engine/dp/painMemory.js';
import { toExerciseDisplay } from '../../../../src/react/lib/exerciseDisplay';
import { isEnabled } from '../../../../src/util/featureFlags.js';
import { edgeFlash } from '../../../../src/react/lib/motion';
import { haptic } from '../../../lib/motion';
import { useTheme } from '../../../lib/theme';
import { radius, withAlpha } from '../../../lib/tokens';
import { t } from '../../../../src/i18n/index.js';

export type BodyRegion =
  | 'gat'
  | 'umar-stang'
  | 'umar-drept'
  | 'spate'
  | 'lombar'
  | 'piept'
  | 'cot-stang'
  | 'cot-drept'
  | 'incheietura-stanga'
  | 'incheietura-dreapta'
  | 'sold'
  | 'genunchi-stang'
  | 'genunchi-drept'
  | 'glezna-stanga'
  | 'glezna-dreapta';

export type PainIntensity = 1 | 2 | 3;

const REGION_IDS: readonly BodyRegion[] = [
  'gat',
  'umar-stang',
  'umar-drept',
  'piept',
  'spate',
  'lombar',
  'cot-stang',
  'cot-drept',
  'incheietura-stanga',
  'incheietura-dreapta',
  'sold',
  'genunchi-stang',
  'genunchi-drept',
  'glezna-stanga',
  'glezna-dreapta',
];

function intensityLabel(level: PainIntensity): string {
  return t(`painButton.intensityLabels.${level}`);
}

// ── Pain CDL append-only persistence (ADR §9 §43-H2) ───────────────────────
export const PAIN_CDL_KEY = 'pain-cdl';
export const PAIN_CDL_MAX = 90;

export interface PainCdlEntry {
  type: 'pain';
  region: BodyRegion;
  intensity: PainIntensity;
  ts: number;
  /** The exercise it was told on: clearing that exercise closes this report. */
  ex?: string;
}

/** Append a pain report to the append-only CDL store (newest-first). Soft-fails
 *  at the I/O boundary preserving the zero-throw render contract. */
export function persistPainCdl(region: BodyRegion, intensity: PainIntensity, ex?: string | null): void {
  try {
    const entry: PainCdlEntry = { type: 'pain', region, intensity, ts: Date.now(), ...(ex ? { ex } : {}) };
    const existing = DB.get<PainCdlEntry[]>(PAIN_CDL_KEY) ?? [];
    DB.set(PAIN_CDL_KEY, [entry, ...existing].slice(0, PAIN_CDL_MAX));
  } catch {
    // Soft-fail — recovery path tolerates missing pain CDL. Never block the
    // safety-toast + navigation render path.
  }
}

export default function PainButton(): React.JSX.Element {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ from?: string; activeExercise?: string }>();
  const setSessionContext = useWorkoutStore((s) => s.setSessionContext);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const [region, setRegion] = useState<BodyRegion | null>(null);
  const [intensity, setIntensity] = useState<PainIntensity>(1);

  // A live session has sessionStart populated; `from:'workout'` is a defensive
  // secondary signal. Pain reported MID-session goes straight back to the active
  // Workout (skipping preview re-confirmation); pre-session entry keeps the
  // historical preview route so the user sees the adapted session.
  const inSession = sessionStart !== null || params.from === 'workout';
  // #64 the ACTIVE exercise (engine key) the workout ⋯ pain action opened from.
  const activeExercise =
    typeof params.activeExercise === 'string' && params.activeExercise.length > 0
      ? params.activeExercise
      : null;
  // "Nu ma mai doare" for EVERY pinned exercise, newest first: a pinned one is replaced
  // in the plan, so it is never the active exercise again.
  const [pins, setPins] = useState(getPainPins);
  const painful = Object.entries(pins).sort(([, a], [, b]) => (b.pinnedTs ?? 0) - (a.pinnedTs ?? 0));

  function handleContinue(): void {
    if (!region) return;
    // §43-H2: persist pain to append-only CDL so the Recovery Engine adapts
    // future sessions (not just this one via the in-session context).
    persistPainCdl(region, intensity, activeExercise);
    // #64 durable pain memory (web parity): pin the active exercise as painful so
    // it is proactively substituted next session until the user clears the pin.
    if (isEnabled('dp_pain_memory_v1') && activeExercise !== null) {
      pinPain(activeExercise, { region, intensity });
    }
    // Tactile + visual confirmation. Both helpers are guarded no-ops on native
    // today (W-Final: expo-haptics).
    haptic(10);
    edgeFlash('var(--brick)');
    toast.show({
      message: t('painButton.reassureToast'),
      variant: 'success',
    });
    if (inSession) {
      // In-session adapt: persist pain context on the store + return to workout
      // (no preview round-trip). Workout applies the 'minus' intensity to the
      // remaining sets via the engineIntensityMod override.
      setSessionContext({
        intensityMod: 'minus',
        painContext: { region, intensity },
      });
      router.push(gotoPath('workout') as never);
      return;
    }
    router.push({
      pathname: gotoPath('workout-preview'),
      params: {
        painContext: JSON.stringify({ region, intensity }),
        intensityMod: 'minus',
      },
    } as never);
  }

  function handleExit(): void {
    router.push(gotoPath('antrenor') as never);
  }

  // #64 clear one durable pain pin (reversible). Stays here — there may be more to clear.
  function handleClearPin(engineName: string): void {
    clearPainPin(engineName);
    setPins(getPainPins());
    haptic(10);
    toast.show({ message: t('painButton.clearPinToast'), variant: 'success' });
  }

  function handleBack(): void {
    router.back();
  }

  const continueDisabled = region === null;

  return (
    <View testID="pain-button" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader title={t('painButton.subHeaderTitle')} onBack={handleBack} testIdBack="pain-button-back" />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingBottom: 36 }}>
        <Text className="font-display font-bold" style={{ fontSize: 24, color: colors.ink, marginBottom: 8 }}>
          {t('painButton.heading')}
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 22, color: colors.ink2, marginBottom: 20 }}>{t('painButton.subtitle')}</Text>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 24 }}>
          {REGION_IDS.map((id) => {
            const selected = region === id;
            return (
              <PressScale
                key={id}
                testID={`pain-region-${id}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setRegion(id)}
                style={{
                  width: '48%',
                  paddingVertical: 12,
                  paddingHorizontal: 14,
                  borderRadius: radius.sm,
                  borderWidth: 1,
                  backgroundColor: selected ? withAlpha(colors.accent.ember, 0.22) : colors.surface.base,
                  borderColor: selected ? colors.accent.ember : colors.line,
                }}
              >
                <Text
                  className="font-sans font-semibold"
                  style={{ fontSize: 14, color: selected ? colors.ink : colors.ink2 }}
                >
                  {t(`painButton.regions.${id}`)}
                </Text>
              </PressScale>
            );
          })}
        </View>

        <PulseCard tight style={{ padding: 14, marginBottom: 24 }}>
          <Text className="font-sans font-semibold" style={{ fontSize: 15, color: colors.ink, marginBottom: 12 }}>
            {t('painButton.intensityPrompt')}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {([1, 2, 3] as const).map((lvl) => {
              const selected = intensity === lvl;
              return (
                <PressScale
                  key={lvl}
                  testID={`pain-intensity-${lvl}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setIntensity(lvl)}
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: radius.sm,
                    borderWidth: 1,
                    alignItems: 'center',
                    backgroundColor: selected ? colors.accent.ember : colors.surface.base,
                    borderColor: selected ? colors.accent.ember : colors.line,
                  }}
                >
                  <Text
                    className="font-sans font-bold"
                    style={{ fontSize: 15, color: selected ? colors.onAccent : colors.ink }}
                  >
                    {intensityLabel(lvl)}
                  </Text>
                </PressScale>
              );
            })}
          </View>
        </PulseCard>

        <PulseButton
          testID="pain-continue"
          disabled={continueDisabled}
          label={t('painButton.continueCta')}
          onPress={handleContinue}
        />
        <PressScale testID="pain-exit" accessibilityRole="button" onPress={handleExit} style={{ paddingVertical: 14, marginTop: 8 }}>
          <Text className="font-sans font-medium" style={{ textAlign: 'center', fontSize: 14, color: colors.ink2 }}>
            {t('painButton.exitCta')}
          </Text>
        </PressScale>
        {isEnabled('dp_pain_memory_v1') && (
          <View testID="pain-list" style={{ marginTop: 20 }}>
            <Text accessibilityRole="header" style={{ fontSize: 14, fontWeight: '700', color: colors.ink, marginBottom: 12 }}>
              {t('painButton.listTitle')}
            </Text>
            {painful.length === 0 && (
              <Text testID="pain-list-empty" style={{ fontSize: 14, color: colors.ink3 }}>{t('painButton.listEmpty')}</Text>
            )}
            <View style={{ gap: 8 }}>
              {painful.map(([engineName, pin]) => {
                const name = toExerciseDisplay(engineName).name;
                return (
                  <View
                    key={engineName}
                    testID={`pain-row-${engineName}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      paddingVertical: 4,
                      paddingLeft: 14,
                      paddingRight: 4,
                      borderRadius: radius.sm,
                      borderWidth: 1,
                      backgroundColor: colors.surface.base,
                      borderColor: colors.line,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text className="font-sans font-semibold" style={{ fontSize: 14, color: colors.ink2 }}>{name}</Text>
                      {pin.region ? (
                        <Text style={{ fontSize: 12, color: colors.ink3 }}>{t(`painButton.regions.${pin.region}`)}</Text>
                      ) : null}
                    </View>
                    <PressScale
                      testID={`pain-clear-${engineName}`}
                      accessibilityRole="button"
                      accessibilityLabel={t('painButton.clearPinAria', { name })}
                      onPress={() => handleClearPin(engineName)}
                      style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 }}
                    >
                      <Text className="font-sans font-medium" style={{ fontSize: 14, color: colors.olive }}>
                        {t('painButton.clearPinCta')}
                      </Text>
                    </PressScale>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Closing safety cue — informative, NU paternalistic (D-LEGACY-061). */}
        <Text
          testID="pain-medical-cue"
          className="font-serif"
          style={{ marginTop: 20, fontSize: 14, fontStyle: 'italic', lineHeight: 22, color: colors.ink3 }}
        >
          {t('painButton.medicalCue')}
        </Text>
      </ScrollView>
    </View>
  );
}
