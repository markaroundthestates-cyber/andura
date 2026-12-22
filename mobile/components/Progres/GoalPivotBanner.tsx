// ══ GOAL PIVOT BANNER (RN port, #15 dp_auto_pivot_v1) ══════════════════════
// RN twin of src/react/components/Progres/GoalPivotBanner.tsx. When the engine
// proposes moving off pure strength (near ceiling + stagnating), the Progres
// OBIECTIV zone shows the Tier-2 suggestion, then a Tier-3 confirm per target.
// Accept sets the goal through the same path as the goal selector; decline is the
// cooldown. Same engine wrappers, i18n keys (coachPivot.*) and testIDs as the PWA.

import { useEffect, useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { Sparkles, TrendingUp, ArrowRight } from 'lucide-react-native';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import type { Goal } from '../../../src/react/stores/onboardingStore';
import {
  getGoalPivotProposal,
  recordGoalPivotShown,
  recordGoalPivotAccepted,
  recordGoalPivotDeclined,
} from '../../../src/react/lib/engineWrappers';
import type { GoalPivotProposal } from '../../../src/react/lib/engineWrappers';
import { phaseForGoal } from '../../../src/react/lib/goalPhaseModel';
import { readUserMaintenanceTDEE } from '../../../src/react/lib/userTdee';
import { setPhaseOverride } from '../../../src/util/phaseOverride.js';
import { SYS } from '../../../src/engine/sys.js';
import { haptic } from '../../lib/motion';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { t } from '../../../src/i18n/index.js';
import { Kicker } from '../pulse/Kicker';
import { ProgresCard } from './ProgresCard';
import { PulseButton } from '../pulse/PulseButton';
import { PressScale } from '../Press';

type PivotTarget = 'masa' | 'mentenanta';
const CONFIRM_KEY: Record<PivotTarget, string> = {
  masa: 'coachPivot.confirmMasa',
  mentenanta: 'coachPivot.confirmMentenanta',
};
const OPTION_KEY: Record<PivotTarget, string> = {
  masa: 'coachPivot.optionMasa',
  mentenanta: 'coachPivot.optionMentenanta',
};

export function GoalPivotBanner(): React.JSX.Element | null {
  const { colors } = useTheme();
  const setField = useOnboardingStore((s) => s.setField);
  const [proposal, setProposal] = useState<GoalPivotProposal | null>(null);
  const [confirming, setConfirming] = useState<PivotTarget | null>(null);
  const [showWhy, setShowWhy] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      const p = getGoalPivotProposal();
      if (p) {
        // Stamp "shown" once, when the banner first surfaces (anti-spam anchors).
        recordGoalPivotShown();
        setProposal(p);
      }
    } catch {
      // Engine failure → no banner.
    }
  }, []);

  const targets = useMemo<PivotTarget[]>(
    () => (proposal?.targets ?? []).filter((g): g is PivotTarget => g === 'masa' || g === 'mentenanta'),
    [proposal],
  );

  if (!proposal || dismissed || targets.length === 0) return null;

  function commitGoal(g: Goal): void {
    setField('goal', g);
    const tdee =
      readUserMaintenanceTDEE() ??
      (typeof SYS?.estimateTDEE === 'function' ? SYS.estimateTDEE() : 2000);
    setPhaseOverride(phaseForGoal(g), tdee);
  }

  function handleAccept(g: PivotTarget): void {
    haptic(12);
    commitGoal(g);
    recordGoalPivotAccepted();
    setDismissed(true);
  }

  function handleDecline(): void {
    haptic(8);
    recordGoalPivotDeclined();
    setDismissed(true);
  }

  const outlineBtn = {
    width: '100%' as const,
    borderRadius: 999,
    paddingVertical: 12,
    borderWidth: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 8,
  };

  return (
    <ProgresCard
      glow="ember"
      testID="goal-pivot-banner"
      accessibilityLabel={t('coachPivot.ariaLabel')}
      style={{ padding: 18, marginBottom: 20 }}
    >
      <Kicker color={colors.emberInk}>{t('coachPivot.kicker')}</Kicker>
      {confirming === null ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 8 }}>
            <Sparkles size={16} color={colors.emberInk} style={{ marginTop: 2 }} />
            <Text
              testID="goal-pivot-banner-text"
              style={{ flex: 1, fontFamily: 'Manrope', fontSize: 14, lineHeight: 21, color: colors.ink2 }}
            >
              {t('coachPivot.banner')}
            </Text>
          </View>
          <View style={{ gap: 10, marginTop: 14 }}>
            {targets.map((g) => (
              <PressScale
                key={g}
                testID={`goal-pivot-option-${g}`}
                hitSlop={{ top: 3, bottom: 3 }}
                accessibilityRole="button"
                onPress={() => {
                  haptic(8);
                  setConfirming(g);
                }}
                style={{
                  ...outlineBtn,
                  borderColor: withAlpha(colors.accent.ember, 0.45),
                  backgroundColor: withAlpha(colors.accent.ember, 0.08),
                }}
              >
                <TrendingUp size={16} color={colors.ink} />
                <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 14, color: colors.ink }}>
                  {t(OPTION_KEY[g])}
                </Text>
              </PressScale>
            ))}
            <PressScale
              testID="goal-pivot-decline"
              hitSlop={{ top: 3, bottom: 3 }}
              accessibilityRole="button"
              onPress={handleDecline}
              style={{ ...outlineBtn, borderColor: colors.lineStrong }}
            >
              <Text style={{ fontFamily: 'Manrope-Medium', fontSize: 14, color: colors.ink2 }}>
                {t('coachPivot.optionForta')}
              </Text>
            </PressScale>
          </View>
          <PressScale
            testID="goal-pivot-why-cta"
            hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
            accessibilityRole="button"
            accessibilityState={{ expanded: showWhy }}
            onPress={() => setShowWhy((v) => !v)}
            style={{ marginTop: 12, alignSelf: 'center' }}
          >
            <Text style={{ fontFamily: 'Manrope', fontSize: 12, color: colors.ink3, textDecorationLine: 'underline' }}>
              {t('coachPivot.whyCta')}
            </Text>
          </PressScale>
          {showWhy && (
            <Text
              testID="goal-pivot-why-line"
              style={{ marginTop: 8, fontFamily: 'Manrope', fontSize: 12, lineHeight: 18, color: colors.ink3 }}
            >
              {t('coachPivot.whyLine')}
            </Text>
          )}
        </>
      ) : (
        <>
          <Text
            testID="goal-pivot-confirm-text"
            style={{ marginTop: 8, fontFamily: 'Manrope', fontSize: 14, lineHeight: 21, color: colors.ink }}
          >
            {t(CONFIRM_KEY[confirming])}
          </Text>
          <View style={{ gap: 10, marginTop: 14 }}>
            <PulseButton
              testID="goal-pivot-confirm-accept"
              label={t('coachPivot.confirmYes')}
              trailingIcon={<ArrowRight size={16} color={colors.onAccent} />}
              onPress={() => handleAccept(confirming)}
              style={{ borderRadius: 999 }}
            />
            <PressScale
              testID="goal-pivot-confirm-cancel"
              hitSlop={{ top: 3, bottom: 3 }}
              accessibilityRole="button"
              onPress={() => {
                haptic(8);
                setConfirming(null);
              }}
              style={{ ...outlineBtn, borderColor: colors.lineStrong }}
            >
              <Text style={{ fontFamily: 'Manrope-Medium', fontSize: 14, color: colors.ink2 }}>
                {t('coachPivot.confirmCancel')}
              </Text>
            </PressScale>
          </View>
        </>
      )}
    </ProgresCard>
  );
}
