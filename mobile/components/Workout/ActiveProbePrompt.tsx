// ══ ACTIVE PROBE PROMPT (RN port) — opt-in calibration-set affordance ══════
// RN twin of src/react/components/Workout/ActiveProbePrompt.tsx (flag
// dp_active_probing_v1). When DP is uncertain about a lift it attaches an
// `activeProbe` descriptor; this offers it as an OPT-IN "set de calibrare":
// Accept shows the suggested set, Dismiss hides it. Never forced, never blocks
// the normal set (descriptor only — the prescription is untouched).
// testIDs kept (active-probe-prompt / -accept / -dismiss / -suggested).

import { useState } from 'react';
import { View, Text } from 'react-native';
import { FlaskConical } from 'lucide-react-native';
import { PressScale } from '../Press';
import { withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

interface ActiveProbe {
  kg: number;
  reps: number;
  sigma?: number;
  noteKind?: string;
}

interface ActiveProbePromptProps {
  probe: ActiveProbe;
  testID?: string;
}

export function ActiveProbePrompt({ probe, testID = 'active-probe-prompt' }: ActiveProbePromptProps): React.JSX.Element | null {
  const { colors } = useTheme();
  const [state, setState] = useState<'prompt' | 'accepted' | 'dismissed'>('prompt');
  if (state === 'dismissed') return null;

  // Localized note from the engine's structured token (calibration fallback).
  const noteKey =
    probe.noteKind === 'calibration' || !probe.noteKind
      ? 'workout.activeProbe.calibration'
      : `workout.activeProbe.${probe.noteKind}`;

  return (
    <View
      testID={testID}
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      style={{
        gap: 8,
        padding: 12,
        marginBottom: 12,
        borderRadius: 16,
        backgroundColor: withAlpha(colors.accent.volt, 0.11),
        borderWidth: 1,
        borderColor: withAlpha(colors.accent.volt, 0.32),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <FlaskConical size={16} color={colors.accent.voltDeep} style={{ marginTop: 2 }} />
        <Text className="font-serif" style={{ flex: 1, fontStyle: 'italic', fontSize: 14, color: colors.ink }}>
          {state === 'accepted' ? t(noteKey) : t('workout.activeProbe.prompt')}
        </Text>
      </View>

      {state === 'accepted' ? (
        <Text testID="active-probe-suggested" style={{ paddingLeft: 26, fontSize: 12, color: colors.ink2 }}>
          {t('workout.activeProbe.suggested', { kg: probe.kg, reps: probe.reps })}
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, paddingLeft: 26 }}>
          <PressScale
            testID="active-probe-accept"
            hitSlop={{ top: 11, bottom: 11 }}
            accessibilityRole="button"
            onPress={() => setState('accepted')}
            style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.accent.volt }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.onAccent }}>{t('workout.activeProbe.accept')}</Text>
          </PressScale>
          <PressScale
            testID="active-probe-dismiss"
            hitSlop={{ top: 11, bottom: 11 }}
            accessibilityRole="button"
            onPress={() => setState('dismissed')}
            style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 }}
          >
            <Text style={{ fontSize: 12, color: colors.ink2 }}>{t('workout.activeProbe.dismiss')}</Text>
          </PressScale>
        </View>
      )}
    </View>
  );
}
