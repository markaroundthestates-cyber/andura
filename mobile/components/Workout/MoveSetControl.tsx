// RN twin of src/react/components/Workout/MoveSetControl.tsx.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { ArrowRightLeft } from 'lucide-react-native';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import type { TodayLift } from '../../../src/react/lib/lateSet';
import { t } from '../../../src/i18n/index.js';

interface Props {
  targets: readonly TodayLift[];
  onMove: (to: TodayLift) => void;
  startOpen?: boolean;
}

export function MoveSetControl({ targets, onMove, startOpen = false }: Props): React.JSX.Element | null {
  const { colors } = useTheme();
  const shapes = useSignatureShapes();
  const [open, setOpen] = useState(startOpen);
  if (targets.length === 0) return null;
  if (!open) {
    return (
      <PressScale
        testID="set-move-cta"
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={{ width: '100%', minHeight: 48, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}
      >
        <ArrowRightLeft size={16} color={colors.ink} />
        <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t('workout.moveSet.cta')}</Text>
      </PressScale>
    );
  }
  return (
    <View testID="set-move-targets" style={{ width: '100%', gap: 8 }}>
      <Text style={{ fontSize: 13, color: colors.ink2 }}>{t('workout.moveSet.to')}</Text>
      {targets.map((to) => (
        <PressScale
          key={to.engineName}
          testID={`set-move-to-${to.engineName}`}
          accessibilityRole="button"
          onPress={() => onMove(to)}
          style={{
            minHeight: 48, justifyContent: 'center', borderRadius: 14, paddingHorizontal: 14,
            backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.lineStrong, ...shapes.button,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: '600', color: colors.ink }}>{to.name}</Text>
        </PressScale>
      ))}
    </View>
  );
}
