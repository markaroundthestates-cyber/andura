// ══ SET LOG INPUT (RN port) — V2 compact dock + decoupled target + metric ══
// RN twin of src/react/components/Workout/SetLogInput.tsx. Full parity:
//   - Decoupled prescribed target (`targetKg`/`targetReps`) vs editable user entry
//   - Machine ladder stepping (`kgStep`) + barbell `plateHint` + `perHandLoad`
//   - Metric (`time` / `carry`) seconds logging
//   - Decimal-safe local text buffer (typing "72." survives store re-renders)
//   - Translucent glass `PulseCard` + `PulseButton` confirm CTA in user's accent; a Signature
//     pack draws its card, 43 sp values, 48 dp steppers and primary "Complete set" instead

import { useEffect, useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { Check, Pencil, Minus, Plus, Timer } from 'lucide-react-native';
import { PressScale } from '../Press';
import { SIGNATURE_FONTS, SIGNATURE_METRICS, displayTitleStyle, useSignature } from '../signature';
import { WorkoutCard, WorkoutCta, useSignatureShapes } from './SignatureSurface';
import { HoldClock } from './HoldClock';
import type { HoldTimer } from '../../../src/react/routes/screens/antrenor/workout/useHoldTimer';
import { useTheme } from '../../lib/theme';
import { withAlpha } from '../../lib/tokens';
import { haptic } from '../../lib/motion';
import { HOLD_AFTER_MS, useHoldRepeat } from '../../../src/react/lib/useHoldRepeat';
import { isEnabled } from '../../../src/util/featureFlags.js';
import { t } from '../../../src/i18n/index.js';

export type SetLogInputMode = 'editable' | 'tinta' | 'post-log';

function stepValue(current: number, delta: number, min: number, max: number): number {
  const base = Number.isFinite(current) ? current : 0;
  const next = Math.round((base + delta) * 2) / 2;
  return Math.min(max, Math.max(min, next));
}

function sanitizeNumericInput(raw: string, allowDecimal: boolean): string {
  const normalized = raw.replace(/,/g, '.');
  let out = '';
  let hasDot = false;
  for (const ch of normalized) {
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (allowDecimal && ch === '.' && !hasDot) {
      out += '.';
      hasDot = true;
    }
  }
  return out;
}

interface DialButtonProps {
  dir: 'down' | 'up';
  onPress: () => void;
  /** Another step this way leads somewhere: holding goes on. */
  more: () => boolean;
  ariaLabel: string;
  testID: string;
}

function DialButton({ dir, onPress, more, ariaLabel, testID }: DialButtonProps): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const press = (): void => {
    haptic(8);
    onPress();
  };
  const hold = useHoldRepeat(press, more);
  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={ariaLabel}
      hitSlop={signed ? undefined : { top: 6, bottom: 6, left: 4, right: 4 }}
      onPress={press}
      onLongPress={isEnabled('hold_repeat_v1') ? hold.start : undefined}
      delayLongPress={HOLD_AFTER_MS}
      onPressOut={hold.stop}
      style={
        signed
          ? {
              // Signature: a full 48 dp target; the two buttons share the tile's width.
              flex: 1,
              height: SIGNATURE_METRICS.minTouch,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: sig.shape === 'cut' ? 3 : 7,
              backgroundColor: withAlpha(sig.text, 0.07),
            }
          : {
              width: 40,
              height: 36,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 9,
              backgroundColor: isDark ? withAlpha(colors.surface.base, 0.85) : colors.surface.base,
              borderWidth: 1,
              borderColor: colors.line,
            }
      }
    >
      {dir === 'down' ? <Minus size={signed ? 20 : 15} color={colors.ink} /> : <Plus size={signed ? 20 : 15} color={colors.ink} />}
    </PressScale>
  );
}

interface DialTileProps {
  label: string;
  value: number;
  onChange: (n: number) => void;
  onMinus: () => void;
  onPlus: () => void;
  moreMinus: () => boolean;
  morePlus: () => boolean;
  testID: string;
  allowDecimal: boolean;
  decreaseLabel: string;
  increaseLabel: string;
  minusTestID: string;
  plusTestID: string;
  /** 0 is a value of its own: shown as 0, and an emptied field reads NaN, not 0. */
  zeroOk?: boolean;
}

function DialTile({
  label,
  value,
  onChange,
  onMinus,
  onPlus,
  moreMinus,
  morePlus,
  testID,
  allowDecimal,
  decreaseLabel,
  increaseLabel,
  minusTestID,
  plusTestID,
  zeroOk = false,
}: DialTileProps): React.JSX.Element {
  const { colors, isDark } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const empty = zeroOk ? NaN : 0;
  const show = (n: number): string => (n > 0 || (zeroOk && n === 0) ? String(n) : '');
  const [buf, setBuf] = useState<string>(() => (Number.isFinite(value) ? show(value) : ''));

  useEffect(() => {
    const parsed = buf === '' || buf === '.' ? empty : Number(buf);
    const norm = Number.isFinite(value) && value >= 0 ? value : empty;
    if (!Object.is(parsed, norm)) {
      setBuf(show(norm));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <View
      style={
        signed
          ? {
              flex: 1,
              borderRadius: sig.shape === 'cut' ? 2 : 9,
              paddingHorizontal: 10,
              paddingVertical: 11,
              backgroundColor: withAlpha(sig.background, 0.47),
              borderWidth: 1,
              borderColor: sig.edge,
            }
          : {
              flex: 1,
              borderRadius: 16,
              paddingHorizontal: 10,
              paddingVertical: 10,
              backgroundColor: isDark ? colors.surface.glass2 : colors.surface.s2,
              borderWidth: 1,
              borderColor: colors.line,
            }
      }
    >
      <Text
        className={signed ? undefined : 'font-mono uppercase'}
        numberOfLines={1}
        style={
          signed
            ? {
                fontFamily: SIGNATURE_FONTS.label,
                fontSize: SIGNATURE_METRICS.label,
                letterSpacing: 1.4,
                textTransform: 'uppercase',
                color: sig.accent,
                textAlign: 'center',
              }
            : { fontSize: 10, letterSpacing: 1.5, color: colors.ink2, textAlign: 'center' }
        }
      >
        {label}
      </Text>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={buf}
        onChangeText={(raw) => {
          const clean = sanitizeNumericInput(raw, allowDecimal);
          setBuf(clean);
          onChange(clean === '' || clean === '.' ? empty : Number(clean));
        }}
        keyboardType={allowDecimal ? 'decimal-pad' : 'number-pad'}
        selectTextOnFocus
        placeholder="0"
        placeholderTextColor={colors.ink3}
        className="font-display"
        style={
          signed
            ? [displayTitleStyle('value', sig.title, sig.text), { textAlign: 'center', paddingVertical: 0, marginTop: 4 }]
            : {
                fontSize: 22,
                lineHeight: 28,
                fontFamily: 'SpaceGrotesk-Bold',
                color: colors.ink,
                textAlign: 'center',
                paddingVertical: 2,
                marginTop: 4,
              }
        }
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: signed ? 8 : 6 }}>
        <DialButton dir="down" onPress={onMinus} more={moreMinus} ariaLabel={decreaseLabel} testID={minusTestID} />
        <DialButton dir="up" onPress={onPlus} more={morePlus} ariaLabel={increaseLabel} testID={plusTestID} />
      </View>
    </View>
  );
}

interface SetLogInputProps {
  kg: number;
  reps: number;
  onKgChange: (n: number) => void;
  onRepsChange: (n: number) => void;
  targetKg?: number;
  targetReps?: number;
  mode?: SetLogInputMode;
  onLog?: () => void;
  onEdit?: () => void;
  isBodyweight?: boolean;
  plateHint?: string | null;
  /** One line in the gap above the button, only when the plate line is not there. */
  firstTimeHint?: string | null;
  metricType?: 'reps' | 'time' | 'distance' | 'carry';
  durationSec?: number;
  onDurationChange?: (n: number) => void;
  targetSec?: number;
  perHandLoad?: boolean;
  /** Assisted lift: the kg takes weight off him, so it is named as help. */
  assisted?: boolean;
  kgStep?: (current: number, dir: 1 | -1) => number;
  /** 0 reps can be confirmed (a weighted lift he could not move once). */
  zeroOk?: boolean;
  /** The clock of a lift measured in seconds. */
  hold?: HoldTimer | undefined;
}

export function SetLogInput({
  kg,
  reps,
  onKgChange,
  onRepsChange,
  targetKg,
  targetReps,
  mode = 'editable',
  onLog,
  onEdit,
  isBodyweight = false,
  plateHint = null,
  firstTimeHint = null,
  metricType = 'reps',
  durationSec = 0,
  onDurationChange,
  targetSec,
  perHandLoad = false,
  assisted = false,
  kgStep,
  zeroOk = false,
  hold,
}: SetLogInputProps): React.JSX.Element {
  const { colors } = useTheme();
  const shapes = useSignatureShapes();
  const zeroTry = zeroOk && reps === 0 && (kg > 0 || isBodyweight);
  const kgUnit = assisted ? t('setLog.kgHelp') : 'kg';

  const stepKg = (dir: 1 | -1, min: number): number => {
    if (kgStep) {
      const next = Number(kgStep(Number.isFinite(kg) ? kg : 0, dir));
      if (Number.isFinite(next) && (dir > 0 ? next > kg : next < kg)) {
        return Math.min(500, Math.max(min, next));
      }
    }
    return stepValue(kg, dir * 0.5, min, 500);
  };

  // Holding +/-: the machine has another rung that way, or the plain steps are not at their end.
  // Reps stop at 1: 0 means "could not lift it", and only a tap says that.
  const more = (current: number, delta: number, min: number, max: number): boolean => stepValue(current, delta, min, max) !== current;
  const moreKg = (dir: 1 | -1, min: number): boolean => {
    if (!kgStep) return more(kg, dir * 0.5, min, 500);
    const from = Number.isFinite(kg) ? kg : 0;
    const next = Math.min(500, Math.max(min, Number(kgStep(from, dir))));
    return dir > 0 ? next > from : next < from;
  };

  const isTimeMetric = metricType === 'time' || metricType === 'distance';
  const isCarryMetric = metricType === 'carry';
  const isMetricSet = isTimeMetric || isCarryMetric;
  const displayTargetSec = targetSec ?? durationSec;
  const displayTargetKg = targetReps !== undefined || targetKg !== undefined ? (targetKg ?? kg) : kg;
  const displayTargetReps = targetReps !== undefined || targetKg !== undefined ? (targetReps ?? reps) : reps;

  if (isMetricSet) {
    const askLabel = isCarryMetric ? t('setLog.askCarriedLabel') : t('setLog.askHeldLabel');
    const secError =
      !Number.isFinite(durationSec) || durationSec < 1 || durationSec > 3600
        ? t('setLog.secondsError')
        : null;
    if (mode === 'post-log') {
      return (
        <WorkoutCard testID="setlog-postlog" style={{ padding: 16, marginBottom: 10 }} outerStyle={{ marginBottom: 10 }}>
          <Text className="font-mono uppercase" style={{ fontSize: 10.5, letterSpacing: 1.8, color: colors.ink2, marginBottom: 6 }}>
            {t('setLog.youDidLabel')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text testID="setlog-postlog-text" style={{ flex: 1, fontSize: 16, color: colors.ink }}>
              <Text className="font-display" style={{ fontSize: 28, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
                {durationSec}
              </Text>
              <Text style={{ fontSize: 14, color: colors.ink2 }}> {t('setLog.secondsLabel')} </Text>
              {isCarryMetric && Number.isFinite(kg) && kg > 0 && (
                <Text className="font-display" style={{ fontSize: 28, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
                  · {kg} kg
                </Text>
              )}
            </Text>
            <PressScale
              testID="setlog-postlog-edit"
              accessibilityRole="button"
              accessibilityLabel={t('setLog.editAriaLabel')}
              onPress={onEdit}
              style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 999 }}
            >
              <Pencil size={16} color={colors.ink2} />
            </PressScale>
          </View>
        </WorkoutCard>
      );
    }

    const isTinta = mode === 'tinta';
    return (
      <WorkoutCard testID={isTinta ? 'setlog-tinta' : 'setlog-metric'} style={{ padding: 16, marginBottom: 10 }} outerStyle={{ marginBottom: 10 }}>
        {isTinta && (
          <>
            <Text className="font-mono uppercase" style={{ fontSize: 10.5, letterSpacing: 1.8, textAlign: 'center', color: colors.aquaInk }}>
              {t('setLog.targetLabel')}
            </Text>
            <View testID="setlog-metric-target" style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8, marginTop: 6, marginBottom: 12 }}>
              <Text testID="setlog-metric-target-sec" className="font-display" style={{ fontSize: 22, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
                {displayTargetSec}
              </Text>
              <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('setLog.targetSeconds')}</Text>
              {isCarryMetric && (
                <Text testID="setlog-metric-target-kg" className="font-display" style={{ fontSize: 22, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginLeft: 6 }}>
                  {displayTargetKg} kg
                </Text>
              )}
            </View>
          </>
        )}
        {isTinta && hold && hold.startedAt !== null ? <HoldClock timer={hold} /> : (<>
        {isTinta && hold && (
          <PressScale
            testID="hold-start"
            accessibilityRole="button"
            onPress={hold.start}
            style={{
              minHeight: 56, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', marginBottom: 14, borderRadius: 14,
              borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.paper2, ...shapes.button,
            }}
          >
            <Timer size={20} color={colors.ink} />
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{t('setLog.hold.start')}</Text>
          </PressScale>
        )}
        <Text className="font-mono uppercase" style={{ fontSize: 10.5, letterSpacing: 1.8, color: colors.ink2, marginBottom: 8, textAlign: 'center' }}>
          {askLabel}
        </Text>
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: isTinta ? 12 : 0 }}>
          {isCarryMetric && (
            <DialTile
              label={t('setLog.kgLabel')}
              value={kg}
              onChange={onKgChange}
              onMinus={() => onKgChange(stepKg(-1, 0))}
              moreMinus={() => moreKg(-1, 0)}
              onPlus={() => onKgChange(stepKg(1, 0))}
              morePlus={() => moreKg(1, 0)}
              testID="setlog-tinta-kg-input"
              allowDecimal
              decreaseLabel={t('setLog.kgDecrease')}
              increaseLabel={t('setLog.kgIncrease')}
              minusTestID="setlog-tinta-kg-minus"
              plusTestID="setlog-tinta-kg-plus"
            />
          )}
          <DialTile
            label={t('setLog.secondsLabelRequired')}
            value={durationSec}
            onChange={(n) => onDurationChange?.(n)}
            onMinus={() => onDurationChange?.(stepValue(durationSec, -5, 1, 3600))}
            moreMinus={() => more(durationSec, -5, 1, 3600)}
            onPlus={() => onDurationChange?.(stepValue(durationSec, 5, 1, 3600))}
            morePlus={() => more(durationSec, 5, 1, 3600)}
            testID="setlog-seconds-input"
            allowDecimal={false}
            decreaseLabel={t('setLog.secondsDecrease')}
            increaseLabel={t('setLog.secondsIncrease')}
            minusTestID="setlog-seconds-minus"
            plusTestID="setlog-seconds-plus"
          />
        </View>
        {secError && (
          <Text testID="setlog-seconds-error" accessibilityRole="alert" style={{ marginBottom: 8, fontSize: 12, color: colors.brickDark }}>
            {secError}
          </Text>
        )}
        {isTinta && (
          <WorkoutCta
            testID="setlog-tinta-log-btn"
            label={t('setLog.confirmSetCta')}
            disabled={!Number.isFinite(durationSec) || durationSec < 1}
            icon={<Check size={18} color={colors.onAccent} />}
            onPress={() => onLog?.()}
          />
        )}
        </>)}
      </WorkoutCard>
    );
  }

  if (mode === 'tinta') {
    const kgLabelText = perHandLoad
      ? t('setLog.kgPerHand', { kg: displayTargetKg })
      : `${displayTargetKg} ${kgUnit}`;
    const firstTime = plateHint ? null : firstTimeHint;
    return (
      <WorkoutCard testID="setlog-tinta" style={{ padding: 14, marginBottom: 10 }} outerStyle={{ marginBottom: 10 }}>
        <View
          testID="setlog-tinta-target-display"
          style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', flexWrap: 'wrap', gap: 6, marginBottom: firstTime ? 6 : 10 }}
        >
          <Text className="font-mono uppercase" style={{ fontSize: 10, letterSpacing: 1.6, color: colors.aquaInk, marginRight: 4 }}>
            {t('setLog.targetLabel')}
          </Text>
          <Text testID="setlog-tinta-reps" className="font-display" style={{ fontSize: 20, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
            {displayTargetReps}
          </Text>
          {isBodyweight ? (
            <Text testID="setlog-tinta-bw" style={{ fontSize: 13, color: colors.ink2 }}>
              {t('setLog.bodyweightTargetReps')}
              {displayTargetKg > 0 ? ` +${displayTargetKg} kg` : ''}
            </Text>
          ) : (
            <>
              <Text style={{ fontSize: 13, color: colors.ink2 }}>{t('setLog.targetReps')}</Text>
              <Text testID="setlog-tinta-kg" className="font-display" style={{ fontSize: 20, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginLeft: 4 }}>
                {kgLabelText}
              </Text>
            </>
          )}
        </View>

        <View testID="setlog-tinta-tiles" style={{ flexDirection: 'row', gap: 10, marginBottom: plateHint ? 6 : firstTime ? 1 : 12 }}>
          <DialTile
            label={isBodyweight ? t('setLog.addedWeightLabel') : assisted ? kgUnit : t('setLog.kgLabel')}
            value={kg}
            onChange={onKgChange}
            onMinus={() => onKgChange(stepKg(-1, 0))}
            moreMinus={() => moreKg(-1, 0)}
            onPlus={() => onKgChange(stepKg(1, 0))}
            morePlus={() => moreKg(1, 0)}
            testID="setlog-tinta-kg-input"
            allowDecimal
            decreaseLabel={t('setLog.kgDecrease')}
            increaseLabel={t('setLog.kgIncrease')}
            minusTestID="setlog-tinta-kg-minus"
            plusTestID="setlog-tinta-kg-plus"
          />
          <DialTile
            label={t('setLog.repsLabel')}
            value={reps}
            onChange={onRepsChange}
            onMinus={() => onRepsChange(stepValue(reps, -1, 0, 100))}
            moreMinus={() => reps > 1}
            onPlus={() => onRepsChange(stepValue(reps, 1, 0, 100))}
            morePlus={() => more(reps, 1, 0, 100)}
            testID="setlog-tinta-reps-input"
            allowDecimal={false}
            zeroOk={zeroOk}
            decreaseLabel={t('setLog.repsDecrease')}
            increaseLabel={t('setLog.repsIncrease')}
            minusTestID="setlog-tinta-reps-minus"
            plusTestID="setlog-tinta-reps-plus"
          />
        </View>

        {plateHint ? (
          <Text testID="setlog-plate-hint" className="font-mono" style={{ fontSize: 11, color: colors.ink3, textAlign: 'center', marginBottom: 10 }}>
            {plateHint}
          </Text>
        ) : null}
        {/* 6 + 1 + 14 + 1: the same 22 dp the two gaps take without it, so the card does not grow. */}
        {firstTime ? (
          <Text testID="setlog-first-time" style={{ fontSize: 12, lineHeight: 14, color: colors.ink2, textAlign: 'center', marginBottom: 1 }}>
            {firstTime}
          </Text>
        ) : null}

        <WorkoutCta
          testID="setlog-tinta-log-btn"
          label={zeroTry ? t('workout.zeroTry.cta') : t('setLog.confirmSetCta')}
          disabled={!zeroTry && (!Number.isFinite(reps) || reps < 1)}
          {...(zeroTry ? {} : { icon: <Check size={18} color={colors.onAccent} /> })}
          onPress={() => onLog?.()}
        />
      </WorkoutCard>
    );
  }

  if (mode === 'post-log') {
    return (
      <WorkoutCard testID="setlog-postlog" style={{ padding: 14, marginBottom: 10 }} outerStyle={{ marginBottom: 10 }}>
        <Text className="font-mono uppercase" style={{ fontSize: 10, letterSpacing: 1.8, color: colors.ink2, marginBottom: 4 }}>
          {t('setLog.youDidLabel')}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text testID="setlog-postlog-text" style={{ flex: 1, fontSize: 15, color: colors.ink }}>
            <Text className="font-display" style={{ fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
              {reps}
            </Text>
            {isBodyweight ? (
              <>
                <Text style={{ fontSize: 13, color: colors.ink2 }}> {t('setLog.youDidBodyweight')} </Text>
                {Number.isFinite(kg) && kg > 0 && (
                  <Text className="font-display" style={{ fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
                    +{kg} kg
                  </Text>
                )}
              </>
            ) : (
              <>
                <Text style={{ fontSize: 13, color: colors.ink2 }}> {t('setLog.youDidRepsWith')} </Text>
                <Text className="font-display" style={{ fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink }}>
                  {kg} {kgUnit}
                </Text>
              </>
            )}
          </Text>
          <PressScale
            testID="setlog-postlog-edit"
            accessibilityRole="button"
            accessibilityLabel={t('setLog.editAriaLabel')}
            onPress={onEdit}
            style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 999 }}
          >
            <Pencil size={16} color={colors.ink2} />
          </PressScale>
        </View>
      </WorkoutCard>
    );
  }

  const kgInvalid = !Number.isFinite(kg) || kg < (isBodyweight ? 0 : 1) || kg > 500;
  const repsInvalid = !Number.isFinite(reps) || reps < 1 || reps > 100;
  return (
    <WorkoutCard style={{ padding: 14, marginBottom: 10 }} outerStyle={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <DialTile
            label={isBodyweight ? t('setLog.addedWeightLabel') : assisted ? `${kgUnit} *` : t('setLog.kgLabelRequired')}
            value={kg}
            onChange={onKgChange}
            onMinus={() => onKgChange(stepKg(-1, isBodyweight ? 0 : 1))}
            moreMinus={() => moreKg(-1, isBodyweight ? 0 : 1)}
            onPlus={() => onKgChange(stepKg(1, isBodyweight ? 0 : 1))}
            morePlus={() => moreKg(1, isBodyweight ? 0 : 1)}
            testID="kg-input"
            allowDecimal
            decreaseLabel={isBodyweight ? t('setLog.addedWeightDecrease') : t('setLog.kgDecrease')}
            increaseLabel={isBodyweight ? t('setLog.addedWeightIncrease') : t('setLog.kgIncrease')}
            minusTestID="kg-minus"
            plusTestID="kg-plus"
          />
          {kgInvalid && (
            <Text testID="kg-input-error" accessibilityRole="alert" style={{ marginTop: 4, fontSize: 12, color: colors.brickDark }}>
              {t('setLog.kgError')}
            </Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <DialTile
            label={t('setLog.repsLabelRequired')}
            value={reps}
            onChange={onRepsChange}
            onMinus={() => onRepsChange(stepValue(reps, -1, 1, 100))}
            moreMinus={() => reps > 1}
            onPlus={() => onRepsChange(stepValue(reps, 1, 1, 100))}
            morePlus={() => more(reps, 1, 1, 100)}
            testID="reps-input"
            allowDecimal={false}
            decreaseLabel={t('setLog.repsDecrease')}
            increaseLabel={t('setLog.repsIncrease')}
            minusTestID="reps-minus"
            plusTestID="reps-plus"
          />
          {repsInvalid && (
            <Text testID="reps-input-error" accessibilityRole="alert" style={{ marginTop: 4, fontSize: 12, color: colors.brickDark }}>
              {t('setLog.repsError')}
            </Text>
          )}
        </View>
      </View>
    </WorkoutCard>
  );
}
