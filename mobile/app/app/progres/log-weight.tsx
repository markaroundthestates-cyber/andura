// ══ LOG WEIGHT (RN port) — '/app/progres/log-weight' ════════════════════
// RN twin of src/react/routes/screens/progres/LogWeight.tsx. The validation
// (kg 30-250, future-date block, inline error copy) + addWeightEntry store call
// are kept verbatim; markup → View/Text/Pressable/TextInput + ArrowLeft icon.
// Same testIDs + i18n keys.
//
// FIDELITY FLAG: the web date field used <input type="date"> with a native
// browser picker + max=today. RN has no built-in date input, so the field is a
// TextInput accepting YYYY-MM-DD (defaults to today). A malformed or future date
// blocks Save with dateInvalid (the picker's max=today); a native date wheel is a
// Daniel-gated polish item.

import { useState } from 'react';
import { View, Text, Pressable, TextInput } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { ArrowLeft } from 'lucide-react-native';
import { useProgresStore } from '../../../../src/react/stores/progresStore';
import { sanitizeNum } from '../../../../src/react/components/ui/NumberField';
import { scheduleDesktopFeedPublish } from '../../../../src/react/lib/desktopFeed';
import { ProgresCard } from '../../../components/Progres/ProgresCard';
import { SIGNATURE_METRICS, SignatureButton, displayTitleStyle, useSignature } from '../../../components/signature';
import { goto } from '../../../lib/nav';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';
import { scheduleAthleteWidgetRefresh } from '../../../lib/athleteWidget';

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export default function LogWeight(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const gym = sig.shape === 'gym';
  const addWeightEntry = useProgresStore((s) => s.addWeightEntry);

  const [kg, setKg] = useState<string>('');
  const [date, setDate] = useState<string>(todayIso());

  const kgNum = Number(kg);
  // The PWA date picker only yields a real date <= today (max=today); the text
  // field must enforce the same: YYYY-MM-DD, a real calendar day, not in the future.
  const dateWellFormed = (() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!m) return false;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
  })();
  const dateOk = dateWellFormed && date <= todayIso();
  const valid = kg !== '' && kgNum >= 30 && kgNum <= 250 && dateOk;

  const kgError =
    kg !== '' && (!Number.isFinite(kgNum) || kgNum < 30 || kgNum > 250)
      ? t('progres.logWeight.kgError')
      : null;
  const dateError =
    date === ''
      ? t('progres.logWeight.dateError')
      : !dateOk
        ? t('progres.logWeight.dateInvalid')
        : null;

  function handleSave(): void {
    if (!valid) return;
    addWeightEntry({ kg: kgNum, date });
    scheduleDesktopFeedPublish(); // metabolic block (opt-in) carries the weight log
    scheduleAthleteWidgetRefresh();
    goto('progres');
  }

  function handleCancel(): void {
    goto('progres');
  }

  return (
    <View testID="log-weight" style={{ flex: 1, padding: signed ? SIGNATURE_METRICS.gutter : 24, backgroundColor: 'transparent' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <Pressable
          onPress={handleCancel}
          accessibilityRole="button"
          accessibilityLabel={t('progres.logWeight.backAriaLabel')}
          testID="log-weight-back"
          hitSlop={6}
          style={{ padding: 8 }}
        >
          <ArrowLeft size={20} color={gym ? colors.ink : colors.ink2} />
        </Pressable>
        <Text className={gym ? undefined : 'font-display font-bold'} style={gym ? [displayTitleStyle('name', 'condensed', colors.ink), { flexShrink: 1, fontSize: 25, lineHeight: 38 }] : { fontSize: 24, color: colors.ink }}>
          {t('progres.logWeight.title')}
        </Text>
      </View>

      <Animated.View entering={FadeInUp.duration(440)} style={{ flex: 1, gap: 20 }}>
        <View>
          <Text className="font-medium" style={{ fontSize: 14, marginBottom: 8, color: colors.ink2 }}>
            {t('progres.logWeight.kgLabel')}
          </Text>
          {/* Pulse hero input — big display weight value on translucent glass surface. */}
          <ProgresCard style={{ paddingHorizontal: 16, paddingVertical: 20, alignItems: 'center' }}>
            <TextInput
              value={kg}
              onChangeText={(v) => setKg(sanitizeNum(v.replace(',', '.'), true))}
              keyboardType="decimal-pad"
              placeholder={t('progres.logWeight.kgPlaceholder')}
              placeholderTextColor={colors.ink3}
              testID="weight-kg-input"
              accessibilityLabel={t('progres.logWeight.kgLabel')}
              className="font-display font-bold"
              style={{ width: '100%', textAlign: 'center', fontSize: 48, color: colors.ink }}
            />
            <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 2, marginTop: 6, color: colors.ink2 }}>
              kg
            </Text>
          </ProgresCard>
          {kgError && (
            <Text testID="weight-kg-error" accessibilityRole="alert" style={{ fontSize: 14, marginTop: 8, color: colors.emberInk }}>
              {kgError}
            </Text>
          )}
        </View>

        <View>
          <Text className="font-medium" style={{ fontSize: 14, marginBottom: 8, color: colors.ink2 }}>
            {t('progres.logWeight.dateLabel')}
          </Text>
          <TextInput
            value={date}
            onChangeText={setDate}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.ink3}
            testID="weight-date-input"
            accessibilityLabel={t('progres.logWeight.dateLabel')}
            style={{
              padding: 12,
              borderRadius: signed ? Math.min(sig.radius, 14) : 14,
              fontSize: 16,
              color: colors.ink,
              backgroundColor: colors.surface.panel,
              borderWidth: 1,
              borderColor: signed ? sig.edge : colors.line,
            }}
          />
          {dateError && (
            <Text testID="weight-date-error" accessibilityRole="alert" style={{ fontSize: 14, marginTop: 8, color: colors.emberInk }}>
              {dateError}
            </Text>
          )}
        </View>

        <Text style={{ fontSize: 14, lineHeight: 20, color: colors.ink2 }}>
          {t('progres.logWeight.helper')}
        </Text>

        <View style={{ flex: 1 }} />

        <SignatureButton
          testID="weight-save"
          label={t('progres.logWeight.saveCta')}
          disabled={!valid}
          onPress={handleSave}
          style={{ width: '100%' }}
        />
        <Pressable onPress={handleCancel} testID="weight-cancel" hitSlop={{ top: 3, bottom: 3 }} accessibilityRole="button" style={{ width: '100%', paddingVertical: 12, alignItems: 'center', minHeight: signed ? SIGNATURE_METRICS.minTouch : undefined, justifyContent: 'center' }}>
          <Text style={{ fontSize: 14, color: colors.ink3 }}>
            {t('progres.logWeight.cancelCta')}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}
