// ══ SCHEDULE OVERRIDE (RN port, route '/app/antrenor/schedule-override') ══
// 1:1 RN twin of src/react/routes/screens/antrenor/ScheduleOverride.tsx:
// ranked alternative muscle-group picker + glass cards over AuroraBackground.

import { useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { gotoPath, goBack } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { useEntrance } from '../../../lib/motion';
import { getAlternativeClusterOptions } from '../../../../src/react/lib/engineWrappers';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

export type OverrideKind = 'easier' | 'harder' | 'different-muscle';
type IntensityMod = 'plus' | 'normal' | 'minus';

interface OverrideOption {
  kind: OverrideKind;
  labelKey: string;
  descriptionKey: string;
}

const OVERRIDE_OPTIONS: readonly OverrideOption[] = [
  { kind: 'easier', labelKey: 'scheduleOverride.options.easierLabel', descriptionKey: 'scheduleOverride.options.easierDescription' },
  { kind: 'harder', labelKey: 'scheduleOverride.options.harderLabel', descriptionKey: 'scheduleOverride.options.harderDescription' },
  { kind: 'different-muscle', labelKey: 'scheduleOverride.options.differentMuscleLabel', descriptionKey: 'scheduleOverride.options.differentMuscleDescription' },
];

function intensityFor(kind: OverrideKind): IntensityMod {
  if (kind === 'easier') return 'minus';
  if (kind === 'harder') return 'plus';
  return 'normal';
}

export default function ScheduleOverride(): React.JSX.Element {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ scheduledSessionType?: string }>();
  const scheduledHint = typeof params.scheduledSessionType === 'string' ? params.scheduledSessionType : undefined;

  const [groupOptions, setGroupOptions] = useState<
    ReadonlyArray<{ cluster: string; label: string; recommended: boolean }>
  >([]);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [groupsLoaded, setGroupsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAlternativeClusterOptions(undefined, scheduledHint)
      .then((opts) => {
        if (!cancelled) {
          setGroupOptions(opts);
          setGroupsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGroupOptions([]);
          setGroupsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [scheduledHint]);

  const hasGroupPicker = !groupsLoaded || groupOptions.length > 0;

  // The time screen is where the minutes and today's friends are picked: a changed plan goes
  // through it too (founder 2026-12-24: no way to invite a friend after "something else").
  // A session under way already has both.
  function nextScreen(): string {
    return gotoPath(useWorkoutStore.getState().sessionStart === null ? 'time-budget' : 'workout-preview');
  }

  function handleSelect(kind: OverrideKind): void {
    if (kind === 'different-muscle' && hasGroupPicker) {
      setGroupsOpen((open) => !open);
      return;
    }
    router.push({
      pathname: nextScreen(),
      params: { overrideKind: kind, intensityMod: intensityFor(kind) },
    } as never);
  }

  function handlePickGroup(cluster: string): void {
    router.push({
      pathname: nextScreen(),
      params: {
        overrideKind: 'different-muscle',
        intensityMod: intensityFor('different-muscle'),
        differentMuscleCluster: cluster,
      },
    } as never);
  }

  const enter0 = useEntrance(0);
  const enter1 = useEntrance(1);
  const enter2 = useEntrance(2);
  const enters = [enter0, enter1, enter2];

  return (
    <View testID="schedule-override" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader title={t('scheduleOverride.subHeaderTitle')} onBack={goBack} testIdBack="schedule-override-back" />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 24 }}>
        <Text className="font-display" style={{ fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginBottom: 8 }}>
          {t('scheduleOverride.heading')}
        </Text>
        <Text style={{ fontSize: 16, color: colors.ink2, marginBottom: 24 }}>{t('scheduleOverride.body')}</Text>
        <View style={{ gap: 12 }}>
          {OVERRIDE_OPTIONS.map((opt, i) => {
            const isGroupRow = opt.kind === 'different-muscle';
            const expanded = isGroupRow && groupsOpen && hasGroupPicker;
            return (
              <Animated.View key={opt.kind} entering={enters[i]} style={{ gap: 8 }}>
                <PressScale
                  testID={`schedule-override-option-${opt.kind}`}
                  accessibilityRole="button"
                  accessibilityState={isGroupRow && hasGroupPicker ? { expanded } : undefined}
                  onPress={() => handleSelect(opt.kind)}
                >
                  <PulseCard style={{ padding: 16, gap: 4 }}>
                    <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{t(opt.labelKey)}</Text>
                    <Text style={{ fontSize: 14, color: colors.ink2 }}>{t(opt.descriptionKey)}</Text>
                  </PulseCard>
                </PressScale>
                {expanded && (
                  <View testID="override-group-picker" style={{ paddingLeft: 14, gap: 8 }}>
                    <Text className="uppercase" style={{ fontSize: 11, fontWeight: '600', letterSpacing: 0.6, color: colors.ink2 }}>
                      {t('scheduleOverride.pickGroupHeading')}
                    </Text>
                    {!groupsLoaded && (
                      <Text testID="override-group-loading" style={{ fontSize: 14, color: colors.ink2 }}>
                        {t('scheduleOverride.loadingGroups')}
                      </Text>
                    )}
                    {groupOptions.map((g) => (
                      <PressScale
                        key={g.cluster}
                        testID={`override-group-${g.cluster}`}
                        accessibilityRole="button"
                        onPress={() => handlePickGroup(g.cluster)}
                      >
                        <PulseCard tight style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 13 }}>
                          <Text style={{ fontSize: 15, color: colors.ink }}>{g.label}</Text>
                          {g.recommended && (
                            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brick }}>
                              {t('scheduleOverride.groupRecommended')}
                            </Text>
                          )}
                        </PulseCard>
                      </PressScale>
                    ))}
                  </View>
                )}
              </Animated.View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
