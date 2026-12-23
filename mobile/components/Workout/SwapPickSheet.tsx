// ══ SWAP PICK SHEET (RN port) — manual short pick-list + recoverable drop ═══
// RN twin of src/react/components/Workout/SwapPickSheet.tsx. Uses sibling
// backdrop Pressable (never nested Pressable) so Android Modal touch responder
// delivers taps reliably on every row.

import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import Animated from 'react-native-reanimated';
import { Check, Dumbbell, Trash2 } from 'lucide-react-native';
import type { SwapPickRow } from '../../../src/react/lib/substitution';
import { knownKgText } from '../../../src/react/lib/knownKg';
import { PulseCard } from '../pulse/PulseCard';
import { PressScale } from '../Press';
import { withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import { t } from '../../../src/i18n/index.js';

interface SwapPickSheetProps {
  open: boolean;
  muscleGroup: string;
  originalName: string;
  rows: readonly SwapPickRow[];
  onPick: (row: SwapPickRow) => void;
  onDrop: () => void;
  onClose: () => void;
}

export function SwapPickSheet({
  open,
  muscleGroup,
  originalName,
  rows,
  onPick,
  onDrop,
  onClose,
}: SwapPickSheetProps): React.JSX.Element | null {
  const { colors, isDark } = useTheme();
  const shapes = useSignatureShapes();
  const lastKg = useMemo(() => new Map(rows.map((r) => [r.engineName, knownKgText(r.engineName)])), [rows]);
  if (!open) return null;

  return (
    <OverlayModal onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID="swap-pick-sheet-backdrop"
          accessible={false}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <Animated.View>
          <View
            testID="swap-pick-sheet"
            accessibilityViewIsModal
            accessibilityLabel={t('workout.swap.pickTitle', { group: muscleGroup })}
            style={{
              maxHeight: 540,
              backgroundColor: colors.surface.sheet,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              borderTopWidth: 1,
              borderColor: colors.line,
              ...shapes.sheet,
              paddingTop: 18,
              paddingHorizontal: 20,
              paddingBottom: 26,
            }}
          >
            <View
              style={{
                alignSelf: 'center',
                width: 36,
                height: 4,
                borderRadius: 2,
                backgroundColor: colors.lineStrong,
                opacity: 0.45,
                marginBottom: 14,
              }}
            />
            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 4 }}>
              {t('workout.swap.pickTitle', { group: muscleGroup })}
            </Text>
            <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 16 }}>
              {t('workout.swap.pickSubtitle', { original: originalName })}
            </Text>

            {rows.length === 0 ? (
              <Text testID="swap-pick-empty" style={{ fontSize: 14, color: colors.ink2, marginBottom: 12 }}>
                {t('workout.swap.pickEmpty', { group: muscleGroup })}
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 310, marginBottom: 14 }} contentContainerStyle={{ gap: 8 }}>
                {rows.map((row, idx) => {
                  const isPre = row.prePick;
                  const note = [isPre ? t('workout.swap.pickRecommended') : row.isBodyweight ? t('workout.swap.pickBodyweight') : null, lastKg.get(row.engineName)].filter(Boolean).join(' · ');
                  return (
                    <PressScale
                      key={row.engineName}
                      testID={`swap-pick-row-${idx}`}
                      accessibilityRole="button"
                      onPress={() => onPick(row)}
                    >
                      {isPre ? (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 12,
                            padding: 12,
                            borderRadius: 14,
                            borderWidth: 1.5,
                            borderColor: colors.brick,
                            backgroundColor: withAlpha(colors.brick, 0.12),
                          }}
                        >
                          <Check size={18} color={colors.brick} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                              {row.displayName}
                            </Text>
                            <Text style={{ fontSize: 12, color: colors.ink3, marginTop: 2 }}>
                              {note}
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <PulseCard tight style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
                          {row.isBodyweight ? (
                            <Dumbbell size={18} color={colors.ink3} />
                          ) : (
                            <View style={{ width: 18, height: 18 }} />
                          )}
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '500', color: colors.ink }}>
                              {row.displayName}
                            </Text>
                            {note !== '' && (
                              <Text style={{ fontSize: 12, color: colors.ink3, marginTop: 2 }}>
                                {note}
                              </Text>
                            )}
                          </View>
                        </PulseCard>
                      )}
                    </PressScale>
                  );
                })}
              </ScrollView>
            )}

            <View style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 }}>
              <PressScale
                testID="swap-pick-drop"
                accessibilityRole="button"
                onPress={onDrop}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, ...shapes.button }}
              >
                <Trash2 size={18} color={colors.brickDark} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.brickDark }}>
                    {t('workout.swap.pickDrop')}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.ink3, marginTop: 2 }}>
                    {t('workout.swap.pickDropHint')}
                  </Text>
                </View>
              </PressScale>
              <PressScale
                testID="swap-pick-cancel"
                hitSlop={{ top: 4, bottom: 4 }}
                accessibilityRole="button"
                onPress={onClose}
                style={{ paddingVertical: 10, alignItems: 'center', marginTop: 4, ...shapes.button }}
              >
                <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('workout.swap.pickCancel')}</Text>
              </PressScale>
            </View>
          </View>
        </Animated.View>
      </View>
    </OverlayModal>
  );
}
