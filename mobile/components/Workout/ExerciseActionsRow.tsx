// ══ EXERCISE ACTIONS ROW (RN port) — in-session substitution row ══════════
// RN twin of src/react/components/Workout/ExerciseActionsRow.tsx.

import { View, Text } from 'react-native';
import { Users, Hand, PackageX } from 'lucide-react-native';
import { PulseCard } from '../pulse/PulseCard';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

interface ExerciseActionsRowProps {
  onOcupat: () => void;
  onLipsa: () => void;
  onNuVreau: () => void;
  disabled?: boolean;
}

interface ActionProps {
  icon: React.JSX.Element;
  label: string;
  onPress: () => void;
  testID: string;
  disabled?: boolean;
}

function Action({ icon, label, onPress, testID, disabled }: ActionProps): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{ flex: 1, opacity: disabled ? 0.5 : 1 }}
    >
      <PulseCard
        tight
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          paddingVertical: 10,
          paddingHorizontal: 6,
          minHeight: 42,
        }}
      >
        {icon}
        <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '600', color: colors.ink2, flexShrink: 1 }}>
          {label}
        </Text>
      </PulseCard>
    </PressScale>
  );
}

export function ExerciseActionsRow({
  onOcupat,
  onLipsa,
  onNuVreau,
  disabled = false,
}: ExerciseActionsRowProps): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <View testID="wv2-ex-actions" style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
      <Action
        testID="wv2-ex-action-ocupat"
        icon={<Users size={15} color={colors.ink2} />}
        label={t('workout.actions.busy')}
        onPress={onOcupat}
        disabled={disabled}
      />
      <Action
        testID="wv2-ex-action-lipsa"
        icon={<PackageX size={15} color={colors.ink2} />}
        label={t('workout.actions.missing')}
        onPress={onLipsa}
        disabled={disabled}
      />
      <Action
        testID="wv2-ex-action-nuvreau"
        icon={<Hand size={15} color={colors.ink2} />}
        label={t('workout.actions.refuse')}
        onPress={onNuVreau}
        disabled={disabled}
      />
    </View>
  );
}
