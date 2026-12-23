// ══ SETTINGS PROFILE — Training section (RN port) ═══════════════════════
// RN twin of src/.../settingsProfile/TrainingSection.tsx. Training type +
// frequency + experience + direct abs + focus (setup-once params). Same testIDs
// (profile-training-type-select, profile-frequency-select, profile-experience-
// select, profile-abs-select, profile-focus-select, profile-focus-deemph-note) + i18n + the engine
// FOCUS_PRESETS data map. <select> → SegmentedField. State in the parent.

import { View, Text } from 'react-native';
import type {
  Frequency,
  Experience,
  TrainingType,
  FocusPreset,
  OnboardingData,
  AbsMode,
} from '../../../src/react/stores/onboardingStore';
import { t } from '../../../src/i18n/index.js';
import { isEnabled } from '../../../src/util/featureFlags.js';
import { FOCUS_PRESETS } from '../../../src/engine/schedule/scheduleAdapter.js';
import { Kicker } from '../pulse/Kicker';
import { useTheme } from '../../lib/theme';
import { Card, LabelRow, SegmentedField } from './fields';
import { UsualTime } from './UsualTime';

function frequencyLabel(f: Frequency): string {
  return t('settings.profile.frequencyShort', { n: f });
}

const EXPERIENCE_LABEL_KEYS: Record<Experience, string> = {
  incepator: 'settings.profile.experienceBeginner',
  intermediar: 'settings.profile.experienceIntermediate',
  avansat: 'settings.profile.experienceAdvanced',
};

// Same 8 presets, same order as the PWA TrainingSection (shoulders/back/upper were
// missing natively, 2026-12-19).
const FOCUS_OPTIONS: ReadonlyArray<{ id: FocusPreset; labelKey: string; descKey: string }> = [
  { id: 'balanced', labelKey: 'settings.profile.focusBalanced', descKey: 'settings.profile.focusBalancedDesc' },
  { id: 'arms', labelKey: 'settings.profile.focusArms', descKey: 'settings.profile.focusArmsDesc' },
  { id: 'chest', labelKey: 'settings.profile.focusChest', descKey: 'settings.profile.focusChestDesc' },
  { id: 'shoulders', labelKey: 'settings.profile.focusShoulders', descKey: 'settings.profile.focusShouldersDesc' },
  { id: 'back', labelKey: 'settings.profile.focusBack', descKey: 'settings.profile.focusBackDesc' },
  { id: 'upper', labelKey: 'settings.profile.focusUpper', descKey: 'settings.profile.focusUpperDesc' },
  { id: 'lower', labelKey: 'settings.profile.focusLower', descKey: 'settings.profile.focusLowerDesc' },
  { id: 'v-taper', labelKey: 'settings.profile.focusVTaper', descKey: 'settings.profile.focusVTaperDesc' },
];

function focusDeEmphasizes(preset: FocusPreset): boolean {
  return (FOCUS_PRESETS[preset]?.deEmphasize?.length ?? 0) > 0;
}

interface TrainingSectionProps {
  draft: OnboardingData;
  update: <K extends keyof OnboardingData>(key: K, value: OnboardingData[K]) => void;
}

export function TrainingSection({ draft, update }: TrainingSectionProps) {
  const { colors } = useTheme();
  const focus: FocusPreset = draft.focusPreset ?? 'balanced';
  return (
    <View>
      <Kicker>{t('settings.profile.sectionTraining')}</Kicker>
      <Card style={{ marginTop: 8, marginBottom: 16 }}>
        <LabelRow label={t('settings.profile.trainingType')}>
          <SegmentedField<TrainingType>
            testID="profile-training-type-select"
            value={draft.trainingType ?? 'gym'}
            onChange={(v) => {
              update('trainingType', v);
              // Classes only was never asked the experience (PWA).
              if (v !== 'aerobic' && draft.experience === null) update('experience', 'incepator');
            }}
            options={[
              { value: 'gym', label: t('onboarding.options.trainingType.gym') },
              { value: 'aerobic', label: t('onboarding.options.trainingType.aerobic') },
              { value: 'both', label: t('onboarding.options.trainingType.both') },
            ]}
          />
        </LabelRow>
        <LabelRow label={t('settings.profile.frequency')}>
          <SegmentedField<Frequency>
            testID="profile-frequency-select"
            value={draft.frequency ?? ''}
            onChange={(v) => update('frequency', v)}
            options={(['2', '3', '4', '5'] as Frequency[]).map((f) => ({ value: f, label: frequencyLabel(f) }))}
          />
        </LabelRow>
        {isEnabled('dp_time_per_day_v1') && draft.trainingType !== 'aerobic' && (
          <UsualTime value={draft.usualMinutes} onChange={(v) => update('usualMinutes', v)} />
        )}
        <LabelRow label={t('settings.profile.experience')}>
          <SegmentedField<Experience>
            testID="profile-experience-select"
            value={draft.experience ?? ''}
            onChange={(v) => update('experience', v)}
            options={(Object.keys(EXPERIENCE_LABEL_KEYS) as Experience[]).map((x) => ({
              value: x,
              label: t(EXPERIENCE_LABEL_KEYS[x]),
            }))}
          />
        </LabelRow>
        {/* Direct abs (dp_abs_direct_v1) — auto follows the deficit (abs only
            outside a real cut), always / never are the user's call (PWA). */}
        <LabelRow label={t('settings.profile.absLabel')}>
          <SegmentedField<AbsMode>
            testID="profile-abs-select"
            value={draft.absMode ?? 'auto'}
            onChange={(v) => update('absMode', v)}
            options={[
              { value: 'auto', label: t('settings.profile.absAuto') },
              { value: 'always', label: t('settings.profile.absAlways') },
              { value: 'off', label: t('settings.profile.absOff') },
            ]}
          />
        </LabelRow>
        <LabelRow label={t('settings.profile.focusLabel')} isLast>
          <SegmentedField<FocusPreset>
            testID="profile-focus-select"
            value={focus}
            onChange={(v) => update('focusPreset', v)}
            options={FOCUS_OPTIONS.map((o) => ({ value: o.id, label: t(o.labelKey) }))}
          />
        </LabelRow>
      </Card>
      <Text style={{ fontSize: 12, color: colors.ink3, marginBottom: 4, paddingHorizontal: 4 }}>
        {t(FOCUS_OPTIONS.find((o) => o.id === focus)?.descKey ?? 'settings.profile.focusBalancedDesc')}
      </Text>
      {focusDeEmphasizes(focus) && (
        <Text testID="profile-focus-deemph-note" style={{ fontSize: 12, color: colors.ink2, marginBottom: 16, paddingHorizontal: 4 }}>
          {t('settings.profile.focusDeEmphNote')}
        </Text>
      )}
    </View>
  );
}
