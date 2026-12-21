// ══ ENERGY CAUSE (RN port, route '/app/antrenor/energy-cause') ════════════
// RN twin of src/react/routes/screens/antrenor/EnergyCause.tsx. Cause picker
// (6 granular options) + mandatory Skip (anti-force-typing D-LEGACY-010). Same
// testIDs (energy-cause, energy-cause-back, energy-cause-skip, data-cause) +
// i18n. #69 pre-workout reframe (web parity): EnergyCheck already recorded the
// self-report in the workoutStore sessionEnergy slice; the picked cause is merged
// into it and the flow returns to the MAIN page (not straight to the preview).

import { ScrollView, View, Text } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import {
  Moon,
  Utensils,
  Wind,
  Dumbbell,
  Thermometer,
  MoreHorizontal,
  type LucideIcon,
} from 'lucide-react-native';
import { gotoPath, goBack } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { PressScale } from '../../../components/Press';
import { useEntrance } from '../../../lib/motion';
import { useTheme } from '../../../lib/theme';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { t } from '../../../../src/i18n/index.js';

interface CauseOption {
  labelKey: string;
  cause: string;
  Icon: LucideIcon;
}

const CAUSE_OPTIONS: readonly CauseOption[] = [
  { labelKey: 'energyCause.causes.sleep', cause: 'Dormit putin', Icon: Moon },
  { labelKey: 'energyCause.causes.food', cause: 'Mancat putin', Icon: Utensils },
  { labelKey: 'energyCause.causes.stress', cause: 'Stres mental', Icon: Wind },
  { labelKey: 'energyCause.causes.training', cause: 'Antrenament greu ieri', Icon: Dumbbell },
  { labelKey: 'energyCause.causes.illness', cause: 'Boala sau racit', Icon: Thermometer },
  { labelKey: 'energyCause.causes.other', cause: 'Altceva', Icon: MoreHorizontal },
];

// Cause option card — staggered entrance + press-scale feedback (web-visible).
function CauseRow({
  index,
  onPress,
  children,
}: {
  index: number;
  onPress: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const entering = useEntrance(index);
  return (
    <Animated.View entering={entering}>
      <PressScale onPress={onPress}>{children}</PressScale>
    </Animated.View>
  );
}

export default function EnergyCause(): React.JSX.Element {
  const { colors } = useTheme();
  const sessionEnergy = useWorkoutStore((s) => s.sessionEnergy);
  const setSessionEnergy = useWorkoutStore((s) => s.setSessionEnergy);

  function recordCause(cause?: string): void {
    // Keep the energyLevel/intensityMod EnergyCheck recorded; add the cause. A
    // deep link with an empty slice defaults to the 'minus' report this drill is.
    const base = sessionEnergy ?? { energyLevel: 'obosit' as const, intensityMod: 'minus' as const };
    setSessionEnergy({ ...base, ...(cause !== undefined ? { cause } : {}) });
  }

  function handleSelect(cause: string): void {
    recordCause(cause);
    router.navigate(gotoPath('antrenor') as never);
  }

  function handleSkip(): void {
    recordCause();
    router.navigate(gotoPath('antrenor') as never);
  }

  return (
    <View style={{ backgroundColor: colors.paper, flex: 1 }} testID="energy-cause">
      <SubHeader
        title={t('energyCause.subHeaderTitle')}
        onBack={goBack}
        testIdBack="energy-cause-back"
      />
      <ScrollView contentContainerStyle={{ padding: 24 }}>
        <Text style={{ fontSize: 16, color: colors.ink2, marginBottom: 24 }}>{t('energyCause.body')}</Text>
        <View style={{ gap: 10 }}>
          {CAUSE_OPTIONS.map(({ labelKey, cause, Icon }, i) => (
            <CauseRow key={cause} index={i} onPress={() => handleSelect(cause)}>
              <PulseCard style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
                <Icon size={16} color={colors.brick} />
                <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>{t(labelKey)}</Text>
              </PulseCard>
            </CauseRow>
          ))}
        </View>
        <PressScale testID="energy-cause-skip" hitSlop={{ top: 3, bottom: 3 }} onPress={handleSkip} style={{ marginTop: 24, paddingVertical: 12, alignItems: 'center' }}>
          <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('energyCause.skipCta')}</Text>
        </PressScale>
      </ScrollView>
    </View>
  );
}
