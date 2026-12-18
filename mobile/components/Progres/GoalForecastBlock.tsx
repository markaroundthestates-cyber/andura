import { PulseCard } from '../pulse/PulseCard';
// ══ GOAL FORECAST BLOCK (RN port) — weight ETA + strength trajectory ═════
// RN twin of src/react/components/Progres/GoalForecastBlock.tsx. readGoalForecast
// async wire + the honest eta/off-track/reached + strength branches kept verbatim;
// markup → View/Text + CalendarClock/Dumbbell icons. Same testIDs + i18n keys.

import { useEffect, useState } from 'react';
import { CalendarClock, Dumbbell } from 'lucide-react-native';
import { View, Text } from 'react-native';
import { readGoalForecast } from '../../../src/react/lib/goalForecast';
import type { GoalForecastResult } from '../../../src/react/lib/goalForecast';
import { useNutritionStore } from '../../../src/react/stores/nutritionStore';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { useProgresStore } from '../../../src/react/stores/progresStore';
import { getCutStrengthDecline } from '../../../src/react/lib/engineWrappers';
import { useTheme } from '../../lib/theme';
import { t, getCurrentLocale } from '../../../src/i18n/index.js';

function fmtKg(n: number): string {
  const locale = getCurrentLocale() === 'ro' ? 'ro-RO' : 'en-US';
  return n.toLocaleString(locale, { maximumFractionDigits: 1, useGrouping: false });
}

function fmtEtaDate(ms: number): string {
  const locale = getCurrentLocale() === 'ro' ? 'ro-RO' : 'en-US';
  return new Date(ms).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

export function GoalForecastBlock(): React.JSX.Element | null {
  const { colors } = useTheme();
  const [forecast, setForecast] = useState<GoalForecastResult | null>(null);
  const [loaded, setLoaded] = useState(false);
  const dailyLog = useNutritionStore((s) => s.dailyLog);
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const targetWeight = useProgresStore((s) => s.targetObiectiv.weightKg);
  const [decline, setDecline] = useState<ReturnType<typeof getCutStrengthDecline>>(null);

  useEffect(() => {
    let cancelled = false;
    setDecline(getCutStrengthDecline());
    readGoalForecast(Date.now())
      .then((f) => {
        if (!cancelled) {
          setForecast(f);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setForecast(null);
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [dailyLog, sessionsHistory, targetWeight]);

  if (!loaded || forecast === null) return null;

  const { weightEta, strength } = forecast;
  const hasEta = weightEta !== null;
  const hasStrength = strength.length > 0 || decline !== null;
  if (!hasEta && !hasStrength) return null;

  return (
    <PulseCard
      tight
      testID="goal-forecast"
      style={{ padding: 16, marginBottom: 16 }}
      accessibilityLabel={t('bodyComp.goalForecast.strengthHeading')}
    >
      {hasEta && (
        <View testID="goal-forecast-eta" style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <CalendarClock size={24} color={colors.brick} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              className="uppercase font-semibold text-ink2"
              style={{ fontSize: 12, letterSpacing: 0.4, marginBottom: 4 }}
            >
              {t('bodyComp.projectionStrip.label')}
            </Text>
            {weightEta.kind === 'eta' && (
              <Text testID="goal-forecast-eta-line" className="font-semibold text-ink" style={{ fontSize: 16 }}>
                {t('bodyComp.goalForecast.etaLine', {
                  kg: fmtKg(weightEta.goalKg),
                  date: fmtEtaDate(weightEta.etaMs),
                })}
              </Text>
            )}
            {weightEta.kind === 'off-track' && (
              <Text testID="goal-forecast-offtrack" className="text-ink2" style={{ fontSize: 14 }}>
                {t('bodyComp.goalForecast.offTrack')}
              </Text>
            )}
            {weightEta.kind === 'reached' && (
              <Text testID="goal-forecast-reached" className="text-ink2" style={{ fontSize: 14 }}>
                {t('bodyComp.goalForecast.reached')}
              </Text>
            )}
          </View>
        </View>
      )}
      {hasStrength && (
        <View
          testID="goal-forecast-strength"
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 16,
            ...(hasEta
              ? {
                  marginTop: 12,
                  paddingTop: 12,
                  borderTopWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: colors.line,
                }
              : {}),
          }}
        >
          <Dumbbell size={24} color={colors.brick} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              className="uppercase font-semibold text-ink2"
              style={{ fontSize: 12, letterSpacing: 0.4, marginBottom: 4 }}
            >
              {t('bodyComp.goalForecast.strengthHeading')}
            </Text>
            {strength.map((s) => (
              <Text
                key={s.name}
                testID="goal-forecast-strength-line"
                className="font-semibold text-ink"
                style={{ fontSize: 14, lineHeight: 20 }}
              >
                {t(s.framing === 'cut-hold' ? 'bodyComp.goalForecast.strengthLineCut' : 'bodyComp.goalForecast.strengthLine', {
                  lift: s.name,
                  kg: fmtKg(s.workKg ?? s.projectedOneRm),
                  weeks: s.weeks,
                })}
              </Text>
            ))}
            {decline && (
              <Text testID="goal-forecast-strength-decline" style={{ fontSize: 12, color: colors.ink2, marginTop: 4 }}>
                {t('bodyComp.goalForecast.cutDecline', decline)}
              </Text>
            )}
          </View>
        </View>
      )}
      <Text
        testID="goal-forecast-disclaimer"
        className="text-ink3"
        style={{ fontSize: 12, marginTop: 8, fontStyle: 'italic' }}
      >
        {t('bodyComp.projectionStrip.disclaimer')}
      </Text>
    </PulseCard>
  );
}
