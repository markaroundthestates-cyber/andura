// ══ OBIECTIV CARD (RN port) — Target Weight + Deadline + ETA ═════════════
// RN twin of src/react/components/Progres/ObiectivCard.tsx. All compute (target
// ETA, rate-safety verdict, physiological floor clamp) + progresStore persistence
// kept verbatim; markup → View/Text + TextInput fields. Same testIDs + i18n keys.
//
// FIDELITY FLAG: the web used <input type="date"> (a native browser date picker)
// for the deadline. RN has no built-in date input, so the field is a plain
// numeric/text TextInput accepting YYYY-MM-DD (same stored format, same downstream
// consumers). A native @react-native-community/datetimepicker wheel is a
// design-polish / Daniel-gated upgrade — flagged, not blocking parity.

import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable } from 'react-native';
import { useProgresStore } from '../../../src/react/stores/progresStore';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { getCurrentWeightKg } from '../../../src/react/lib/userTdee';
import { computeTargetEta, fmtKg } from '../../../src/react/lib/targetEta';
import { evaluateTargetRate, MAX_SAFE_KG_PER_WEEK, daysUntilTarget } from '../../../src/react/lib/targetSafety';
import { formatDateDMY } from '../../../src/react/lib/format';
import { dangerousFloorWeightKg, estimateBfDeurenbergCapped } from '../../../src/engine/bodyComposition.js';
import { evaluateGoalRealism } from '../../../src/engine/goalRealism.js';
import { isEnabled } from '../../../src/util/featureFlags.js';
import { sanitizeNum } from '../../../src/react/components/ui/NumberField';
import { kv } from '../../../src/storage/kv';
import { ProgresCard } from './ProgresCard';
import { useTheme } from '../../lib/theme';
import { t, getCurrentLocale } from '../../../src/i18n/index.js';

function localizeEta(weeks: number): string {
  if (weeks < 8) {
    const key = weeks === 1 ? 'obiectiv.weeks_one' : 'obiectiv.weeks_other';
    return t(key, { n: weeks });
  }
  const months = Math.round(weeks / 4.345);
  const key = months === 1 ? 'obiectiv.months_one' : 'obiectiv.months_other';
  return t(key, { n: months });
}

// A real calendar day, typed DD/MM/YYYY (or ISO) → ISO; anything else → null.
function parseDeadline(text: string): string | null {
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  const iso = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : text;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(iso);
  if (!m) return null;
  const day = Number(m[3] ?? 1);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, day);
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === day ? iso : null;
}

export function ObiectivCard(): React.JSX.Element {
  const { colors } = useTheme();
  const target = useProgresStore((s) => s.targetObiectiv);
  const setTarget = useProgresStore((s) => s.setTargetObiectiv);
  const height = useOnboardingStore((s) => s.data.height);
  const age = useOnboardingStore((s) => s.data.age);
  const sex = useOnboardingStore((s) => s.data.sex);
  const goal = useOnboardingStore((s) => s.data.goal);
  const experience = useOnboardingStore((s) => s.data.experience);
  const weight = useOnboardingStore((s) => s.data.weight);
  const currentWeightKg = getCurrentWeightKg();
  const [clampedFromKg, setClampedFromKg] = useState<number | null>(null);
  // Raw text buffer (PWA): binding the input to the stored number dropped a
  // trailing "." so "72.5" could not be typed. The buffer re-syncs only when the
  // stored target changes from OUTSIDE this field (another device, the goal
  // auto-switch); our own writes are remembered in lastWrittenRef — the store
  // re-render can land before the buffer state, so comparing against the buffer
  // reset "72." to "72" mid-typing. On blur the field shows the saved value.
  const targetWeightKg = target.weightKg;
  const [weightBuffer, setWeightBuffer] = useState(() =>
    targetWeightKg != null ? String(targetWeightKg) : '',
  );
  const lastWrittenRef = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (lastWrittenRef.current !== undefined && lastWrittenRef.current === (targetWeightKg ?? null)) return;
    lastWrittenRef.current = undefined;
    setWeightBuffer(targetWeightKg != null ? String(targetWeightKg) : '');
  }, [targetWeightKg]);
  function writeTargetWeight(kg: number | null): void {
    lastWrittenRef.current = kg;
    setTarget({ weightKg: kg });
  }
  const [deadlineFocused, setDeadlineFocused] = useState(false);
  const [deadlineDraft, setDeadlineDraft] = useState('');

  const eta = computeTargetEta(target.weightKg, currentWeightKg, height ?? null);
  const rateVerdict = evaluateTargetRate(currentWeightKg, target.weightKg, target.month);

  // dp_goal_realism_v1 — one honest reframe for an unrealistic goal (advisory,
  // never blocks), once per goal signature per 30 days. PWA parity.
  const COOLDOWN_KEY = 'goalRealism-shown';
  const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
  const realismFlag = (() => {
    try {
      if (!isEnabled('dp_goal_realism_v1')) return null;
      const days = target.month ? daysUntilTarget(target.month) : null;
      const weeks = days != null && days > 0 ? days / 7 : null;
      const { bfPct } = estimateBfDeurenbergCapped({
        weightKg: weight ?? NaN,
        heightCm: height ?? NaN,
        ageYears: age ?? NaN,
        ...(sex ? { sex } : {}),
      });
      return evaluateGoalRealism({
        currentKg: currentWeightKg,
        targetKg: target.weightKg,
        weeks,
        bfPct,
        sex,
        goal,
        experience,
      });
    } catch {
      return null;
    }
  })();
  const realismSignature = realismFlag
    ? `${realismFlag.type}|${realismFlag.label}|${target.weightKg}|${target.month}|${goal}`
    : null;
  const [realismDismissed, setRealismDismissed] = useState(false);
  const showRealism = (() => {
    if (realismFlag === null || realismDismissed) return false;
    try {
      const raw = kv.getItem(COOLDOWN_KEY);
      if (raw) {
        const prev = JSON.parse(raw) as { sig?: string; ts?: number };
        if (prev?.sig === realismSignature && typeof prev.ts === 'number' && Date.now() - prev.ts < COOLDOWN_MS) {
          return false;
        }
      }
    } catch {
      // Malformed → show.
    }
    return true;
  })();
  useEffect(() => {
    if (!showRealism || realismSignature === null) return;
    try {
      kv.setItem(COOLDOWN_KEY, JSON.stringify({ sig: realismSignature, ts: Date.now() }));
    } catch {
      // Best-effort.
    }
  }, [showRealism, realismSignature]);

  const deadlineInputValue =
    target.month && /^\d{4}-\d{2}$/.test(target.month) ? `${target.month}-01` : target.month ?? '';
  const deadlineDisplayValue = deadlineInputValue ? formatDateDMY(deadlineInputValue) : '';

  function handleWeightChange(raw: string): void {
    const value = sanitizeNum(raw.replace(',', '.'), true);
    setWeightBuffer(value);
    if (value === '' || value === '.') {
      setClampedFromKg(null);
      writeTargetWeight(null);
      return;
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      setClampedFromKg(null);
      writeTargetWeight(null);
      return;
    }
    const floorKg = dangerousFloorWeightKg(height ?? NaN);
    if (floorKg !== null && n < floorKg) {
      setClampedFromKg(n);
      writeTargetWeight(floorKg);
      return;
    }
    setClampedFromKg(null);
    writeTargetWeight(n);
  }

  function handleDeadlineChange(value: string): void {
    setDeadlineDraft(value);
    const trimmed = value.trim();
    if (trimmed === '') {
      setTarget({ month: null });
      return;
    }
    // Half-typed or impossible: the saved date stays (the store turns it into null).
    const iso = parseDeadline(trimmed);
    if (iso) setTarget({ month: iso });
  }

  return (
    <View testID="obiectiv-card" style={{ marginBottom: 20 }} accessibilityLabel={t('obiectiv.heading')}>
      <ProgresCard>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderColor: colors.line,
          }}
        >
          <Text style={{ fontFamily: 'Manrope', fontSize: 14, color: colors.ink }}>
            {t('obiectiv.targetWeightLabel')}
          </Text>
          <TextInput
            keyboardType="decimal-pad"
            value={weightBuffer}
            selectTextOnFocus
            onBlur={() => {
              lastWrittenRef.current = undefined;
              setWeightBuffer(targetWeightKg != null ? String(targetWeightKg) : '');
            }}
            onChangeText={handleWeightChange}
            testID="obiectiv-target-weight-input"
            accessibilityLabel={t('obiectiv.targetWeightLabel')}
            placeholder="—"
            placeholderTextColor={colors.ink3}
            style={{
              width: 84,
              paddingHorizontal: 10,
              paddingVertical: 6,
              textAlign: 'right',
              backgroundColor: colors.paper,
              borderWidth: 1,
              borderColor: colors.lineStrong,
              borderRadius: 12,
              color: colors.ink,
              fontFamily: 'SpaceMono',
              fontSize: 14,
            }}
          />
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}
        >
          <Text style={{ fontFamily: 'Manrope', fontSize: 14, color: colors.ink }}>
            {t('obiectiv.targetMonthLabel')}
          </Text>
          <TextInput
            value={deadlineFocused ? deadlineDraft : deadlineDisplayValue}
            onFocus={() => {
              setDeadlineDraft(deadlineDisplayValue || deadlineInputValue);
              setDeadlineFocused(true);
            }}
            onBlur={() => setDeadlineFocused(false)}
            onChangeText={handleDeadlineChange}
            testID="obiectiv-target-month-input"
            accessibilityLabel={t('obiectiv.targetMonthLabel')}
            placeholder="DD/MM/YYYY"
            placeholderTextColor={colors.ink3}
            style={{
              width: 144,
              paddingHorizontal: 10,
              paddingVertical: 6,
              textAlign: 'right',
              backgroundColor: colors.paper,
              borderWidth: 1,
              borderColor: colors.lineStrong,
              borderRadius: 12,
              color: colors.ink,
              fontFamily: 'SpaceMono',
              fontSize: 13,
            }}
          />
        </View>
      </ProgresCard>
      {clampedFromKg !== null && (
        <Text
          testID="obiectiv-clamped-warning"
          accessibilityRole="alert"
          style={{ fontSize: 12, marginTop: 8, paddingHorizontal: 4, lineHeight: 16, fontFamily: 'Manrope-Medium', color: colors.brick }}
        >
          {t('obiectiv.targetClampedWarning', {
            entered: fmtKg(clampedFromKg),
            floor: fmtKg(target.weightKg ?? 0),
          })}
        </Text>
      )}
      {eta?.kind === 'subhealthy' && (
        <Text
          testID="obiectiv-warning"
          accessibilityRole="alert"
          style={{ fontSize: 12, marginTop: 8, paddingHorizontal: 4, lineHeight: 16, fontFamily: 'Manrope-Medium', color: colors.brick }}
        >
          {t('obiectiv.subhealthyWarning', { minKg: fmtKg(eta.minKg) })}
        </Text>
      )}
      {eta?.kind !== 'subhealthy' && rateVerdict?.kind === 'unsafe' && (
        <Text
          testID="obiectiv-rate-warning"
          accessibilityRole="alert"
          style={{ fontSize: 12, marginTop: 8, paddingHorizontal: 4, lineHeight: 16, fontFamily: 'Manrope-Medium', color: colors.brick }}
        >
          {t('obiectiv.unsafeRateWarning', {
            rate: fmtKg(rateVerdict.requiredKgPerWeek),
            direction: t(
              rateVerdict.direction === 'loss'
                ? 'obiectiv.unsafeDirectionLoss'
                : 'obiectiv.unsafeDirectionGain',
            ),
            cap: String(MAX_SAFE_KG_PER_WEEK),
            safeDate: formatDateDMY(rateVerdict.safeDeadlineDate),
          })}
        </Text>
      )}
      {showRealism && realismFlag && (
        <View
          testID="goal-realism-reframe"
          style={{
            marginTop: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: 12,
            backgroundColor: colors.paper2,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          <Text style={{ fontFamily: 'Manrope', fontSize: 12, lineHeight: 16, color: colors.ink2 }}>
            {t(realismFlag.reframeKey, realismFlag.vars)}
          </Text>
          <Pressable
            testID="goal-realism-dismiss"
            accessibilityRole="button"
            onPress={() => setRealismDismissed(true)}
            hitSlop={8}
            style={{ marginTop: 6, alignSelf: 'flex-start' }}
          >
            <Text style={{ fontFamily: 'Manrope', fontSize: 11, color: colors.ink3, textDecorationLine: 'underline' }}>
              {t('common.dismiss')}
            </Text>
          </Pressable>
        </View>
      )}
      {eta?.kind === 'at-target' && (
        <Text
          testID="obiectiv-at-target"
          style={{ fontSize: 12, marginTop: 8, paddingHorizontal: 4, lineHeight: 16, fontFamily: 'Manrope-Medium', color: colors.olive }}
        >
          {t('obiectiv.atTarget')}
        </Text>
      )}
      {eta?.kind === 'eta' && (
        <Text testID="obiectiv-eta" style={{ fontSize: 12, marginTop: 8, paddingHorizontal: 4, lineHeight: 16, fontFamily: 'Manrope', color: colors.ink3 }}>
          {t('obiectiv.etaPrefix')} {localizeEta(eta.weeks)}{' '}
          {t('obiectiv.etaByDate', {
            date: new Date(Date.now() + eta.weeks * 7 * 86_400_000).toLocaleDateString(
              getCurrentLocale() === 'ro' ? 'ro-RO' : 'en-US',
              { month: 'short', year: 'numeric' },
            ),
          })}{' '}
          {t('obiectiv.etaSuffix')}
        </Text>
      )}
    </View>
  );
}
