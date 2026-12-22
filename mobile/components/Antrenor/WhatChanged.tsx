// "Ce s-a schimbat fata de data trecuta?" on the workout preview: one quiet line, the details
// under it on tap. Nothing changed = nothing drawn. The twin of src/react/components/Antrenor.
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { t } from '../../../src/i18n/index.js';
import type { PlannedExercise, PlannedWorkoutOutput } from '../../../src/react/lib/engineWrappers';
import { changedSince, readWhatChanged } from '../../../src/react/lib/whatChanged';
import { useTheme } from '../../lib/theme';
import { PressScale } from '../Press';
import { useGym } from '../skins/GymScene';
import { CoachSurface, useSignatureOn } from './CoachSurface';

interface Props {
  workout: PlannedWorkoutOutput;
  exercises: ReadonlyArray<PlannedExercise>;
  pain: boolean;
  userIntensity: 'plus' | 'minus' | undefined;
}

export function WhatChanged({ workout, exercises, pain, userIntensity }: Props): React.JSX.Element | null {
  const { colors } = useTheme();
  const signature = useSignatureOn();
  const gym = useGym();
  const [open, setOpen] = useState(false);
  const changed = useMemo(() => readWhatChanged(workout, exercises, { pain, userIntensity }), [workout, exercises, pain, userIntensity]);
  if (!changed) return null;
  // It stands on the scene, like the stats above it (workout-preview statText).
  const ink = signature ? colors.ink : colors.ink2;
  const shadow = signature && !gym ? { textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 } : {};
  return (
    <View style={{ marginBottom: 12 }}>
      <PressScale
        testID="preview-changed"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Text style={{ flexShrink: 1, fontSize: 14, color: ink, ...shadow }}>{t('workout.preview.changed.cta')}</Text>
        <ChevronDown size={16} color={ink} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </PressScale>
      {open && (
        <CoachSurface testID="preview-changed-details" inner={{ padding: 14, gap: 12 }}>
          {changed.since !== null && <Text style={{ fontSize: 14, color: colors.ink2 }}>{changedSince(changed.since)}</Text>}
          {changed.lines.map((line) => (
            <View key={line.text} testID="preview-changed-line">
              <Text style={{ fontSize: 15, lineHeight: 21, color: colors.ink }}>{line.text}</Text>
              {line.why && <Text style={{ fontSize: 14, lineHeight: 20, color: colors.ink2 }}>{line.why}</Text>}
            </View>
          ))}
        </CoachSurface>
      )}
    </View>
  );
}
