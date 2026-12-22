// ══ ONBOARDING (route '/onboarding/[step]') — top-level wizard (RN port) ══
// RN twin of src/react/routes/screens/Onboarding.tsx. The brain is preserved
// VERBATIM: useOnboardingStore setField/finalize + validateOnboardingField, the
// per-step validation gate + Gigel-friendly toast, the finalize()+completed
// guard, the weight-timeline seed (seedFromProfileIfEmpty), and the
// `onboarding-step-N` + per-control testIDs + progress-dot-N (+ accessibility
// selected) markers. Step bodies + BigNumberField come from
// mobile/components/onboarding/* (presentational). Navigation via expo-router
// router.push/replace (the web's react-router navigate). The :step param drives
// the step; step completion sets the SAME onboardingStore.completed flag the
// (app) shell onboarding-gate checks.

import { View, Text, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { useOnboardingStore, onboardingSteps, validateOnboardingField } from '../../../src/react/stores/onboardingStore';
import { useProgresStore } from '../../../src/react/stores/progresStore';
import { Entrance } from '../../components/motion/Entrance';
import { PressableScale } from '../../components/motion/PressableScale';
import { Kicker } from '../../components/pulse/Kicker';
import { toast } from '../../../src/react/lib/toast';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';
import { Step1, Step6, Step7Height } from '../../components/onboarding/NumericSteps';
import { Step2, StepTrainingType, Step3, Step4, Step5, StepInjury, StoredPainQuestion } from '../../components/onboarding/ChoiceSteps';
import { storedPainLabels, deleteStoredPain, keepStoredPain } from '../../../src/react/lib/storedPain';
import { Step8Summary } from '../../components/onboarding/Step8Summary';

/** Local ISO YYYY-MM-DD (date-only) — mirror the web's todayIso (date-tz local). */
function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

// Training-type step is at position 3 (after sex, before goal).
// §D189 #1 — injury step at position 9 (before the summary, now 10).
const TOTAL_STEPS = 10;

type StepN = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export default function Onboarding(): React.JSX.Element {
  const { colors } = useTheme();
  const { step } = useLocalSearchParams<{ step: string }>();
  const stepNum = Math.max(1, Math.min(TOTAL_STEPS, parseInt(step ?? '1', 10))) as StepN;
  const data = useOnboardingStore((s) => s.data);
  const setField = useOnboardingStore((s) => s.setField);
  const finalize = useOnboardingStore((s) => s.finalize);

  const isLast = stepNum === TOTAL_STEPS;
  // The steps this user sees: the URL keeps the step's own number, the dots and the
  // counter show the place in his list.
  const steps = onboardingSteps(data.trainingType);
  const position = steps.findIndex((s) => s >= stepNum) + 1;
  // "No problems" while pain from before is still stored: Continue waits for his answer.
  const storedPain = stepNum === 9 && (data.injury ?? 'none') === 'none' ? storedPainLabels() : [];

  function resolveFieldCheck(
    check: ReturnType<typeof validateOnboardingField>,
  ): { ok: true } | { ok: false; reason: string } {
    if (check.ok) return { ok: true };
    return { ok: false, reason: t(check.messageKey, check.params) };
  }

  function validateCurrentStep(): { ok: true } | { ok: false; reason: string } {
    if (stepNum === 1) {
      if (data.age === null) return { ok: false, reason: t('onboarding.toast.completeAge') };
      return resolveFieldCheck(validateOnboardingField('age', data.age));
    }
    if (stepNum === 2 && data.sex === null) return { ok: false, reason: t('onboarding.toast.completeOption') };
    if (stepNum === 3 && (data.trainingType ?? null) === null) {
      return { ok: false, reason: t('onboarding.toast.completeTrainingType') };
    }
    if (stepNum === 4 && data.goal === null) return { ok: false, reason: t('onboarding.toast.completeGoal') };
    if (stepNum === 5 && data.frequency === null) return { ok: false, reason: t('onboarding.toast.completeFrequency') };
    if (stepNum === 6 && data.experience === null) return { ok: false, reason: t('onboarding.toast.completeLevel') };
    if (stepNum === 7) {
      if (data.weight === null) return { ok: false, reason: t('onboarding.toast.completeWeight') };
      return resolveFieldCheck(validateOnboardingField('weight', data.weight));
    }
    if (stepNum === 8) {
      if (data.height === null) return { ok: false, reason: t('onboarding.toast.completeHeight') };
      return resolveFieldCheck(validateOnboardingField('height', data.height));
    }
    if (stepNum === 9 && storedPain.length > 0) return { ok: false, reason: t('onboarding.steps.injury.storedAnswer') };
    return { ok: true };
  }

  function next(): void {
    const check = validateCurrentStep();
    if (!check.ok) {
      toast.show({ message: check.reason, variant: 'warning' });
      return;
    }
    if (isLast) {
      // Navigate ONLY if finalize succeeded. finalize rejects if any Big 6 is
      // null/out-of-range (stale state or direct /onboarding/N access).
      finalize();
      if (useOnboardingStore.getState().completed) {
        // Seed the weight timeline from the onboarding weight when empty so
        // "Greutate (7 zile)" starts at the user's real weight. Idempotent.
        const w = useOnboardingStore.getState().data.weight;
        if (w !== null) {
          useProgresStore.getState().seedFromProfileIfEmpty(w, todayIso());
        }
        router.replace('/app/antrenor');
      } else {
        toast.show({ message: t('onboarding.toast.completeAll'), variant: 'warning' });
      }
    } else {
      goNext();
    }
  }

  function goNext(): void {
    router.push(`/onboarding/${steps.find((s) => s > stepNum)}` as never);
  }

  function back(): void {
    if (stepNum > 1) router.push(`/onboarding/${steps.filter((s) => s < stepNum).at(-1)}` as never);
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1" style={{ backgroundColor: colors.paper }} testID={`onboarding-step-${stepNum}`}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24 }} keyboardShouldPersistTaps="handled">
        {/* Progress dots + "N din TOTAL" counter. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 32 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {Array.from({ length: steps.length }, (_, i) => {
              const isCurrent = i + 1 === position;
              const isDone = i + 1 < position;
              return (
                <View
                  key={i}
                  testID={`progress-dot-${i + 1}`}
                  accessibilityState={{ selected: i + 1 <= position }}
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    transform: isCurrent ? [{ scale: 1.5 }] : undefined,
                    backgroundColor: isCurrent ? colors.ink : isDone ? colors.brick : colors.line,
                  }}
                />
              );
            })}
          </View>
          <Text className="font-medium" style={{ color: colors.ink3, fontSize: 12 }}>
            {t('onboarding.progress', { current: position, total: steps.length })}
          </Text>
        </View>

        {/* Kicker eyebrow. */}
        <View style={{ marginBottom: 4 }}>
          <Kicker color={colors.aquaInk}>{t('onboarding.stepKicker', { n: position })}</Kicker>
        </View>

        {/* Active step body. Keyed by stepNum so the entrance (fade + slide-up)
            re-runs on every step transition (web-export safe, reduced-motion
            snaps instantly). */}
        <Entrance key={stepNum} offset={16}>
          {stepNum === 1 && <Step1 value={data.age} onChange={(v) => setField('age', v)} />}
          {stepNum === 2 && <Step2 value={data.sex} onChange={(v) => setField('sex', v)} />}
          {stepNum === 3 && <StepTrainingType value={data.trainingType ?? 'gym'} onChange={(v) => setField('trainingType', v)} />}
          {stepNum === 4 && <Step3 value={data.goal} onChange={(v) => setField('goal', v)} />}
          {stepNum === 5 && <Step4 value={data.frequency} onChange={(v) => setField('frequency', v)} trainingType={data.trainingType} />}
          {stepNum === 6 && <Step5 value={data.experience} onChange={(v) => setField('experience', v)} />}
          {stepNum === 7 && <Step6 value={data.weight} onChange={(v) => setField('weight', v)} classesOnly={data.trainingType === 'aerobic'} />}
          {stepNum === 8 && <Step7Height value={data.height} onChange={(v) => setField('height', v)} />}
          {stepNum === 9 && <StepInjury value={data.injury ?? 'none'} onChange={(v) => setField('injury', v)} />}
          {storedPain.length > 0 && (
            <StoredPainQuestion
              labels={storedPain}
              onDelete={() => { deleteStoredPain(); goNext(); }}
              onKeep={() => { keepStoredPain(); goNext(); }}
            />
          )}
          {stepNum === 10 && <Step8Summary data={data} />}
        </Entrance>

        <View style={{ flex: 1, minHeight: 24 }} />

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 24 }}>
          {stepNum > 1 && (
            <PressableScale
              onPress={back}
              testID="onb-back"
              accessibilityRole="button"
              className="border"
              style={{ backgroundColor: colors.paper2, borderColor: colors.lineStrong, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text className="font-semibold" style={{ color: colors.ink, fontSize: 14 }}>{t('onboarding.backCta')}</Text>
            </PressableScale>
          )}
          <PressableScale
            onPress={next}
            testID="onb-next"
            accessibilityRole="button"
            style={{
              flex: 1,
              paddingHorizontal: 20,
              paddingVertical: 14,
              borderRadius: 14,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: isLast ? 1 : 0,
              borderColor: isLast ? colors.brick : 'transparent',
              backgroundColor: isLast ? colors.mix.brick16 : colors.brick,
            }}
          >
            <Text className="font-semibold" style={{ fontSize: 16, color: isLast ? colors.brick : colors.onBrick }}>
              {isLast ? t('onboarding.finishCta') : t('onboarding.continueCta')}
            </Text>
          </PressableScale>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
