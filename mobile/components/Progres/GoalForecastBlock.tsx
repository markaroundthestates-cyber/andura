import { ProgresCard } from './ProgresCard';
// ══ GOAL FORECAST BLOCK (RN port) — weight ETA + strength trajectory ═════
// RN twin of src/react/components/Progres/GoalForecastBlock.tsx. readGoalForecast
// async wire + the honest eta/off-track/reached + strength branches kept verbatim;
// markup → View/Text + CalendarClock/Dumbbell icons. Same testIDs + i18n keys.

import { useEffect, useState } from 'react';
import { CalendarClock, Dumbbell } from 'lucide-react-native';
import { View, Text } from 'react-native';
import Svg, { Line } from 'react-native-svg';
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

export function GoalForecastBlock({ section }: { section?: 'body' | 'strength' } = {}): React.JSX.Element | null {
  const { colors } = useTheme();
  const [forecast, setForecast] = useState<GoalForecastResult | null>(null);
  const [loaded, setLoaded] = useState(false);
  const dailyLog = useNutritionStore((s) => s.dailyLog);
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const targetWeight = useProgresStore((s) => s.targetObiectiv.weightKg);
  const [decline, setDecline] = useState<ReturnType<typeof getCutStrengthDecline>>(null);
  // Measured divider width: Svg width="100%" does not track its parent on Android.
  const [dividerW, setDividerW] = useState(0);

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
  const hasEta = section !== 'strength' && weightEta !== null;
  const hasStrength = section !== 'body' && (strength.length > 0 || decline !== null);
  if (!hasEta && !hasStrength) return null;

  return (
    <ProgresCard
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
              className="uppercase"
              style={{ fontFamily: 'Manrope-SemiBold', fontSize: 12, letterSpacing: 0.4, marginBottom: 4, color: colors.ink2 }}
            >
              {t('bodyComp.projectionStrip.label')}
            </Text>
            {weightEta.kind === 'eta' && (
              <Text testID="goal-forecast-eta-line" style={{ fontFamily: 'Manrope-SemiBold', fontSize: 16, color: colors.ink }}>
                {t('bodyComp.goalForecast.etaLine', {
                  kg: fmtKg(weightEta.goalKg),
                  date: fmtEtaDate(weightEta.etaMs),
                })}
              </Text>
            )}
            {weightEta.kind === 'off-track' && (
              <Text testID="goal-forecast-offtrack" style={{ fontFamily: 'Manrope', fontSize: 14, color: colors.ink2 }}>
                {t('bodyComp.goalForecast.offTrack')}
              </Text>
            )}
            {weightEta.kind === 'reached' && (
              <Text testID="goal-forecast-reached" style={{ fontFamily: 'Manrope', fontSize: 14, color: colors.ink2 }}>
                {t('bodyComp.goalForecast.reached')}
              </Text>
            )}
          </View>
        </View>
      )}
      {hasEta && hasStrength && (
        <View
          style={{ marginVertical: 12, height: 1 }}
          pointerEvents="none"
          onLayout={(e) => setDividerW(Math.round(e.nativeEvent.layout.width))}
        >
          {dividerW > 0 && (
            <Svg height={1} width={dividerW}>
              <Line x1="0" y1="0.5" x2={dividerW} y2="0.5" stroke={colors.line} strokeWidth="1" strokeDasharray="4,4" />
            </Svg>
          )}
        </View>
      )}
      {hasStrength && (
        <View
          testID="goal-forecast-strength"
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 16,
          }}
        >
          <Dumbbell size={24} color={colors.brick} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              className="uppercase"
              style={{ fontFamily: 'Manrope-SemiBold', fontSize: 12, letterSpacing: 0.4, marginBottom: 4, color: colors.ink2 }}
            >
              {t('bodyComp.goalForecast.strengthHeading')}
            </Text>
            {section === 'strength' && strength.some(s => s.framing === 'cut-hold') && (
              <Text style={{ color: colors.ink2, marginBottom: 8 }}>
                {getCurrentLocale() === 'ro' ? 'Deficit: mentine greutatile de lucru' : 'Cut: maintain working weights'}
              </Text>
            )}
            {strength.map((s) => section === 'strength' && s.framing === 'cut-hold' ? (
              <View key={s.name} testID="goal-forecast-strength-line" style={{ flexDirection: 'row', gap: 8, paddingVertical: 6 }}>
                <Text style={{ flex: 1, color: colors.ink }}>{s.name}</Text>
                <Text style={{ fontFamily: 'Manrope-Bold', color: colors.ink }}>~{fmtKg(s.workKg ?? s.projectedOneRm)} kg</Text>
              </View>
            ) : (
              <Text
                key={s.name}
                testID="goal-forecast-strength-line"
                style={{ fontFamily: 'Manrope-SemiBold', fontSize: 14, lineHeight: 20, color: colors.ink }}
              >
                {t(s.framing === 'cut-hold' ? 'bodyComp.goalForecast.strengthLineCut' : 'bodyComp.goalForecast.strengthLine', {
                  lift: s.name,
                  kg: fmtKg(s.workKg ?? s.projectedOneRm),
                  weeks: s.weeks,
                })}
              </Text>
            ))}
            {decline && (
              <Text testID="goal-forecast-strength-decline" style={{ fontFamily: 'Manrope', fontSize: 12, color: colors.ink2, marginTop: 4 }}>
                {t('bodyComp.goalForecast.cutDecline', decline)}
              </Text>
            )}
          </View>
        </View>
      )}
      <Text
        testID="goal-forecast-disclaimer"
        style={{ fontFamily: 'Manrope', fontSize: 12, marginTop: 8, fontStyle: 'italic', color: colors.ink3 }}
      >
        {t('bodyComp.projectionStrip.disclaimer')}
      </Text>
    </ProgresCard>
  );
}
