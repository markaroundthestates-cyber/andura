// ══ ISTORIC DETAIL (RN port) — session detail by id ════════════════════════
// RN twin of src/react/routes/screens/istoric/IstoricDetail.tsx. Dynamic route
// `/app/istoric/<sessionId>` where sessionId is the ORIGINAL index into
// sessionsHistory (the list passes originalIdx). Renders: session header (date +
// title + meta) + sets/duration/volume stat trio + per-exercise breakdown table
// (when persisted) or a legacy fallback line + a two-tap inline delete confirm.
// Store reads/writes (useWorkoutStore / deleteSession) + pluralRo are imported
// UNCHANGED from the web lib. Param read via expo-router useLocalSearchParams
// (web used useParams). testIDs preserved 1:1.
//
// §F-istoric-08 — Romanian no-diacritics weekday/month via the i18n bundle,
// cross-screen consistency with the Istoric list.

import { Fragment, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View, Text, Pressable, TextInput } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, History, Trash2, Pencil, Check, X, Timer, Activity, type LucideIcon } from 'lucide-react-native';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { pluralRo } from '../../../../src/react/lib/pluralRo';
import { sessionDisplayTitle } from '../../../../src/react/lib/sessionTitle';
import { Eyebrow } from '../../../components/Istoric/Eyebrow';
import { DisplayTitle, displayTitleStyle, SIGNATURE_FONTS, SectionLabel, useSignature } from '../../../components/signature';
import { Card } from '../../../components/cont/fields';
import { DeleteSetControl } from '../../../components/DeleteSetControl';
import { SendToFriendsButtons } from '../../../components/SendToFriendsButtons';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { sanitizeNum } from '../../../../src/react/components/ui/NumberField';
import { readSetEdit } from '../../../../src/react/lib/setEdit';
import { savedLiftName } from '../../../../src/react/lib/exerciseDisplay';
import { isEnabled } from '../../../../src/util/featureFlags.js';
import { isAssisted } from '../../../../src/engine/dp/assistedLift.js';
import { t, getCurrentLocale } from '../../../../src/i18n/index.js';

// Per-type PR badge (dp_rep_volume_pr_v1) — "Reps record" / "Volum record" (PWA).
function prBadgeLabel(prType?: 'weight' | 'reps' | 'volume'): string {
  if (isEnabled('dp_rep_volume_pr_v1') && prType) {
    return ` ${t(`istoric.detail.prBadge.${prType}`)}`;
  }
  return ' PR';
}

function formatDate(ts: number): string {
  if (!Number.isFinite(ts)) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const weekday = t(`weekdays.relativeShort.${d.getDay()}`);
  const day = d.getDate();
  const month = t(`months.short.${d.getMonth()}`);
  return `${weekday} · ${day} ${month}`;
}

function formatSetsLabel(n: number): string {
  if (getCurrentLocale() === 'ro') return pluralRo(n, 'set', 'seturi');
  return n === 1
    ? t('istoric.detail.exerciseSets_one', { n })
    : t('istoric.detail.exerciseSets_other', { n });
}

function ratingLabel(rating: string): string {
  if (rating === 'usor' || rating === 'potrivit' || rating === 'greu') {
    return t(`istoric.detail.ratingLabels.${rating}`);
  }
  return rating;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

// RO thousands separator (space) — mirror PostSummary formatKg.
function formatKg(kg: number): string {
  return kg.toLocaleString('ro-RO').replace(/\./g, ' ').replace(/,/g, '.');
}

export default function IstoricDetail() {
  const { colors } = useTheme();
  const shape = useSignature().shape;
  const skinned = shape !== 'plain';
  const gym = shape === 'gym';
  const { sessionId, from } = useLocalSearchParams<{ sessionId: string; from?: string }>();
  // Opened from Coach's "View summary": back returns to Coach, not to History.
  const backTo = from === 'antrenor' ? '/app/antrenor' : '/app/istoric';
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const deleteSession = useWorkoutStore((s) => s.deleteSession);
  const editHistorySet = useWorkoutStore((s) => s.editHistorySet);
  const deleteHistorySet = useWorkoutStore((s) => s.deleteHistorySet);

  const [confirmDelete, setConfirmDelete] = useState(false);
  // The confirm opens at the very bottom, under the tab bar: scroll it into view once
  // it has been laid out (founder test 2026-12-19, Keep/Delete half hidden).
  const scrollRef = useRef<ScrollView>(null);
  const revealConfirm = useRef(false);
  const [editing, setEditing] = useState<{ exerciseId: string; setIdx: number } | null>(null);
  const [editKg, setEditKg] = useState<string>('');
  const [editReps, setEditReps] = useState<string>('');
  const [editRating, setEditRating] = useState<string>('');
  const [editError, setEditError] = useState<string | null>(null);

  const paramNum = sessionId !== undefined ? Number(sessionId) : -1;
  // Support both timestamp deep-links (/app/istoric/1797336000000, PWA 1:1) and
  // array index links (originalIdx from VirtualSessionList + RN unit tests).
  const session = Number.isFinite(paramNum)
    ? sessionsHistory.find((s) => s.ts === paramNum) ??
      (paramNum >= 0 && paramNum < sessionsHistory.length ? sessionsHistory[paramNum] : null)
    : null;

  function startEdit(exerciseId: string, setIdx: number, kg: number, reps: number, rating: string): void {
    setEditing({ exerciseId, setIdx });
    setEditKg(String(kg));
    setEditReps(String(reps));
    setEditRating(rating);
    setEditError(null);
  }

  function saveEdit(sessionTs: number): void {
    if (!editing) return;
    const ex = session?.exercises?.find((e) => e.exerciseId === editing.exerciseId);
    const logged = ex?.sets[editing.setIdx];
    if (!ex || !logged) return;
    const edit = readSetEdit(editKg, editReps, { exercise: ex.engineName ?? ex.exerciseName, loggedKg: logged.kg, loggedReps: logged.reps }, editError);
    if (edit.error !== undefined) {
      setEditError(edit.error);
      return;
    }
    const rating = editRating === 'usor' || editRating === 'potrivit' || editRating === 'greu' ? editRating : undefined;
    editHistorySet(sessionTs, editing.exerciseId, editing.setIdx, { ...edit, ...(rating ? { rating } : {}) });
    setEditing(null);
  }

  function handleBack(): void {
    router.replace(backTo);
  }

  // The only set left: deleting it deletes the session.
  const onlySet = session?.exercises?.reduce((n, e) => n + e.sets.length, 0) === 1;

  function handleDeleteSet(exerciseId: string, setIdx: number): void {
    if (session) deleteHistorySet(session.ts, exerciseId, setIdx);
    setEditing(null);
    if (onlySet) handleBack();
  }

  function handleDelete(): void {
    if (session) deleteSession(session.ts);
    router.replace(backTo);
  }

  if (!session) {
    return (
      <View
        testID="istoric-detail-missing"
        style={{ flex: 1, backgroundColor: colors.paper, padding: 24, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 16, color: colors.ink2, marginBottom: 16, textAlign: 'center' }}>
          {t('istoric.detail.missing')}
        </Text>
        <Pressable
          testID="istoric-detail-back-missing"
          accessibilityRole="button"
          hitSlop={6}
          onPress={handleBack}
          style={{ paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.brick, borderRadius: 14 }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onBrick }}>
            {t('istoric.detail.backToHistory')}
          </Text>
        </Pressable>
      </View>
    );
  }

  const hasStats =
    session.sets !== undefined || session.durationMin !== undefined || session.volumeKg !== undefined;
  const prSet = skinned ? heaviestRecord(session.exercises) : null;

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      ref={scrollRef}
      onContentSizeChange={() => {
        if (!revealConfirm.current) return;
        revealConfirm.current = false;
        scrollRef.current?.scrollToEnd({ animated: true });
      }}
      testID="istoric-detail"
      style={{ flex: 1, backgroundColor: 'transparent' }}
      contentContainerStyle={{ padding: 24 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <Pressable
          testID="istoric-detail-back"
          accessibilityRole="button"
          accessibilityLabel={t('istoric.detail.backAria')}
          hitSlop={6}
          onPress={handleBack}
          style={{ padding: 8, marginLeft: -8 }}
        >
          <ArrowLeft size={20} color={gym ? colors.ink : colors.ink2} />
        </Pressable>
        <Text className={gym ? undefined : 'font-display'} style={gym ? [displayTitleStyle('name', 'condensed', colors.ink), { flexShrink: 1, fontSize: 25, lineHeight: 38 }] : { fontSize: 24, fontWeight: '700', color: colors.ink, flexShrink: 1 }}>
          {sessionDisplayTitle(session)}
        </Text>
      </View>

      <Animated.View entering={FadeInUp.duration(440)}>
      <Card seal style={{ padding: 16, marginBottom: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <History size={16} color={colors.aquaInk} />
          <Eyebrow color={colors.aquaInk}>{t('istoric.detail.sessionKicker')}</Eyebrow>
        </View>
        <Text testID="istoric-detail-date" style={{ fontSize: 16, color: colors.ink }}>
          {formatDate(session.ts)} · {formatTime(session.ts)}
        </Text>
        <Text testID="istoric-detail-meta" style={{ fontSize: 14, color: colors.ink2, marginTop: 8 }}>
          {session.meta}
        </Text>
        {session.fromPartner && (
          <Text testID="istoric-detail-from-partner" style={{ fontSize: 14, color: colors.ink2, marginTop: 4 }}>
            {t('partner.history.with', { name: session.fromPartner })}
          </Text>
        )}
      </Card>
      </Animated.View>

      {hasStats && (
        <Animated.View entering={FadeInUp.duration(440).delay(80)} testID="istoric-detail-stats-grid" style={skinned ? { marginBottom: 16 } : { flexDirection: 'row', gap: 10, marginBottom: 16 }}>
          <StatsFrame skinned={skinned}>
            {session.sets !== undefined && (
              <DetailStat testId="detail-sets" label={t('istoric.detail.stats.sets')} value={String(session.sets)} row={skinned} Icon={Check} first />
            )}
            {session.durationMin !== undefined && (
              <DetailStat testId="detail-duration" label={t('istoric.detail.stats.minutes')} value={String(session.durationMin)} row={skinned} Icon={Timer} first={session.sets === undefined} />
            )}
            {session.volumeKg !== undefined && (
              <DetailStat testId="detail-volume" label={t('istoric.detail.stats.tonnage')} value={formatKg(session.volumeKg)} row={skinned} Icon={Activity} first={session.sets === undefined && session.durationMin === undefined} />
            )}
          </StatsFrame>
        </Animated.View>
      )}

      {/* Signature: the session's heaviest record as the summary's headline (read-only). */}
      {prSet && (
        <Animated.View entering={FadeInUp.duration(440).delay(120)}>
          <Card seal testID="istoric-detail-pr" style={{ padding: 16, marginBottom: 16 }}>
            <SectionLabel header={false}>{t('istoric.landing.prBadgeAria')}</SectionLabel>
            <Text style={{ fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 20, color: colors.ink, marginTop: 10 }}>{prSet.name}</Text>
            <DisplayTitle size="value" accessibilityRole="text" style={{ marginTop: 4 }}>{prSet.value}</DisplayTitle>
          </Card>
        </Animated.View>
      )}

      {session.exercises && session.exercises.length > 0 ? (
        <View testID="istoric-detail-breakdown">
          <View style={{ marginBottom: 10 }}>
            <Eyebrow>{t('istoric.detail.exercisesHeading')}</Eyebrow>
          </View>
          {session.exercises.map((ex) => {
            // Time / carry exercise (every set has durationSec): no 1RM, a
            // max-load / max-seconds summary, and "60 s" cells (PWA parity).
            const isMetric = ex.sets.length > 0 && ex.sets.every((s) => s.durationSec != null);
            const maxSeconds = isMetric ? Math.max(...ex.sets.map((s) => Number(s.durationSec) || 0)) : 0;
            const maxLoad = isMetric ? Math.max(...ex.sets.map((s) => Number(s.kg) || 0)) : 0;
            return (
            <Card
              key={ex.exerciseId}
              testID={`detail-ex-${ex.exerciseId}`}
              style={{ padding: 16, marginBottom: 12 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink, flexShrink: 1 }}>{savedLiftName(ex.exerciseName, ex.engineName)}</Text>
                {!isMetric && !isAssisted(ex.engineName ?? ex.exerciseName) && (
                  <Text testID="detail-ex-1rm" className="font-mono" style={{ fontSize: 12, color: colors.ink2 }}>
                    {t('istoric.detail.exerciseOneRm', { kg: formatKg(ex.peakOneRM) })}
                  </Text>
                )}
              </View>
              <Text testID="detail-ex-volume" style={{ fontSize: 12, color: colors.ink2, marginBottom: 8 }}>
                {isMetric
                  ? maxLoad > 0
                    ? t('istoric.detail.exerciseMetricSummary', {
                        kg: formatKg(maxLoad),
                        seconds: maxSeconds,
                        setsLabel: formatSetsLabel(ex.sets.length),
                      })
                    : t('istoric.detail.exerciseMetricSummaryNoLoad', {
                        seconds: maxSeconds,
                        setsLabel: formatSetsLabel(ex.sets.length),
                      })
                  : isAssisted(ex.engineName ?? ex.exerciseName) ? formatSetsLabel(ex.sets.length) : t('istoric.detail.exerciseVolumeSets', {
                      kg: formatKg(ex.totalVolume),
                      setsLabel: formatSetsLabel(ex.sets.length),
                    })}
              </Text>
              {/* Sets table — header row + one row per set. */}
              <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: 4 }}>
                <Text style={[tableHead, { color: colors.ink2 }]}>{t('istoric.detail.table.set')}</Text>
                <Text style={[tableHead, { color: colors.ink2 }]}>{t('istoric.detail.table.kg')}</Text>
                <Text style={[tableHead, { color: colors.ink2 }]}>{t('istoric.detail.table.reps')}</Text>
                <Text style={[tableHead, { color: colors.ink2 }]}>{t('istoric.detail.table.rating')}</Text>
              </View>
              {ex.sets.map((s, setIdx) => {
                const isEditing = editing?.exerciseId === ex.exerciseId && editing?.setIdx === setIdx;
                const deleteControl = isEditing && (
                  <DeleteSetControl
                    n={setIdx + 1}
                    lastOfSession={onlySet}
                    startAsking={!!s.durationSec}
                    onDelete={() => handleDeleteSet(ex.exerciseId, setIdx)}
                    {...(s.durationSec ? { onKeep: () => setEditing(null) } : {})}
                  />
                );
                if (isEditing && !s.durationSec) {
                  return (
                    <View
                      key={setIdx}
                      testID={`detail-set-edit-${ex.exerciseId}-${setIdx}`}
                      style={{ paddingVertical: 8, gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ width: 28, fontSize: 13, color: colors.ink2 }}>{setIdx + 1}</Text>
                        <TextInput
                          testID={`detail-edit-kg-${ex.exerciseId}-${setIdx}`}
                          accessibilityLabel={t('istoric.detail.edit.kgAria')}
                          keyboardType="decimal-pad"
                          value={editKg}
                          onChangeText={(v) => { setEditKg(sanitizeNum(v.replace(',', '.'), true)); setEditError(null); }}
                          style={{ flex: 1, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface.well, color: colors.ink, fontSize: 13 }}
                        />
                        <TextInput
                          testID={`detail-edit-reps-${ex.exerciseId}-${setIdx}`}
                          accessibilityLabel={t('istoric.detail.edit.repsAria')}
                          keyboardType="number-pad"
                          value={editReps}
                          onChangeText={(v) => { setEditReps(sanitizeNum(v, false)); setEditError(null); }}
                          style={{ flex: 1, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface.well, color: colors.ink, fontSize: 13 }}
                        />
                        <Pressable
                          testID={`detail-edit-save-${ex.exerciseId}-${setIdx}`}
                          accessibilityRole="button"
                          accessibilityLabel={t('istoric.detail.edit.save')}
                          hitSlop={9}
                          onPress={() => saveEdit(session.ts)}
                          style={{ padding: 8, borderRadius: 8, backgroundColor: colors.brick }}
                        >
                          <Check size={14} color={colors.onBrick} />
                        </Pressable>
                        <Pressable
                          testID={`detail-edit-cancel-${ex.exerciseId}-${setIdx}`}
                          accessibilityRole="button"
                          accessibilityLabel={t('istoric.detail.edit.cancel')}
                          hitSlop={9}
                          onPress={() => setEditing(null)}
                          style={{ padding: 8 }}
                        >
                          <X size={14} color={colors.ink3} />
                        </Pressable>
                      </View>
                      {editError !== null && (
                        <Text testID="detail-set-edit-error" accessibilityRole="alert" style={{ fontSize: 12, color: colors.brickDark }}>
                          {editError}
                        </Text>
                      )}
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {(['usor', 'potrivit', 'greu'] as const).map((rKey) => {
                          const active = editRating === rKey;
                          return (
                            <Pressable
                              key={rKey}
                              accessibilityRole="radio"
                              accessibilityLabel={`${t('istoric.detail.edit.ratingAria')}: ${ratingLabel(rKey)}`}
                              accessibilityState={{ selected: active }}
                              hitSlop={{ top: 11, bottom: 11 }}
                              onPress={() => setEditRating(rKey)}
                              style={{
                                flex: 1,
                                paddingVertical: 6,
                                borderRadius: 999,
                                alignItems: 'center',
                                borderWidth: 1,
                                borderColor: active ? colors.brick : colors.line,
                                backgroundColor: active ? withAlpha(colors.accent.aqua, 0.16) : 'transparent',
                              }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '600', color: active ? colors.brick : colors.ink2 }}>
                                {ratingLabel(rKey)}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      {deleteControl}
                    </View>
                  );
                }
                return (
                  <Fragment key={setIdx}>
                  <View
                    testID={`detail-set-${ex.exerciseId}-${setIdx}`}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 5 }}
                  >
                    <Text style={[tableCell, s.isPR ? [prCell, { color: colors.olive }] : { color: colors.ink }]}>
                      {setIdx + 1}{s.isPR ? prBadgeLabel(s.prType) : ''}
                    </Text>
                    <Text style={[tableCell, s.isPR ? [prCell, { color: colors.olive }] : { color: colors.ink }]}>{s.kg}</Text>
                    {/* A time/carry set persisted its seconds: "60 s", not 0 reps (PWA). */}
                    <Text style={[tableCell, s.isPR ? [prCell, { color: colors.olive }] : { color: colors.ink }]}>
                      {s.durationSec
                        ? t('istoric.detail.table.secondsCell', { seconds: s.durationSec })
                        : s.reps}
                    </Text>
                    <Text style={[tableCell, s.isPR ? [prCell, { color: colors.olive }] : { color: colors.ink }]}>{ratingLabel(s.rating)}</Text>
                    {/* Edit is for reps sets only (a metric set's axis is seconds): that one can only be deleted. */}
                    {!s.durationSec ? (
                      <Pressable
                        testID={`detail-set-fix-${ex.exerciseId}-${setIdx}`}
                        accessibilityRole="button"
                        accessibilityLabel={t('istoric.detail.edit.editAria', { n: setIdx + 1 })}
                        onPress={() => startEdit(ex.exerciseId, setIdx, s.kg, s.reps, s.rating)}
                        hitSlop={12}
                        style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                      >
                        <Pencil size={13} color={colors.brick} />
                      </Pressable>
                    ) : (
                      <Pressable
                        testID={`detail-set-delete-${ex.exerciseId}-${setIdx}`}
                        accessibilityRole="button"
                        accessibilityLabel={t('setDelete.ctaAria', { n: setIdx + 1 })}
                        onPress={() => startEdit(ex.exerciseId, setIdx, s.kg, s.reps, s.rating)}
                        hitSlop={16}
                        style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                      >
                        <Trash2 size={13} color={colors.brick} />
                      </Pressable>
                    )}
                  </View>
                  {deleteControl}
                  </Fragment>
                );
              })}
            </Card>
            );
          })}
        </View>
      ) : (
        <Text testID="istoric-detail-legacy" style={{ fontSize: 12, color: colors.ink2, fontStyle: 'italic', textAlign: 'center' }}>
          {t('istoric.detail.legacyFallback')}
        </Text>
      )}

      <SendToFriendsButtons session={session} style={{ marginTop: 32 }} />

      {/* Delete — two-tap inline confirm. */}
      <View testID="istoric-detail-delete" style={{ marginTop: 32 }}>
        {confirmDelete ? (
          <View
            style={{
              backgroundColor: colors.paper2,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 22,
              padding: 16,
              gap: 12,
            }}
          >
            <Text testID="istoric-detail-delete-question" style={{ fontSize: 14, color: colors.ink, textAlign: 'center' }}>
              {t('istoric.detail.deleteConfirmQuestion')}
            </Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Pressable
                testID="istoric-detail-delete-cancel"
                accessibilityRole="button"
                onPress={() => setConfirmDelete(false)}
                style={{
                  flex: 1,
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  backgroundColor: colors.paper2,
                  borderWidth: 1,
                  borderColor: colors.lineStrong,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                  {t('istoric.detail.deleteConfirmNo')}
                </Text>
              </Pressable>
              <Pressable
                testID="istoric-detail-delete-accept"
                accessibilityRole="button"
                onPress={handleDelete}
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  gap: 8,
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  backgroundColor: colors.brick,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Trash2 size={16} color={colors.onBrick} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onBrick }}>
                  {t('istoric.detail.deleteConfirmYes')}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable
            testID="istoric-detail-delete-cta"
            accessibilityRole="button"
            onPress={() => {
              revealConfirm.current = true;
              setConfirmDelete(true);
            }}
            style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' }}
          >
            <Trash2 size={16} color={colors.brickDark} />
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.brickDark }}>
              {t('istoric.detail.deleteCta')}
            </Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}

type RecordSource = ReadonlyArray<{
  exerciseName: string;
  engineName?: string | undefined;
  sets: ReadonlyArray<{ kg: number; reps: number; durationSec?: number | null; isPR?: boolean }>;
}>;

/** The heaviest set marked PR in the session (as saved; nothing re-derived), or null. */
function heaviestRecord(exercises: RecordSource | undefined): { name: string; value: string } | null {
  let best: { name: string; kg: number; reps: number; durationSec?: number | null } | null = null;
  for (const ex of exercises ?? []) {
    for (const s of ex.sets) {
      if (s.isPR === true && (!best || s.kg > best.kg)) best = { name: savedLiftName(ex.exerciseName, ex.engineName), kg: s.kg, reps: s.reps, durationSec: s.durationSec };
    }
  }
  if (!best) return null;
  const amount = best.durationSec ? t('istoric.detail.table.secondsCell', { seconds: best.durationSec }) : String(best.reps);
  return { name: best.name, value: `${formatKg(best.kg)} kg × ${amount}` };
}

/** Signature: the stats sit as rows in one card; standard: the tiles side by side. */
function StatsFrame({ skinned, children }: { skinned: boolean; children: ReactNode }) {
  if (!skinned) return <>{children}</>;
  return <Card style={{ paddingHorizontal: 16, paddingVertical: 4 }}>{children}</Card>;
}

function DetailStat({ value, label, testId, row = false, Icon, first = false }: {
  value: string;
  label: string;
  testId: string;
  /** Signature row: icon, label, value in the accent. */
  row?: boolean;
  Icon?: LucideIcon;
  first?: boolean;
}) {
  const { colors } = useTheme();
  if (row) {
    return (
      <View
        testID={testId}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, borderTopWidth: first ? 0 : 1, borderTopColor: colors.line }}
      >
        {Icon ? <Icon size={20} color={colors.brick} /> : null}
        <Text style={{ flex: 1, fontFamily: SIGNATURE_FONTS.body, fontSize: 15, color: colors.ink }}>{label}</Text>
        <Text style={{ fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 15, color: colors.brick, fontVariant: ['tabular-nums'] }}>{value}</Text>
      </View>
    );
  }
  return (
    <View
      testID={testId}
      style={{
        flex: 1,
        backgroundColor: colors.paper2,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 22,
        padding: 12,
        alignItems: 'center',
      }}
    >
      <Text className="font-mono" style={{ fontSize: 10, letterSpacing: 1, color: colors.ink3, textTransform: 'uppercase' }}>
        {label}
      </Text>
      <Text className="font-display" style={{ fontSize: 20, fontWeight: '700', color: colors.ink, marginTop: 4 }}>
        {value}
      </Text>
    </View>
  );
}

const tableHead = { flex: 1, fontSize: 12 } as const;
const tableCell = { flex: 1, fontSize: 14 } as const;
const prCell = { fontWeight: '600' } as const;
