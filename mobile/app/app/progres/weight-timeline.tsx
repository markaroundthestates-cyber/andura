// ══ WEIGHT TIMELINE (RN port) — '/app/progres/weight-timeline' ══════════
// RN twin of src/react/routes/screens/progres/WeightTimeline.tsx. Range filter
// (30/60/90/all) + KPI delta + chart point builder are kept verbatim; markup →
// SubHeader + ScrollView + Pressable range tabs + a react-native-svg chart
// (gridlines + gradient area + glow line + dots). Same testIDs + i18n keys.
//
// FIDELITY FLAG: the web polyline carried a drop-shadow glow filter (no RN SVG
// drop-shadow); approximated with a wider faint under-line in the same aqua.

import { useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import Svg, { Path, Polyline, Circle, Line, Defs, LinearGradient, Stop } from 'react-native-svg';
import { List, ChevronRight } from 'lucide-react-native';
import { useProgresStore } from '../../../../src/react/stores/progresStore';
import { todDate } from '../../../../src/db.js';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { Kicker } from '../../../components/pulse/Kicker';
import { ProgresCard } from '../../../components/Progres/ProgresCard';
import { SIGNATURE_METRICS, SignatureSegmented, useSignature } from '../../../components/signature';
import { PressScale } from '../../../components/Press';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

// The chart card: the Signature card with a skin, the plain panel (on the parent) without.
function ChartFrame({ signed, children }: { signed: boolean; children: React.ReactNode }): React.JSX.Element {
  if (!signed) return <>{children}</>;
  return <ProgresCard style={{ padding: 16 }}>{children}</ProgresCard>;
}

type RangeKey = '30' | '60' | '90' | 'all';

interface RangeTab {
  key: RangeKey;
  days: number | null;
}

const RANGES: readonly RangeTab[] = [
  { key: '30', days: 30 },
  { key: '60', days: 60 },
  { key: '90', days: 90 },
  { key: 'all', days: null },
];

const MS_PER_DAY = 86_400_000;

interface ChartPoint {
  x: number;
  y: number;
  date: string;
  kg: number;
}

function buildChart(
  entries: ReadonlyArray<{ kg: number; date: string; ts: number }>,
  width: number,
  height: number,
  padding: number,
): { points: ChartPoint[]; polyline: string } {
  if (entries.length === 0) return { points: [], polyline: '' };
  // Chronological by entry `date` with `ts` tiebreaker (PWA): a back-dated
  // weigh-in has the newest ts but an older date, so ts-order inverted the trend.
  const ascending = [...entries].sort((a, b) => {
    const dateCmp = (a.date ?? '').localeCompare(b.date ?? '');
    if (dateCmp !== 0) return dateCmp;
    return (a.ts ?? 0) - (b.ts ?? 0);
  });
  const minKg = Math.min(...ascending.map((e) => e.kg));
  const maxKg = Math.max(...ascending.map((e) => e.kg));
  const range = maxKg - minKg || 1;
  const innerW = width - padding * 2;
  const innerH = height - padding * 2;
  const points: ChartPoint[] = ascending.map((e, i) => {
    const xRatio = ascending.length === 1 ? 0.5 : i / (ascending.length - 1);
    const yRatio = (e.kg - minKg) / range;
    return {
      x: padding + xRatio * innerW,
      y: padding + (1 - yRatio) * innerH,
      date: e.date,
      kg: e.kg,
    };
  });
  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return { points, polyline };
}

export default function WeightTimeline(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  // Line, area and dots of the chart; the accent with a Signature skin.
  const lineInk = signed ? sig.accent : colors.accent.aqua;
  const weightLog = useProgresStore((s) => s.weightLog);
  const [range, setRange] = useState<RangeKey>('30');
  // Measured chart width: Svg width="100%" does not track its parent on Android.
  const [chartBoxW, setChartBoxW] = useState(0);

  const filtered = useMemo(() => {
    const tab = RANGES.find((r) => r.key === range);
    if (!tab || tab.days === null) return weightLog;
    // Cut on entry `date` (local YYYY-MM-DD), not `ts` — PWA parity.
    const cutoffDate = todDate(new Date(Date.now() - tab.days * MS_PER_DAY));
    return weightLog.filter((e) => e.date >= cutoffDate);
  }, [weightLog, range]);

  // Newest-first by `date` with `ts` tiebreaker (PWA) → KPI + delta read the latest by date.
  const sortedDesc = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        const dateCmp = (b.date ?? '').localeCompare(a.date ?? '');
        if (dateCmp !== 0) return dateCmp;
        return (b.ts ?? 0) - (a.ts ?? 0);
      }),
    [filtered],
  );

  const latest = sortedDesc[0];
  const earliest = sortedDesc[sortedDesc.length - 1];
  const delta =
    latest !== undefined && earliest !== undefined && latest !== earliest
      ? Math.round((latest.kg - earliest.kg) * 10) / 10 + 0 // rounded first: no "+0.0" / "-0.0" (audit 12-21)
      : null;

  const chartW = 320;
  const chartH = 140;
  const chart = useMemo(() => buildChart(filtered, chartW, chartH, 10), [filtered]);

  const rangeLabel =
    range === 'all'
      ? t('progres.weightTimeline.rangeLabelAll')
      : t('progres.weightTimeline.rangeLabelDays', { n: range });

  const areaPath =
    chart.points.length > 1
      ? chart.points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
        ` L${chart.points[chart.points.length - 1]!.x.toFixed(1)} ${chartH}` +
        ` L${chart.points[0]!.x.toFixed(1)} ${chartH} Z`
      : '';

  return (
    <View testID="weight-timeline" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader
        title={t('progres.weightTimeline.title')}
        onBack={() => goto('progres')}
        testIdBack="weight-timeline-back"
      />

      <ScrollView contentContainerStyle={{ padding: signed ? SIGNATURE_METRICS.gutter : 20 }}>
        {/* Range segment — Pulse pill group, active fills with accent (NativeWind-safe plain style). */}
        <Animated.View
          entering={FadeInUp.duration(420)}
          testID="weight-timeline-range-tabs"
          accessibilityRole={signed ? undefined : 'tablist'}
          style={signed ? { marginBottom: 16 } : {
            flexDirection: 'row',
            gap: 4,
            padding: 4,
            borderRadius: 999,
            marginBottom: 16,
            backgroundColor: colors.surface.panel,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          {signed ? (
            <SignatureSegmented
              accessibilityLabel={rangeLabel}
              value={range}
              onChange={setRange}
              options={RANGES.map((r) => ({ key: r.key, label: t(`progres.weightTimeline.ranges.${r.key}`), testID: `weight-timeline-range-${r.key}` }))}
            />
          ) : RANGES.map((r) => {
            const active = range === r.key;
            return (
              <PressScale
                key={r.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                testID={`weight-timeline-range-${r.key}`}
                hitSlop={{ top: 8, bottom: 8 }}
                onPress={() => setRange(r.key)}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  borderRadius: 999,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: active ? colors.brick : 'transparent',
                }}
              >
                <Text
                  className="font-mono font-semibold"
                  style={{ fontSize: 12, color: active ? colors.onBrick : colors.ink2 }}
                >
                  {t(`progres.weightTimeline.ranges.${r.key}`)}
                </Text>
              </PressScale>
            );
          })}
        </Animated.View>

        {/* KPI card — hero current weight. */}
        <Animated.View entering={FadeInUp.duration(440).delay(80)}>
          <ProgresCard seal testID="weight-timeline-kpi" style={{ padding: 16, marginBottom: 16 }}>
            <Kicker color={signed ? sig.accent : colors.aquaInk}>{t('progres.weightTimeline.kpiHeading')}</Kicker>
            {latest === undefined ? (
              <Text testID="weight-timeline-kpi-empty" style={{ fontSize: 14, marginTop: 8, color: colors.ink2 }}>
                {t('progres.weightTimeline.kpiEmpty')}
              </Text>
            ) : (
              <>
                <Text testID="weight-timeline-kpi-value" className="font-display font-bold" style={{ fontSize: 36, marginTop: 6, color: colors.ink }}>
                  {latest.kg.toFixed(1)} <Text style={{ fontSize: 16, fontWeight: '400', color: colors.ink2 }}>kg</Text>
                </Text>
                {delta !== null && (
                  <Text testID="weight-timeline-kpi-delta" className="font-mono" style={{ fontSize: 12, marginTop: 8 }}>
                    <Text style={{ color: delta < 0 ? colors.brick : colors.ink2 }}>
                      {delta > 0 ? '+' : ''}
                      {delta.toFixed(1)} kg
                    </Text>
                    <Text style={{ color: colors.ink2 }}> / {rangeLabel}</Text>
                  </Text>
                )}
            </>
          )}
          </ProgresCard>
        </Animated.View>

        {/* Trend chart — Pulse aqua line + gradient fill. */}
        <Animated.View entering={FadeInUp.duration(440).delay(160)} testID="weight-timeline-chart-card" style={signed ? { marginBottom: 16 } : { borderRadius: 22, padding: 16, marginBottom: 16, backgroundColor: colors.surface.panel, borderWidth: 1, borderColor: colors.line }}>
          <ChartFrame signed={signed}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text className="font-display font-bold" style={{ color: colors.ink, fontSize: 14 }}>
              {t('progres.weightTimeline.trendHeading')}
            </Text>
            <Kicker color={signed ? sig.accent : colors.aquaInk}>{rangeLabel}</Kicker>
            <Text testID="weight-timeline-range-label" style={{ width: 0, height: 0, opacity: 0 }}>
              {rangeLabel}
            </Text>
          </View>
          {filtered.length === 0 ? (
            <Text testID="weight-timeline-chart-empty" style={{ color: colors.ink2, fontSize: 14, textAlign: 'center', paddingVertical: 32 }}>
              {t('progres.weightTimeline.chartEmpty')}
            </Text>
          ) : (
            <View onLayout={(e) => setChartBoxW(Math.round(e.nativeEvent.layout.width))}>
            <Svg
              width={chartBoxW > 0 ? chartBoxW : chartW}
              height={chartBoxW > 0 ? Math.round((chartBoxW * chartH) / chartW) : chartH}
              viewBox={`0 0 ${chartW} ${chartH}`}
              testID="weight-timeline-chart-svg"
              accessibilityRole="image"
              accessibilityLabel={t('progres.weightTimeline.chartAriaLabel')}
            >
              <Defs>
                <LinearGradient id="weight-timeline-area" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={lineInk} stopOpacity={0.26} />
                  <Stop offset="100%" stopColor={lineInk} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Line x1="0" y1={chartH / 4} x2={chartW} y2={chartH / 4} stroke={colors.line} strokeWidth={1} />
              <Line x1="0" y1={chartH / 2} x2={chartW} y2={chartH / 2} stroke={colors.line} strokeWidth={1} />
              <Line x1="0" y1={(3 * chartH) / 4} x2={chartW} y2={(3 * chartH) / 4} stroke={colors.line} strokeWidth={1} />
              {areaPath !== '' && <Path d={areaPath} fill="url(#weight-timeline-area)" />}
              {chart.points.length > 1 && (
                <>
                  {/* Glow under-line (no RN SVG drop-shadow). */}
                  <Polyline
                    fill="none"
                    stroke={withAlpha(lineInk, 0.4)}
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chart.polyline}
                  />
                  <Polyline
                    fill="none"
                    stroke={lineInk}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chart.polyline}
                  />
                </>
              )}
              {chart.points.map((p, idx) => {
                const isLast = idx === chart.points.length - 1;
                return (
                  <Circle
                    key={`${p.date}-${idx}`}
                    cx={p.x}
                    cy={p.y}
                    r={isLast ? 5.5 : 4}
                    fill={lineInk}
                    stroke={isLast ? colors.paper : undefined}
                    strokeWidth={isLast ? 2 : undefined}
                    testID={`weight-timeline-chart-dot-${idx}`}
                  />
                );
              })}
            </Svg>
            </View>
          )}
          </ChartFrame>
        </Animated.View>

        {/* Loguri recente CTA (NativeWind-safe plain style so arrow stays inline on right). */}
        <PressScale
          onPress={() => goto('weight-log-list')}
          testID="weight-timeline-logs-cta"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 16,
            minHeight: SIGNATURE_METRICS.minTouch,
            borderRadius: signed ? Math.min(sig.radius, 22) : 22,
            backgroundColor: signed ? sig.surface : colors.surface.panel,
            borderWidth: 1,
            borderColor: signed ? sig.edge : colors.line,
          }}
        >
          <List size={20} color={signed ? sig.accent : colors.ink2} />
          <Text className="font-semibold" style={{ flex: 1, fontSize: 14, color: colors.ink }}>
            {t('progres.weightTimeline.logsCta')}
          </Text>
          <Text className="font-mono" style={{ fontSize: 12, marginRight: 4, color: colors.ink2 }}>
            {t(
              weightLog.length === 1
                ? 'progres.weightTimeline.entries_one'
                : 'progres.weightTimeline.entries_other',
              { n: weightLog.length },
            )}
          </Text>
          <ChevronRight size={20} color={colors.ink2} strokeWidth={1.6} />
        </PressScale>
      </ScrollView>
    </View>
  );
}
