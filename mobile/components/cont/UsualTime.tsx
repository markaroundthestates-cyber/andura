// The usual workout time of each training day (dp_time_per_day_v1), RN twin of settingsProfile/UsualTime.tsx.
// One line, opened on a tap; then one line per day, and the choices under the day that was tapped.

import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import type { OnboardingData } from '../../../src/react/stores/onboardingStore';
import { useScheduleStore } from '../../../src/react/stores/scheduleStore';
import { TIME_CHOICES, withUsualMinutes } from '../../../src/react/lib/pickedTime';
import { minutesLabel, usualRows, usualSummary } from '../../../src/react/lib/usualTime';
import { t } from '../../../src/i18n/index.js';
import { useTheme } from '../../lib/theme';
import { SegmentedField } from './fields';

const NO_LIMIT = 'nolimit';

interface UsualTimeProps {
  value: OnboardingData['usualMinutes'];
  onChange: (value: OnboardingData['usualMinutes']) => void;
}

export function UsualTime({ value, onChange }: UsualTimeProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<number | null>(null);
  const rows = usualRows(value, useScheduleStore((s) => s.days));

  const line = (testID: string, label: string, right: string, expanded: boolean, onPress: () => void) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={`${label}, ${right}`}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 44 }}
    >
      <Text style={{ fontSize: 14, color: colors.ink, flexShrink: 1 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
        <Text testID={`${testID}-value`} style={{ fontSize: 14, color: colors.ink2, textAlign: 'right', flexShrink: 1 }}>{right}</Text>
        {expanded ? <ChevronUp size={16} color={colors.ink2} /> : <ChevronDown size={16} color={colors.ink2} />}
      </View>
    </Pressable>
  );

  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: colors.line }}>
      {line('profile-usual-time', t('settings.profile.usualTime'), usualSummary(rows), open, () => setOpen(!open))}
      {open && (
        <View testID="profile-usual-time-days" style={{ paddingBottom: 4 }}>
          <Text style={{ fontSize: 12, color: colors.ink2, paddingHorizontal: 16 }}>{t('settings.profile.usualTimeHint')}</Text>
          {rows.map((r) => (
            <View key={r.dayIdx}>
              {line(`profile-usual-time-${r.dayIdx}`, r.name, minutesLabel(r.min), day === r.dayIdx, () => setDay(day === r.dayIdx ? null : r.dayIdx))}
              {day === r.dayIdx && (
                <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
                  <SegmentedField<string>
                    testID={`profile-usual-time-${r.dayIdx}-pick`}
                    value={r.min === null ? NO_LIMIT : String(r.min)}
                    onChange={(v) => { onChange(withUsualMinutes(value, r.dayIdx, v === NO_LIMIT ? null : Number(v))); setDay(null); }}
                    options={[...TIME_CHOICES.map((min) => ({ value: String(min), label: minutesLabel(min) })), { value: NO_LIMIT, label: minutesLabel(null) }]}
                  />
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
