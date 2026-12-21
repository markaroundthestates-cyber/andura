import { ProgresCard } from './ProgresCard';
// ══ PROJECTION STRIP (RN port) — "Preconizare" forward projection ════════
// RN twin of src/react/components/Progres/ProjectionStrip.tsx. readNutrition
// Projection async wire + maintain/empty/projected branches kept verbatim;
// markup → View/Text + TrendingUp icon. Same testIDs + i18n keys.

import { useEffect, useState } from 'react';
import { TrendingUp } from 'lucide-react-native';
import { View, Text } from 'react-native';
import { readNutritionProjection, DEFAULT_HORIZON_DAYS } from '../../../src/react/lib/nutritionProjection';
import type { ProjectionResult } from '../../../src/react/lib/nutritionProjection';
import { useNutritionStore } from '../../../src/react/stores/nutritionStore';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

function fmtKg(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function horizonWeeksLabel(days: number): string {
  const weeks = Math.round(days / 7);
  return t('bodyComp.projectionStrip.weeksLabel', { n: weeks });
}

export function ProjectionStrip(): React.JSX.Element | null {
  const { colors } = useTheme();
  const [proj, setProj] = useState<ProjectionResult | null>(null);
  const [loaded, setLoaded] = useState(false);
  const dailyLog = useNutritionStore((s) => s.dailyLog);

  useEffect(() => {
    let cancelled = false;
    readNutritionProjection(Date.now(), DEFAULT_HORIZON_DAYS).then((p) => {
      if (!cancelled) {
        setProj(p);
        setLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [dailyLog]);

  if (!loaded || proj === null) return null;

  const weeks = horizonWeeksLabel(proj.horizonDays);

  if (proj.direction === 'maintain') {
    return (
      <ProgresCard
        testID="projection-strip"
        tight
        style={{ padding: 16, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}
        accessibilityLabel={t('bodyComp.projectionStrip.ariaLabel')}
      >
        <TrendingUp size={24} color={colors.brick} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            className="uppercase"
            style={{ fontFamily: 'Manrope-SemiBold', fontSize: 12, letterSpacing: 0.4, marginBottom: 4, color: colors.ink2 }}
          >
            {t('bodyComp.projectionStrip.label')}
          </Text>
          <Text testID="projection-maintain" style={{ fontFamily: 'Manrope-SemiBold', fontSize: 16, color: colors.ink }}>
            {t('bodyComp.projectionStrip.maintain', { kg: fmtKg(proj.projectedWeightKg) })}
          </Text>
        </View>
      </ProgresCard>
    );
  }

  return (
    <ProgresCard
      testID="projection-strip"
      tight
      style={{ padding: 16, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}
      accessibilityLabel={t('bodyComp.projectionStrip.ariaLabel')}
    >
      <TrendingUp size={24} color={colors.brick} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          className="uppercase"
          style={{ fontFamily: 'Manrope-SemiBold', fontSize: 12, letterSpacing: 0.4, marginBottom: 4, color: colors.ink2 }}
        >
          {t('bodyComp.projectionStrip.label')}
        </Text>
        <Text testID="projection-line" style={{ fontFamily: 'Manrope-SemiBold', fontSize: 16, lineHeight: 22, color: colors.ink }}>
          {t('bodyComp.projectionStrip.projectedLine', { weeks })}{' '}
          <Text style={{ fontFamily: 'SpaceMono-Bold', fontSize: 15, color: colors.ink }}>
            ~{t('bodyComp.projectionStrip.weightSuffix', { kg: fmtKg(proj.projectedWeightKg) })}
          </Text>
          {proj.projectedBfPct !== null && (
            <Text style={{ fontFamily: 'SpaceMono-Bold', fontSize: 15, color: colors.ink }}>
              {' '}
              {t('bodyComp.projectionStrip.projectedBfSuffix', { pct: fmtKg(proj.projectedBfPct) })}
            </Text>
          )}
          .
        </Text>
        <Text testID="projection-disclaimer" style={{ fontFamily: 'Manrope', fontSize: 12, marginTop: 3, fontStyle: 'italic', color: colors.ink3 }}>
          {t('bodyComp.projectionStrip.disclaimer')}
        </Text>
      </View>
    </ProgresCard>
  );
}
