// ══ PREFERENCES SECTION (RN port) — Profil > Preferinte ═════════════════════
// RN twin of src/react/routes/screens/cont/settingsProfile/PreferencesSection.tsx
// + src/react/components/PreferencesPickers.tsx: refused movement patterns and
// the equipment profile, editable after onboarding. Same draft/update path
// (committed by the profile's handleSave setField loop), same option order,
// i18n keys and testIDs (pref-refusal-*, pref-equipment-*).

import { View, Text } from 'react-native';
import { Check } from 'lucide-react-native';
import type { OnboardingData } from '../../../src/react/stores/onboardingStore';
import { t } from '../../../src/i18n/index.js';
import { isEnabled } from '../../../src/util/featureFlags.js';
import { Kicker } from '../pulse/Kicker';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { Card } from './fields';

const REFUSAL_PATTERN_KEYS = ['squat', 'deadlift', 'lunge', 'hip-thrust', 'overhead-press', 'lumbar'] as const;
const EQUIPMENT_PROFILE_KEYS = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'band'] as const;

const REFUSAL_LABEL_KEYS: Record<string, string> = {
  squat: 'preferences.refusal.squat',
  deadlift: 'preferences.refusal.deadlift',
  lunge: 'preferences.refusal.lunge',
  'hip-thrust': 'preferences.refusal.hipThrust',
  'overhead-press': 'preferences.refusal.overheadPress',
  lumbar: 'preferences.refusal.lumbar',
};

const EQUIPMENT_LABEL_KEYS: Record<string, string> = {
  barbell: 'preferences.equipment.barbell',
  dumbbell: 'preferences.equipment.dumbbell',
  machine: 'preferences.equipment.machine',
  cable: 'preferences.equipment.cable',
  bodyweight: 'preferences.equipment.bodyweight',
  band: 'preferences.equipment.band',
};

/** Toggle a value in/out of a list (stable order = the canonical option order). */
function toggleIn(list: ReadonlyArray<string>, value: string, order: ReadonlyArray<string>): string[] {
  const set = new Set(list);
  if (set.has(value)) set.delete(value);
  else set.add(value);
  return order.filter((o) => set.has(o));
}

function ChipGrid({
  options,
  labelKeys,
  selected,
  onToggle,
  testIdPrefix,
}: {
  options: ReadonlyArray<string>;
  labelKeys: Readonly<Record<string, string>>;
  selected: ReadonlyArray<string>;
  onToggle: (value: string) => void;
  testIdPrefix: string;
}): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((v) => {
        const isOn = selected.includes(v);
        return (
          <PressScale
            key={v}
            testID={`${testIdPrefix}-${v}`}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="button"
            accessibilityState={{ selected: isOn }}
            onPress={() => onToggle(v)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: isOn ? colors.brick : colors.lineStrong,
              backgroundColor: isOn ? withAlpha(colors.brick, 0.12) : colors.paper2,
            }}
          >
            {isOn && <Check size={14} color={colors.brick} strokeWidth={2.6} />}
            <Text style={{ fontFamily: 'Manrope', fontSize: 14, color: isOn ? colors.ink : colors.ink2 }}>
              {t(labelKeys[v] ?? v)}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
}

interface PreferencesSectionProps {
  draft: OnboardingData;
  update: <K extends keyof OnboardingData>(key: K, value: OnboardingData[K]) => void;
}

export function PreferencesSection({ draft, update }: PreferencesSectionProps): React.JSX.Element {
  const { colors } = useTheme();
  const refused = (draft.refusedPatterns ?? []) as ReadonlyArray<string>;
  const equipment = (draft.equipmentProfile ?? []) as ReadonlyArray<string>;
  return (
    <>
      <Kicker>{t('settings.profile.sectionPreferences')}</Kicker>
      <Card style={{ padding: 16, marginTop: 8, marginBottom: 16 }}>
        <View testID="preferences-pickers" style={{ gap: 20 }}>
          <View>
            <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 14, color: colors.ink, marginBottom: 4 }}>
              {t('preferences.refusalTitle')}
            </Text>
            <Text style={{ fontFamily: 'Manrope', fontSize: 12, lineHeight: 16, color: colors.ink3, marginBottom: 12 }}>
              {t('preferences.refusalDesc')}
            </Text>
            <ChipGrid
              options={REFUSAL_PATTERN_KEYS.filter((k) => k !== 'lumbar' || isEnabled('dp_lumbar_refusal_v1'))}
              labelKeys={REFUSAL_LABEL_KEYS}
              selected={refused}
              onToggle={(v) =>
                update('refusedPatterns', toggleIn(refused, v, REFUSAL_PATTERN_KEYS) as OnboardingData['refusedPatterns'])
              }
              testIdPrefix="pref-refusal"
            />
          </View>
          <View>
            <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 14, color: colors.ink, marginBottom: 4 }}>
              {t('preferences.equipmentTitle')}
            </Text>
            <Text style={{ fontFamily: 'Manrope', fontSize: 12, lineHeight: 16, color: colors.ink3, marginBottom: 12 }}>
              {t('preferences.equipmentDesc')}
            </Text>
            <ChipGrid
              options={EQUIPMENT_PROFILE_KEYS}
              labelKeys={EQUIPMENT_LABEL_KEYS}
              selected={equipment}
              onToggle={(v) =>
                update('equipmentProfile', toggleIn(equipment, v, EQUIPMENT_PROFILE_KEYS) as OnboardingData['equipmentProfile'])
              }
              testIdPrefix="pref-equipment"
            />
          </View>
        </View>
      </Card>
    </>
  );
}
