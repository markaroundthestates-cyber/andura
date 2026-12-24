// ══ TIME BUDGET (RN port, route '/app/antrenor/time-budget') ════════════════
// RN twin of src/react/routes/screens/antrenor/TimeBudget.tsx: pre-session
// duration chips (30/45/60/90/No limit) + optional vacation/bodyweight toggle
// + live-refreshed training friends ("Who's training with you today?"), routing
// to workout-preview.

import { useEffect, useState } from 'react';
import { ScrollView, View, Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { gotoPath, goBack } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { isEnabled } from '../../../../src/util/featureFlags.js';
import {
  cachedFriends,
  checkPartnerInbox,
  partnerEnabled,
  type Friend,
} from '../../../../src/react/lib/partner';
import { dropOldPick, pickedMinutes, pickToday, TIME_CHOICES } from '../../../../src/react/lib/pickedTime';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';


export default function TimeBudget(): React.JSX.Element {
  const { colors, isDark } = useTheme();
  // "Want something else today?" passes its choice on to the preview.
  const { overrideKind, intensityMod, differentMuscleCluster } = useLocalSearchParams<{
    overrideKind?: string;
    intensityMod?: string;
    differentMuscleCluster?: string;
  }>();
  useEffect(dropOldPick, []);
  // Today's pick, else the usual minutes of this weekday.
  const todayMin = useWorkoutStore(() => pickedMinutes());
  const bodyweightOnly = useWorkoutStore((s) => s.sessionBodyweightOnly);
  const setBodyweightOnly = useWorkoutStore((s) => s.setSessionBodyweightOnly);
  const showWhere = isEnabled('dp_vacation_no_station_v1');
  const trainWith = useWorkoutStore((s) => s.sessionTrainWith);
  const setTrainWith = useWorkoutStore((s) => s.setSessionTrainWith);

  const [friends, setFriends] = useState<Friend[]>(() =>
    partnerEnabled() ? cachedFriends() : [],
  );

  useEffect(() => {
    if (!partnerEnabled()) return undefined;
    let cancelled = false;
    const syncLocal = (): void => {
      if (!cancelled) setFriends(cachedFriends());
    };
    syncLocal();
    void checkPartnerInbox()
      .then(() => {
        if (!cancelled) setFriends(cachedFriends());
      })
      .catch(() => {});
    if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener('andura:partners', syncLocal);
      globalThis.addEventListener('andura:synced', syncLocal);
    }
    return () => {
      cancelled = true;
      if (typeof globalThis.removeEventListener === 'function') {
        globalThis.removeEventListener('andura:partners', syncLocal);
        globalThis.removeEventListener('andura:synced', syncLocal);
      }
    };
  }, []);

  const together = friends.filter((f) => trainWith.includes(f.uid));

  function chipStyle(selected: boolean) {
    return {
      borderRadius: 999,
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderWidth: 1,
      borderColor: selected ? colors.brick : colors.lineStrong,
      backgroundColor: selected
        ? withAlpha(colors.brick, 0.14)
        : isDark
          ? withAlpha(colors.surface.solid, 0.66)
          : 'rgba(255, 255, 255, 0.78)',
    } as const;
  }

  return (
    <View testID="time-budget" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader
        title={t('energyCheck.timeBudget.label')}
        onBack={goBack}
        testIdBack="time-budget-back"
      />
      <ScrollView contentContainerStyle={{ padding: 24 }}>
        <Text className="font-display" style={{ fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginBottom: 8 }}>
          {t('energyCheck.timeBudget.label')}
        </Text>
        <Text style={{ fontSize: 16, color: colors.ink2, marginBottom: 24 }}>
          {t('timeBudget.subtitle')}
        </Text>

        <View testID="time-budget-chips" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {TIME_CHOICES.map((min) => {
            const selected = todayMin === min;
            return (
              <PressScale
                key={min}
                testID={`time-chip-${min}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => pickToday(selected ? null : min)}
                style={chipStyle(selected)}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: selected ? colors.brick : colors.ink2 }}>
                  {t('energyCheck.timeBudget.minutes', { n: min })}
                </Text>
              </PressScale>
            );
          })}
          <PressScale
            testID="time-chip-nolimit"
            accessibilityRole="button"
            accessibilityState={{ selected: todayMin === null }}
            onPress={() => pickToday(null)}
            style={chipStyle(todayMin === null)}
          >
            <Text style={{ fontSize: 14, fontWeight: '600', color: todayMin === null ? colors.brick : colors.ink2 }}>
              {t('energyCheck.timeBudget.noLimit')}
            </Text>
          </PressScale>
        </View>

        {showWhere && (
          <View style={{ marginTop: 28 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink, marginBottom: 12 }}>
              {t('timeBudget.where.label')}
            </Text>
            <View testID="where-chips" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {([false, true] as const).map((noGym) => {
                const selected = bodyweightOnly === noGym;
                return (
                  <PressScale
                    key={String(noGym)}
                    testID={noGym ? 'where-chip-nogym' : 'where-chip-gym'}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setBodyweightOnly(noGym)}
                    style={chipStyle(selected)}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '600', color: selected ? colors.brick : colors.ink2 }}>
                      {t(noGym ? 'timeBudget.where.noGym' : 'timeBudget.where.gym')}
                    </Text>
                  </PressScale>
                );
              })}
            </View>
            {bodyweightOnly && (
              <Text testID="where-nogym-hint" style={{ fontSize: 14, color: colors.ink2, marginTop: 12 }}>
                {t('timeBudget.where.noGymHint')}
              </Text>
            )}
          </View>
        )}

        {friends.length > 0 && (
          <View style={{ marginTop: 28 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink, marginBottom: 12 }}>
              {t('timeBudget.with.label')}
            </Text>
            <View testID="with-chips" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <PressScale
                testID="with-chip-alone"
                accessibilityRole="button"
                accessibilityState={{ selected: trainWith.length === 0 }}
                onPress={() => setTrainWith([])}
                style={chipStyle(trainWith.length === 0)}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: trainWith.length === 0 ? colors.brick : colors.ink2 }}>
                  {t('timeBudget.with.alone')}
                </Text>
              </PressScale>
              {friends.map((f) => {
                const on = trainWith.includes(f.uid);
                return (
                  <PressScale
                    key={f.uid}
                    testID={`with-chip-${f.uid}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() =>
                      setTrainWith(on ? trainWith.filter((u) => u !== f.uid) : [...trainWith, f.uid])
                    }
                    style={chipStyle(on)}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '600', color: on ? colors.brick : colors.ink2 }}>
                      {f.name || t('partner.fallbackName')}
                    </Text>
                  </PressScale>
                );
              })}
            </View>
            {together.length > 0 && (
              <Text testID="with-hint" style={{ fontSize: 14, color: colors.ink2, marginTop: 12 }}>
                {t('timeBudget.with.hint', {
                  names: together.map((f) => f.name || t('partner.fallbackName')).join(', '),
                })}
              </Text>
            )}
          </View>
        )}

        <View style={{ marginTop: 24 }}>
          <PulseButton
            testID="time-budget-continue"
            label={t('energyCheck.submitCta')}
            onPress={() =>
              router.push(
                (overrideKind
                  ? {
                      pathname: gotoPath('workout-preview'),
                      params: { overrideKind, intensityMod, ...(differentMuscleCluster ? { differentMuscleCluster } : {}) },
                    }
                  : gotoPath('workout-preview')) as never,
              )
            }
            trailingIcon={<ArrowRight size={16} color={colors.onAccent} />}
          />
        </View>
      </ScrollView>
    </View>
  );
}
