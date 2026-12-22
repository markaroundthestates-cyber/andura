// ══ DELETE SET (RN port) — the "Sterge setul" action of the set-edit surface ══
// RN twin of src/react/components/DeleteSetControl.tsx: two-tap inline confirm, 48 dp targets.

import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { useTheme } from '../lib/theme';
import { SIGNATURE_METRICS } from './signature';
import { t } from '../../src/i18n/index.js';

interface DeleteSetControlProps {
  /** 1-based set number, for the copy. */
  n: number;
  /** The only set of a saved session: deleting it deletes the session. */
  lastOfSession?: boolean;
  startAsking?: boolean;
  onDelete: () => void;
  onKeep?: () => void;
}

const button = {
  minHeight: SIGNATURE_METRICS.minTouch,
  flexDirection: 'row',
  gap: 8,
  paddingHorizontal: 16,
  borderRadius: 12,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

export function DeleteSetControl({ n, lastOfSession = false, startAsking = false, onDelete, onKeep }: DeleteSetControlProps): React.JSX.Element {
  const { colors } = useTheme();
  const [asking, setAsking] = useState(startAsking);
  if (!asking) {
    return (
      <Pressable
        testID="set-delete-cta"
        accessibilityRole="button"
        accessibilityLabel={t('setDelete.ctaAria', { n })}
        onPress={() => setAsking(true)}
        style={[button, { width: '100%' }]}
      >
        <Trash2 size={16} color={colors.brickDark} />
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.brickDark }}>{t('setDelete.cta')}</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ width: '100%', gap: 8 }}>
      <Text testID="set-delete-question" style={{ fontSize: 14, color: colors.ink, textAlign: 'center' }}>
        {lastOfSession ? t('setDelete.lastSetQuestion') : t('setDelete.question', { n })}
      </Text>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Pressable
          testID="set-delete-keep"
          accessibilityRole="button"
          accessibilityLabel={t('setDelete.no')}
          onPress={() => { setAsking(false); onKeep?.(); }}
          style={[button, { flex: 1, backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.lineStrong }]}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t('setDelete.no')}</Text>
        </Pressable>
        <Pressable
          testID="set-delete-accept"
          accessibilityRole="button"
          accessibilityLabel={t('setDelete.ctaAria', { n })}
          onPress={onDelete}
          style={[button, { flex: 1, backgroundColor: colors.brick }]}
        >
          <Trash2 size={16} color={colors.onBrick} />
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onBrick }}>{t('setDelete.yes')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
