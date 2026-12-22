// ══ OBIECTIV GOAL CARD (RN port) — 5-tile goal selector ══════════════════
// RN twin of src/react/components/Progres/ObiectivGoalCard.tsx. The gating model
// (targetDirection / isGoalEnabled), the auto-switch-to-AUTO effect, and the
// pick() drill to program-change-confirm are kept verbatim; markup → View/Text/
// Pressable + lucide-react-native icons.
//
// NAV: the web passed react-router `state` (pendingGoal/pendingLabel/pendingSub/
// returnTo) to /app/progres/program-change-confirm. RN passes the same payload as
// expo-router `params` via router.push({ pathname, params }). The confirm screen
// itself is W3c — this card is wired ready for it. Same testIDs + i18n keys.

import { useEffect, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Sparkles, Dumbbell, Flame, TrendingDown, ShieldCheck } from 'lucide-react-native';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import type { Goal } from '../../../src/react/stores/onboardingStore';
import { useProgresStore } from '../../../src/react/stores/progresStore';
import { getCurrentWeightKg, readUserMaintenanceTDEE } from '../../../src/react/lib/userTdee';
import { targetDirection, isGoalEnabled } from '../../../src/react/lib/goalPhaseModel';
import type { TargetDirection } from '../../../src/react/lib/goalPhaseModel';
import { resolveActivePhase, resolveAutoPhase } from '../../../src/react/lib/phaseResolution';
import { setPhaseOverride } from '../../../src/util/phaseOverride.js';
import { SYS } from '../../../src/engine/sys.js';
import { gotoPath } from '../../lib/nav';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { t } from '../../../src/i18n/index.js';

interface ObiectivOption {
  id: Goal;
  titleKey: string;
  subKey: string;
  Icon: typeof Sparkles;
}

const OPTIONS: readonly ObiectivOption[] = [
  { id: 'auto', titleKey: 'obiectiv.options.autoTitle', subKey: 'obiectiv.options.autoSub', Icon: Sparkles },
  { id: 'forta', titleKey: 'obiectiv.options.fortaTitle', subKey: 'obiectiv.options.fortaSub', Icon: Dumbbell },
  { id: 'masa', titleKey: 'obiectiv.options.masaTitle', subKey: 'obiectiv.options.masaSub', Icon: Flame },
  { id: 'slabire', titleKey: 'obiectiv.options.slabireTitle', subKey: 'obiectiv.options.slabireSub', Icon: TrendingDown },
  { id: 'mentenanta', titleKey: 'obiectiv.options.mentenantaTitle', subKey: 'obiectiv.options.mentenantaSub', Icon: ShieldCheck },
];

const SWITCH_NOTE_KEY: Record<Exclude<TargetDirection, 'MAINTAIN'> | 'MAINTAIN', string> = {
  LOSE: 'obiectiv.gating.switchedToAutoLose',
  GAIN: 'obiectiv.gating.switchedToAutoGain',
  MAINTAIN: 'obiectiv.gating.switchedToAutoMaintain',
};

export function ObiectivGoalCard(): React.JSX.Element {
  const { colors } = useTheme();
  const goal = useOnboardingStore((s) => s.data.goal);
  const setField = useOnboardingStore((s) => s.setField);

  const activeGoal: Goal = goal ?? 'auto';

  const targetWeightKg = useProgresStore((s) => s.targetObiectiv.weightKg);
  const currentWeightKg = getCurrentWeightKg();
  const direction = targetDirection(currentWeightKg, targetWeightKg);
  // "Auto" that means a calorie deficit right now says so (founder 2026-12-22).
  const subFor = (opt: ObiectivOption): string =>
    t(opt.id === 'auto' && resolveAutoPhase() === 'CUT' ? 'obiectiv.options.autoDeficit' : opt.subKey);
  const inAutoDeficit = activeGoal === 'auto' && resolveActivePhase() === 'CUT';

  const selectedDisabled = direction !== null && !isGoalEnabled(activeGoal, direction);
  const [switchNote, setSwitchNote] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedDisabled || direction === null) return;
    setField('goal', 'auto');
    const tdee =
      readUserMaintenanceTDEE() ??
      (typeof SYS?.estimateTDEE === 'function' ? SYS.estimateTDEE() : 2000);
    setPhaseOverride('AUTO', tdee);
    setSwitchNote(t(SWITCH_NOTE_KEY[direction]));
  }, [selectedDisabled, direction, setField]);

  function pick(g: Goal): void {
    if (g === activeGoal) return;
    if (direction !== null && !isGoalEnabled(g, direction)) return;
    setSwitchNote(null);
    const opt = OPTIONS.find((o) => o.id === g);
    const pendingLabel = opt ? t(opt.titleKey) : g;
    const pendingSub = opt ? subFor(opt) : '';
    router.push({
      pathname: gotoPath('program-change-confirm') as never,
      params: {
        pendingGoal: g,
        pendingLabel,
        pendingSub,
        returnTo: 'progres',
      },
    } as never);
  }

  return (
    <View testID="obiectiv-goal-card" style={{ marginBottom: 20 }} accessibilityLabel={t('obiectiv.goalCardAriaLabel')}>
      <Text
        className="uppercase font-semibold"
        style={{ color: colors.ink2, fontSize: 12, letterSpacing: 0.4, marginBottom: 8 }}
      >
        {t('obiectiv.goalTypeHeading')}
      </Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {OPTIONS.map((opt) => {
          const selected = activeGoal === opt.id;
          const title = t(opt.titleKey);
          const sub = subFor(opt);
          const disabled = direction !== null && !isGoalEnabled(opt.id, direction);
          const Icon = opt.Icon;
          return (
            <PressScale
              key={opt.id}
              onPress={() => pick(opt.id)}
              disabled={disabled}
              testID={`obiectiv-row-${opt.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled }}
              accessibilityLabel={t('obiectiv.optionAriaTemplate', { title, sub })}
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                paddingHorizontal: 4,
                paddingVertical: 11,
                minHeight: 78,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: selected ? colors.brick : colors.line,
                backgroundColor: selected ? withAlpha(colors.brick, 0.12) : colors.surface.glass,
                shadowColor: selected ? colors.brick : 'transparent',
                shadowOffset: { width: 0, height: 0 },
                shadowOpacity: selected ? 0.42 : 0,
                shadowRadius: selected ? 10 : 0,
                // No Android elevation on the translucent tile: its shadow showed through
                // as a dark frame inside the selected card (A13 2026-12-19).
                opacity: disabled ? 0.4 : 1,
              }}
            >
              <Icon size={19} color={selected ? colors.brick : colors.ink2} />
              <Text
                numberOfLines={2}
                className="font-semibold text-center"
                style={{ fontSize: 10.5, lineHeight: 13, color: colors.ink, textAlign: 'center' }}
              >
                {title}
                {selected && opt.id === 'auto' ? t('obiectiv.activeSuffix') : ''}
              </Text>
              {selected && (
                <Text
                  testID={`obiectiv-ales-${opt.id}`}
                  className="font-mono font-bold uppercase"
                  style={{ fontSize: 8.5, letterSpacing: 0.5, color: colors.brick }}
                >
                  {t('obiectiv.alesBadge')}
                </Text>
              )}
            </PressScale>
          );
        })}
      </View>
      {inAutoDeficit && (
        <Text testID="obiectiv-auto-deficit" style={{ fontSize: 12, marginTop: 8, paddingHorizontal: 4, lineHeight: 16, color: colors.ink2 }}>
          {t('obiectiv.options.autoDeficit')}
        </Text>
      )}
      {switchNote && (
        <Text
          testID="obiectiv-gating-note"
          accessibilityRole="text"
          style={{ fontSize: 12, marginTop: 8, paddingHorizontal: 4, lineHeight: 16, fontWeight: '500', color: colors.brick }}
        >
          {switchNote}
        </Text>
      )}
    </View>
  );
}
