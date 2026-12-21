// ══ SET HISTORY CHIPS (RN port) — per-set progress row + tap-to-edit ═══════
// RN twin of src/react/components/Workout/SetHistoryChips.tsx.

import { View, Text, Pressable } from 'react-native';
import { Check } from 'lucide-react-native';
import type { ExerciseHistoryEntry } from '../../../src/react/stores/workoutStore';
import { useTheme } from '../../lib/theme';
import { SIGNATURE_METRICS, useSignature } from '../signature';
import { t } from '../../../src/i18n/index.js';

interface SetHistoryChipsProps {
  totalSets: number;
  loggedSets: readonly ExerciseHistoryEntry[];
  currentSetIdx: number;
  isBodyweight: boolean;
  onEditDone?: (idx: number) => void;
}

export function SetHistoryChips({
  totalSets,
  loggedSets,
  currentSetIdx,
  isBodyweight,
  onEditDone,
}: SetHistoryChipsProps): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const pendingBg = isDark ? colors.surface.glass2 : colors.surface.s2;
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  // Signature: a tappable 34 dp chip reaches a 48 dp target.
  const slop = signed ? (SIGNATURE_METRICS.minTouch - 34) / 2 : undefined;

  return (
    <View testID="set-history" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
      {Array.from({ length: totalSets }, (_, i) => {
        const logged = loggedSets[i];
        const isDone = logged !== undefined;
        const isActive = !isDone && i === currentSetIdx;
        const detail = isDone
          ? isBodyweight
            ? (logged.addedKg ?? 0) > 0
              ? `+${logged.addedKg} ${t('common.kg')} x ${logged.reps} ${t('common.reps')} - ${t(`setRating.options.${logged.rating}`)}`
              : `${t('setLog.bodyweightLabel')} x ${logged.reps} ${t('common.reps')} - ${t(`setRating.options.${logged.rating}`)}`
            : `${logged.kg} ${t('common.kg')} x ${logged.reps} ${t('common.reps')} - ${t(`setRating.options.${logged.rating}`)}`
          : undefined;
        // The value on the chip: the set he taps to correct is the one he means.
        const short = isDone && !isBodyweight ? `${logged.kg}×${logged.reps}` : null;
        const setLabel = t('workout.setLabel', { current: i + 1, total: totalSets });
        const chipStyle = {
          minWidth: 34,
          paddingHorizontal: short ? 8 : 0,
          height: 34,
          borderRadius: signed ? (sig.shape === 'cut' ? 2 : Math.min(sig.radius, 11)) : 11,
          alignItems: 'center' as const,
          justifyContent: 'center' as const,
          backgroundColor: isDone ? colors.brick : pendingBg,
          borderWidth: 1,
          borderColor: isActive || isDone ? colors.brick : colors.line,
          // Glow via shadow only: the pending fill is translucent in dark mode
          // and Android elevation would paint a dark frame around it.
          ...(isActive
            ? {
                shadowColor: colors.brick,
                shadowOpacity: 0.55,
                shadowRadius: 10,
              }
            : {}),
        };

        const doneMark = short ? (
          <Text className="font-mono" style={{ fontSize: 12, fontWeight: '700', color: colors.onBrick }}>{short}</Text>
        ) : (
          <Check size={14} color={colors.onBrick} strokeWidth={2.6} />
        );

        if (isDone && onEditDone) {
          return (
            <Pressable
              key={i}
              testID={`set-history-${i}`}
              accessibilityRole="button"
              accessibilityLabel={detail ? `${setLabel}: ${detail}` : setLabel}
              onPress={() => onEditDone(i)}
              hitSlop={slop}
              style={chipStyle}
            >
              {doneMark}
            </Pressable>
          );
        }

        return (
          <View
            key={i}
            testID={isDone ? `set-history-${i}` : undefined}
            accessibilityLabel={detail ? `${setLabel}: ${detail}` : setLabel}
            style={chipStyle}
          >
            {isDone ? doneMark : (
              <Text style={{ fontSize: 13, fontWeight: '600', color: isActive ? colors.brick : colors.ink2 }}>
                {i + 1}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}
