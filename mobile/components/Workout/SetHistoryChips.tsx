// ══ SET HISTORY CHIPS (RN port) — per-set progress row + tap-to-edit ═══════
// RN twin of src/react/components/Workout/SetHistoryChips.tsx.

import { View, Text, Pressable } from 'react-native';
import { Check } from 'lucide-react-native';
import type { ExerciseHistoryEntry } from '../../../src/react/stores/workoutStore';
import { useTheme } from '../../lib/theme';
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
  const pendingBg = isDark ? 'rgba(33, 39, 60, 0.78)' : colors.surface.s2;

  return (
    <View testID="set-history" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
      {Array.from({ length: totalSets }, (_, i) => {
        const logged = loggedSets[i];
        const isDone = logged !== undefined;
        const isActive = !isDone && i === currentSetIdx;
        const detail = isDone
          ? isBodyweight
            ? (logged.addedKg ?? 0) > 0
              ? `+${logged.addedKg} ${t('common.kg')} x ${logged.reps} ${t('common.reps')} - ${logged.rating}`
              : `${t('setLog.bodyweightLabel')} x ${logged.reps} ${t('common.reps')} - ${logged.rating}`
            : `${logged.kg} ${t('common.kg')} x ${logged.reps} ${t('common.reps')} - ${logged.rating}`
          : undefined;
        const setLabel = t('workout.setLabel', { current: i + 1, total: totalSets });
        const chipStyle = {
          width: 34,
          height: 34,
          borderRadius: 11,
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

        if (isDone && onEditDone) {
          return (
            <Pressable
              key={i}
              testID={`set-history-${i}`}
              accessibilityRole="button"
              accessibilityLabel={detail ? `${setLabel}: ${detail}` : setLabel}
              onPress={() => onEditDone(i)}
              style={chipStyle}
            >
              <Check size={14} color={colors.onAccent} strokeWidth={2.6} />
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
            {isDone ? (
              <Check size={14} color={colors.onAccent} strokeWidth={2.6} />
            ) : (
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
