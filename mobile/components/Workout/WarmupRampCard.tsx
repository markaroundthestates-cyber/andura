// ══ WARM-UP RAMP CARD (RN port) — in-workout primer stepper ═════════════════
// RN twin of src/react/components/Workout/WarmupRampCard.tsx. Walks the user
// through 50/70/90% primer sets with short 30/45/60s rests before revealing
// the working-set logging dock. Per-session memory prevents resurrection on
// remount while staying isolated from logs/DP.

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View, Text } from 'react-native';
import { Flame, Check } from 'lucide-react-native';
import { PulseCard } from '../pulse/PulseCard';
import { PressScale } from '../Press';
import { withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

const REST_BY_PCT: Record<number, number> = { 50: 30, 70: 45, 90: 60 };
const DEFAULT_REST_SEC = 30;
const _doneSessions = new Set<number>();

export interface WarmupStep {
  kg: number;
  reps: number;
  pct: number;
}

interface WarmupRampCardProps {
  steps: ReadonlyArray<WarmupStep>;
  sessionKey: number;
  onResolved?: () => void;
}

export function isWarmupResolved(sessionKey: number | null): boolean {
  if (sessionKey === null) return false;
  return _doneSessions.has(sessionKey);
}

function markDone(sessionKey: number): void {
  _doneSessions.add(sessionKey);
}

export function WarmupRampCard({
  steps,
  sessionKey,
  onResolved,
}: WarmupRampCardProps): React.JSX.Element | null {
  const { colors } = useTheme();
  const [stepIdx, setStepIdx] = useState(0);
  // The rest runs to an absolute end (null = no rest): Android freezes the timers of a
  // backgrounded app, so counted ticks ran late.
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [restLeft, setRestLeft] = useState(0);
  const [done, setDone] = useState(() => _doneSessions.has(sessionKey));
  const resolvedNotifiedRef = useRef(_doneSessions.has(sessionKey));

  useEffect(() => {
    if (done && !resolvedNotifiedRef.current) {
      resolvedNotifiedRef.current = true;
      onResolved?.();
    }
  }, [done, onResolved]);

  const resting = restEndsAt !== null;

  // Rest over (or skipped) → next primer, or done after the last.
  const endRest = useCallback((): void => {
    setRestEndsAt(null);
    if (stepIdx + 1 >= steps.length) {
      markDone(sessionKey);
      setDone(true);
    } else {
      setStepIdx(stepIdx + 1);
    }
  }, [stepIdx, steps.length, sessionKey]);

  // Each tick reads the clock; a return to the foreground ticks at once.
  useEffect(() => {
    if (restEndsAt === null) return undefined;
    const tick = (): void => {
      const left = Math.ceil((restEndsAt - Date.now()) / 1000);
      if (left > 0) setRestLeft(left);
      else endRest();
    };
    const id = setInterval(tick, 1000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [restEndsAt, endRest]);

  if (done || steps.length === 0) return null;

  const step = steps[stepIdx]!;

  const completeStep = (): void => {
    const sec = REST_BY_PCT[step.pct] ?? DEFAULT_REST_SEC;
    setRestLeft(sec);
    setRestEndsAt(Date.now() + sec * 1000);
  };

  const dismissAll = (): void => {
    markDone(sessionKey);
    setDone(true);
  };

  return (
    <PulseCard
      tight
      testID="warmup-ramp-card"
      accessibilityLabel={t('workout.warmupCard.ariaLabel')}
      style={{ paddingHorizontal: 14, paddingVertical: 12, marginBottom: 14 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Flame size={14} color={colors.brick} />
          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brick }}>
            {t('workout.warmupCard.title')}
          </Text>
        </View>
        <PressScale testID="warmup-dismiss" hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }} accessibilityRole="button" onPress={dismissAll}>
          <Text style={{ fontSize: 12, fontWeight: '500', color: colors.ink3 }}>
            {t('workout.warmupCard.dismiss')}
          </Text>
        </PressScale>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        {steps.map((s, i) => {
          const isPast = i < stepIdx || (i === stepIdx && resting);
          const isCurrent = i === stepIdx && !resting;
          return (
            <View
              key={s.pct}
              testID={`warmup-step-${i}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 5,
                backgroundColor: isCurrent ? withAlpha(colors.brick, 0.22) : 'transparent',
                opacity: isPast ? 0.6 : 1,
              }}
            >
              {isPast && <Check size={11} color={colors.ink2} />}
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: isCurrent ? '700' : '500',
                  color: isCurrent ? colors.brick : colors.ink3,
                }}
              >
                {t('workout.preview.warmupRampStep', { kg: s.kg, reps: s.reps })}
              </Text>
            </View>
          );
        })}
      </View>

      {resting ? (
        <View testID="warmup-rest" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 14, color: colors.ink2 }}>
            {t('workout.warmupCard.resting', { sec: restLeft })}
          </Text>
          <PressScale testID="warmup-rest-skip" hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }} accessibilityRole="button" onPress={endRest}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.aquaInk }}>
              {t('workout.warmupCard.skipRest')}
            </Text>
          </PressScale>
        </View>
      ) : (
        <PressScale
          testID="warmup-step-done"
          hitSlop={{ top: 5, bottom: 5 }}
          accessibilityRole="button"
          onPress={completeStep}
          style={{
            paddingVertical: 10,
            borderRadius: 12,
            backgroundColor: colors.brick,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.onBrick }}>
            {t('workout.warmupCard.stepDone', { kg: step.kg, reps: step.reps })}
          </Text>
        </PressScale>
      )}
      <Text testID="warmup-proceed-hint" style={{ fontSize: 11, color: colors.ink3, textAlign: 'center', marginTop: 8 }}>
        {t('workout.warmupCard.proceedHint')}
      </Text>
    </PulseCard>
  );
}
