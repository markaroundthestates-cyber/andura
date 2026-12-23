// RN twin of src/react/components/Workout/LateSetSheet.tsx ("Am uitat un set").

import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import { SetLogInput } from './SetLogInput';
import { SetRatingButtons } from './SetRatingButtons';
import { MoveSetControl } from './MoveSetControl';
import { isAssisted } from '../../../src/engine/dp/assistedLift.js';
import { isPerHandLoad } from '../../../src/react/lib/exerciseDisplay';
import type { LateSetSheetState } from '../../../src/react/routes/screens/antrenor/workout/useLateSet';
import type { MoveSet } from '../../../src/react/routes/screens/antrenor/workout/useMoveSet';
import { t } from '../../../src/i18n/index.js';

export function LateSetSheet({ sheet, moves }: { sheet: LateSetSheetState; moves: MoveSet }): React.JSX.Element | null {
  const { colors } = useTheme();
  const shapes = useSignatureShapes();
  const { lift, others, choose, numbers, change, kgStep, error, add, close } = sheet;
  const [picked, setPicked] = useState<{ ex: string; idx: number } | null>(null);
  if (!lift) return null;
  const targets = moves.targets(lift.slot);
  const moving = picked?.ex === lift.engineName && lift.sets[picked.idx] ? picked.idx : null;
  const row = { minHeight: 48, justifyContent: 'center', borderRadius: 14, marginTop: 8, ...shapes.button } as const;

  return (
    <OverlayModal onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID="late-set-backdrop"
          accessible={false}
          onPress={close}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <View
          testID="late-set-sheet"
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
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 18, paddingHorizontal: 16, paddingBottom: 24 }}>
            <Text style={{ fontSize: 13, color: colors.ink2 }}>{t('workout.lateSet.title')}</Text>
            <Text testID="late-set-lift" accessibilityRole="header" style={{ fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 12 }}>
              {lift.name}
            </Text>
            <SetLogInput
              key={lift.engineName}
              mode="editable"
              kg={numbers.kg}
              reps={numbers.reps}
              durationSec={numbers.durationSec}
              onKgChange={(kg) => change({ kg })}
              onRepsChange={(reps) => change({ reps })}
              onDurationChange={(durationSec) => change({ durationSec })}
              metricType={lift.metricType}
              isBodyweight={lift.isBodyweight}
              perHandLoad={isPerHandLoad(lift.engineName)}
              assisted={isAssisted(lift.engineName)}
              {...(lift.isBodyweight ? {} : { kgStep })}
            />
            {error !== null && (
              <Text testID="late-set-error" accessibilityRole="alert" style={{ fontSize: 13, color: colors.brickDark, marginBottom: 8 }}>{error}</Text>
            )}
            <SetRatingButtons onRate={add} />
            {others.length > 0 && (
              <Text style={{ fontSize: 13, color: colors.ink2, marginTop: 14 }}>{t('workout.lateSet.other')}</Text>
            )}
            {others.map((o) => (
              <PressScale
                key={o.engineName}
                testID={`late-set-other-${o.engineName}`}
                accessibilityRole="button"
                onPress={() => choose(o)}
                style={{ ...row, paddingHorizontal: 14, backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.lineStrong }}
              >
                <Text style={{ fontSize: 15, fontWeight: '600', color: colors.ink }}>{o.name}</Text>
              </PressScale>
            ))}
            {targets.length > 0 && lift.sets.length > 0 && (
              <View style={{ marginTop: 14, gap: 8 }}>
                <Text style={{ fontSize: 13, color: colors.ink2 }}>{t('workout.moveSet.logged')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {lift.sets.map((h, i) => (
                    <PressScale
                      key={i}
                      testID={`late-set-logged-${i}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: moving === i }}
                      onPress={() => setPicked({ ex: lift.engineName, idx: i })}
                      style={{ minHeight: 48, minWidth: 48, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: moving === i ? colors.brick : colors.lineStrong, backgroundColor: colors.paper2, ...shapes.button }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{lift.metricType !== 'reps' ? `${h.durationSec ?? 0} s` : lift.isBodyweight ? `×${h.reps}` : `${h.kg}×${h.reps}`}</Text>
                    </PressScale>
                  ))}
                </View>
                {moving !== null && (
                  <MoveSetControl
                    startOpen
                    targets={targets}
                    onMove={(to) => {
                      setPicked(null);
                      close();
                      moves.move(lift.slot, moving, to);
                    }}
                  />
                )}
              </View>
            )}
            <PressScale testID="late-set-close" accessibilityRole="button" onPress={close} style={{ ...row, alignItems: 'center' }}>
              <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('workout.timeLeft.back')}</Text>
            </PressScale>
          </ScrollView>
        </View>
      </View>
    </OverlayModal>
  );
}
