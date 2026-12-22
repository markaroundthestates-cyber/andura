// ══ COACH REST CARD (RN port) — Rest Day Mode ═════════════════════════════
// RN twin of src/react/components/Antrenor/CoachRestCard.tsx. Rendered on a
// rest day. composeCoachLine is the SAME pure logic (generic non-claim fallback
// at T0 fresh per MED-FIX chat5). Same testID (coach-rest-duration) + i18n keys
// + accessibilityLabel (coachRest.ariaLabel). The .pulse-card-glow corner wash
// is dropped (FIDELITY FLAG — decorative).

import { View, Text } from 'react-native';
import type { CoachRestReason } from '../../../src/react/lib/engineWrappers';
import { CoachSurface, useSignatureOn } from './CoachSurface';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';
import {
  READINESS_PR,
  READINESS_HIGH,
  READINESS_MED,
  READINESS_LOW,
} from '../../../src/engine/readiness.js';

// Raw readiness score → the engine's qualitative band key, so the rest card
// surfaces a label (coachEngine.readiness.labels.*) like the PWA, not a number.
// Rest context never PRs, so the top band resolves to SOLID.
function readinessBandKey(score: number): string {
  if (score >= READINESS_PR) return 'SOLID';
  if (score >= READINESS_HIGH) return 'NORMAL';
  if (score >= READINESS_MED) return 'MODERATE';
  if (score >= READINESS_LOW) return 'LIGHT';
  return 'REST_RECOVER';
}

interface Props {
  onLightSession: () => void;
  onOverride: () => void;
  restReason?: CoachRestReason | null;
  durationMinutes?: number;
  /** No session yet: there is nothing to recover from. */
  neverTrained?: boolean;
  /** Signature: the title is the Coach hero's, not repeated in the card. */
  titleInHero?: boolean;
}

function composeCoachLine(restReason: CoachRestReason | null | undefined, neverTrained: boolean): string {
  if (neverTrained) return t('coachRest.firstLine');
  if (!restReason) {
    return t('coachRest.genericLine');
  }
  const { fatiguedGroups, readinessScore } = restReason;
  const groupsPart =
    fatiguedGroups.length === 0
      ? t('coachRest.musclesRecovering')
      : t('coachRest.groupsRecovering', { groups: fatiguedGroups.join(t('coachRest.andJoiner')) });
  const readinessPart =
    readinessScore === null
      ? ''
      : (() => {
          const labelKey = `coachEngine.readiness.labels.${readinessBandKey(readinessScore)}`;
          const label = t(labelKey);
          return t('coachRest.readinessSuffix', {
            label: label && label !== labelKey ? label : '',
          });
        })();
  return `${groupsPart}${readinessPart}.`;
}

export function CoachRestCard({
  onLightSession,
  onOverride,
  restReason,
  durationMinutes = 15,
  neverTrained = false,
  titleInHero = false,
}: Props): React.JSX.Element {
  const { colors } = useTheme();
  const coachLine = composeCoachLine(restReason ?? null, neverTrained);
  // Signature: every action a 48 dp target.
  const signature = useSignatureOn();
  const minTouch = signature ? { minHeight: 48, justifyContent: 'center' as const } : null;
  return (
    <CoachSurface
      glow="aqua"
      style={{ marginBottom: 10 }}
      inner={{ padding: 18 }}
      accessibilityLabel={t('coachRest.ariaLabel')}
    >
      <Text
        className="font-mono uppercase"
        style={{ fontSize: 12, fontWeight: '600', letterSpacing: 1, color: colors.status.neutralText }}
      >
        {t('coachRest.kicker')}
      </Text>
      {!(signature && titleInHero) && (
        <Text className="font-display" style={{ fontSize: 20, fontWeight: '700', marginTop: 4, color: colors.ink }}>
          {t(neverTrained ? 'coachRest.firstTitle' : 'coachRest.title')}
        </Text>
      )}
      <Text className="font-serif" style={{ fontStyle: 'italic', marginTop: 6, lineHeight: 21, fontSize: 14, color: colors.ink2 }}>
        {`“${coachLine}”`}
      </Text>
      <View style={{ flexDirection: 'row', gap: 14, marginTop: 14 }}>
        <Text testID="coach-rest-duration" style={{ fontSize: 14, color: colors.ink2 }}>
          {t('coachRest.durationLabel', { min: durationMinutes })}
        </Text>
        <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('coachRest.optional')}</Text>
      </View>
      <PressScale
        onPress={onLightSession}
        hitSlop={{ top: 5, bottom: 5 }}
        style={{
          marginTop: 14,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 999,
          paddingVertical: 10,
          alignItems: 'center',
          ...minTouch,
        }}
      >
        <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>
          {t('coachRest.lightSessionCta')}
        </Text>
      </PressScale>
      <PressScale onPress={onOverride} hitSlop={{ top: 10, bottom: 18 }} style={{ marginTop: 10, alignItems: 'center', ...minTouch }}>
        <Text style={{ fontSize: 14, color: colors.ink2, textDecorationLine: 'underline' }}>
          {t('coachRest.overrideCta')}
        </Text>
      </PressScale>
    </CoachSurface>
  );
}
