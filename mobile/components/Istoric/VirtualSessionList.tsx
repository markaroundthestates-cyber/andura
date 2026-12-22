// ══ VIRTUAL SESSION LIST (RN port) — Istoric perf windowing ══════════════
// RN twin of src/react/components/Istoric/VirtualSessionList.tsx. The web hand-
// rolled window-scroll virtualization (spacer-based) because the page scrolled
// on `window`; RN gets native row recycling for free via FlatList, so the
// manual spacer/range math is dropped in favor of FlatList's own
// virtualization. Visible behavior is identical: reverse-chrono order, drill-
// down nav by session ts (PWA /app/istoric/<ts>: an array index pointed at a
// different session once a sync reordered the history), and per-row content (Pulse card: display title +
// PR trophy when any set isPR + rating chip derived via deriveSessionRating +
// date eyebrow + numeric meta row). Rating + PR are DERIVED from the breakdown
// (never fabricated) — legacy sessions with no breakdown show no chip/trophy.
//
// testIDs preserved: istoric-list (the FlatList), istoric-session-N (row),
// istoric-session-N-pr (trophy). The web pad-top/pad-bottom spacers are gone
// (FlatList handles offscreen virtualization), so those two testIDs no longer
// exist — they were implementation detail of the spacer approach, not content.

import { useState } from 'react';
import { sessionDisplayTitle } from '../../../src/react/lib/sessionTitle';
import { ClassItem } from '../Antrenor/AerobicCoach';
import type { AerobicSession } from '../../../src/react/stores/aerobicStore';
import { sessionShortTitle } from '../../lib/sessionShortTitle';
import { useSignature } from '../signature';
import { Card } from '../cont/fields';
import { FlatList, View, Text } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { Trophy, ChevronDown, ChevronRight } from 'lucide-react-native';
import { Pill } from '../pulse/Pill';
import { PressScale } from '../Press';
import { deriveSessionRating } from '../../../src/react/lib/sessionRating';
import type { SessionRating } from '../../../src/react/lib/sessionRating';
import { formatKg } from '../../../src/react/lib/format';
import { ratingHue, useTheme, type ThemeColors } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

export interface SessionRow {
  title: string;
  meta: string;
  ts: number;
  sets?: number;
  durationMin?: number;
  volumeKg?: number;
  exercises?: Array<{ sets: Array<{ rating: SessionRating; isPR?: boolean }> }>;
  /** A logged class (classRows): the row edits and deletes it in place. */
  aerobic?: AerobicSession;
}

// Two classes logged later for the same day share the noon ts.
const rowId = (s: SessionRow): number => s.aerobic?.ts ?? s.ts;

interface VirtualSessionListProps {
  sorted: SessionRow[];
  formatDate: (ts: number) => string;
  /** Called with the session ts — the detail route key. */
  onSelect: (ts: number) => void;
}

// Rating → i18n label + Pulse color (reuses istoric.ratingsStrip.{easy,right,hard}).
function ratingChip(rating: SessionRating, colors: ThemeColors): { label: string; color: string } {
  if (rating === 'usor') return { label: t('istoric.ratingsStrip.easy'), color: ratingHue(colors, 'volt').ink };
  if (rating === 'greu') return { label: t('istoric.ratingsStrip.hard'), color: ratingHue(colors, 'ember').ink };
  return { label: t('istoric.ratingsStrip.right'), color: ratingHue(colors, 'aqua').ink };
}

function sessionHasPR(session: SessionRow): boolean {
  return (session.exercises ?? []).some((ex) => ex.sets.some((s) => s.isPR === true));
}

function SessionCard({
  session,
  idx,
  open,
  onToggle,
  formatDate,
  onSelect,
}: {
  session: SessionRow;
  idx: number;
  open: boolean;
  onToggle: () => void;
  formatDate: (ts: number) => string;
  onSelect: (ts: number) => void;
}) {
  const { colors } = useTheme();
  const signed = useSignature().shape !== 'plain';
  const rating = deriveSessionRating(session as Parameters<typeof deriveSessionRating>[0]);
  const chip = session.aerobic
    ? { label: t('istoric.landing.classChip'), color: colors.accent.violet }
    : rating ? ratingChip(rating, colors) : null;
  const hasPR = sessionHasPR(session);
  const hasNumeric =
    session.durationMin !== undefined ||
    session.sets !== undefined ||
    session.volumeKg !== undefined;

  // Stagger only the first window of rows so deep lists don't ripple forever
  // (and offscreen FlatList rows still animate cleanly as they mount).
  const enterDelay = idx < 8 ? idx * 55 : 0;

  return (
    <Animated.View entering={FadeInUp.duration(380).delay(enterDelay)}>
      <Card tight>
        <PressScale
          testID={`istoric-session-${idx}`}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={onToggle}
          style={{ padding: 16 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text
                  numberOfLines={1}
                  className="font-display"
                  style={{ fontSize: 15.5, fontWeight: '600', color: colors.ink, flexShrink: 1 }}
                >
                  {session.aerobic ? session.title : signed ? sessionShortTitle(session) : sessionDisplayTitle(session)}
                </Text>
                {hasPR && (
                  <View
                    testID={`istoric-session-${idx}-pr`}
                    accessibilityLabel={t('istoric.landing.prBadgeAria')}
                  >
                    <Trophy size={15} color={colors.emberInk} />
                  </View>
                )}
              </View>
              <Text className="font-mono" style={{ fontSize: 11, color: colors.ink3, marginTop: 2 }}>
                {formatDate(session.ts)}
              </Text>
            </View>
            {chip && <Pill color={chip.color}>{chip.label}</Pill>}
            <ChevronDown size={20} color={colors.ink2} strokeWidth={1.6} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
          </View>
        </PressScale>
        {open && session.aerobic && (
          <View testID={`istoric-session-${idx}-detail`} style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
            <ClassItem session={session.aerobic} />
          </View>
        )}
        {open && !session.aerobic && (
          <View testID={`istoric-session-${idx}-detail`} style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
            {hasNumeric ? (
              <View style={{ flexDirection: 'row', gap: 16 }}>
                {session.durationMin !== undefined && (
                  <Text style={{ fontSize: 12, color: colors.ink2 }}>
                    <Text className="font-mono" style={{ color: colors.ink, fontWeight: '700' }}>{session.durationMin}</Text>
                    {' '}{t('istoric.landing.cardMinutes')}
                  </Text>
                )}
                {session.sets !== undefined && (
                  <Text style={{ fontSize: 12, color: colors.ink2 }}>
                    <Text className="font-mono" style={{ color: colors.ink, fontWeight: '700' }}>{session.sets}</Text>
                    {' '}{t('istoric.landing.cardSets')}
                  </Text>
                )}
                {session.volumeKg !== undefined && (
                  <Text style={{ fontSize: 12, color: colors.ink2 }}>
                    <Text className="font-mono" style={{ color: colors.ink, fontWeight: '700' }}>{formatKg(session.volumeKg)}</Text>
                    {' '}{t('istoric.landing.cardKg')}
                  </Text>
                )}
              </View>
            ) : (
              <Text style={{ fontSize: 14, color: colors.ink2, marginTop: 8 }}>{session.meta}</Text>
            )}
            <PressScale testID={`istoric-session-${idx}-details`} accessibilityRole="button" hitSlop={{ top: 14, bottom: 14 }} onPress={() => onSelect(session.ts)}
              style={{ flexDirection: 'row', gap: 4, marginTop: 12, alignItems: 'center' }}>
              <Text style={{ color: colors.brickDark, fontFamily: 'Manrope-SemiBold' }}>{t('istoric.landing.seeDetails')}</Text>
              <ChevronRight size={16} color={colors.brickDark} />
            </PressScale>
          </View>
        )}
      </Card>
    </Animated.View>
  );
}

export function VirtualSessionList({
  sorted,
  formatDate,
  onSelect,
}: VirtualSessionListProps) {
  const [openSession, setOpenSession] = useState<number | null>(null);
  return (
    <FlatList
      testID="istoric-list"
      data={sorted}
      scrollEnabled={false}
      keyExtractor={(session, idx) => `${rowId(session)}-${idx}`}
      ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
      accessibilityLabel={t('istoric.virtualList.ariaLabel')}
      renderItem={({ item, index }) => {
        return (
          <SessionCard
            open={openSession === rowId(item)}
            onToggle={() => setOpenSession((prev) => prev === rowId(item) ? null : rowId(item))}
            session={item}
            idx={index}
            formatDate={formatDate}
            onSelect={onSelect}
          />
        );
      }}
    />
  );
}
