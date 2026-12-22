// RN twin of src/react/components/Workout/TimeLeftSheet.tsx ("Plec in cateva minute").

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import { TIME_LEFT_CHOICES } from '../../../src/react/lib/timeLeft';
import { timeLeftLines, type TimeLeftSheetState } from '../../../src/react/routes/screens/antrenor/workout/useTimeLeft';
import { t } from '../../../src/i18n/index.js';

export function TimeLeftSheet({ sheet }: { sheet: TimeLeftSheetState }): React.JSX.Element | null {
  const { colors } = useTheme();
  const shapes = useSignatureShapes();
  const { open, minutes, choose, plan, cut, close, apply, undo } = sheet;
  if (!open) return null;

  const button = {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    marginBottom: 10,
    ...shapes.button,
  } as const;
  const quiet = { backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.lineStrong } as const;

  return (
    <OverlayModal onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID="time-left-backdrop"
          accessible={false}
          onPress={close}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <View
          testID="time-left-sheet"
          accessibilityViewIsModal
          style={{
            maxHeight: '85%',
            backgroundColor: colors.surface.sheet,
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            borderTopWidth: 1,
            borderColor: colors.line,
            ...shapes.sheet,
          }}
        >
          <ScrollView contentContainerStyle={{ paddingTop: 18, paddingHorizontal: 24, paddingBottom: 24 }}>
            <Text accessibilityRole="header" style={{ fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 12 }}>
              {t('workout.timeLeft.title')}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              {TIME_LEFT_CHOICES.map((n) => (
                <View key={n} style={{ flex: 1 }}>
                  <PressScale
                    testID={`time-left-${n}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: minutes === n }}
                    onPress={() => choose(n)}
                    style={{ ...button, ...quiet, ...(minutes === n ? { backgroundColor: colors.brick, borderColor: colors.brick } : {}) }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: '600', color: minutes === n ? colors.onBrick : colors.ink }}>
                      {t('workout.timeLeft.choice', { n })}
                    </Text>
                  </PressScale>
                </View>
              ))}
            </View>
            {plan && (
              <View testID="time-left-preview" accessibilityLiveRegion="polite" style={{ gap: 8, marginBottom: 16 }}>
                {timeLeftLines(plan).map((line) => (
                  <Text key={line} style={{ fontSize: 14, lineHeight: 20, color: colors.ink }}>{line}</Text>
                ))}
                {plan.changed && (
                  <Text style={{ fontSize: 12, lineHeight: 17, color: colors.ink2 }}>{t('workout.timeLeft.comesBack')}</Text>
                )}
              </View>
            )}
            {plan?.changed && (
              <PressScale testID="time-left-apply" accessibilityRole="button" onPress={apply} style={{ ...button, backgroundColor: colors.brick }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>{t('workout.timeLeft.apply')}</Text>
              </PressScale>
            )}
            {cut && (
              <PressScale testID="time-left-undo" accessibilityRole="button" onPress={undo} style={{ ...button, ...quiet }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{t('workout.timeLeft.undo')}</Text>
              </PressScale>
            )}
            <PressScale testID="time-left-close" accessibilityRole="button" onPress={close} style={{ ...button, marginBottom: 0 }}>
              <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('workout.timeLeft.back')}</Text>
            </PressScale>
          </ScrollView>
        </View>
      </View>
    </OverlayModal>
  );
}
