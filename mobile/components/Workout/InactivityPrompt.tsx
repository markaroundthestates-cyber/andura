// ══ INACTIVITY PROMPT (RN port) — soft idle re-engage ═════════════════════
// RN twin of src/react/components/Workout/InactivityPrompt.tsx.

import { View, Text } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { Clock } from 'lucide-react-native';
import { PressScale } from '../Press';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import { t } from '../../../src/i18n/index.js';

interface InactivityPromptProps {
  open: boolean;
  onContinue: () => void;
  onSaveExit: () => void;
}

export function InactivityPrompt({ open, onContinue, onSaveExit }: InactivityPromptProps): React.JSX.Element | null {
  const { colors, isDark } = useTheme();
  const shapes = useSignatureShapes();
  const reduced = useReducedMotion();
  if (!open) return null;
  return (
    <Animated.View
      entering={reduced ? undefined : SlideInDown.duration(300)}
      testID="inactivity-prompt"
      accessibilityRole="alert"
      style={{
        position: 'absolute',
        left: 14,
        right: 14,
        bottom: 14,
        zIndex: 50,
        // Opaque: Android elevation on a translucent fill paints a dark frame.
        backgroundColor: colors.surface.solid,
        borderWidth: 1.5,
        borderColor: colors.brick,
        borderRadius: 18,
        padding: 16,
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 18,
        elevation: 10,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <Clock size={16} color={colors.brick} />
        <Text testID="inactivity-prompt-title" style={{ fontWeight: '700', color: colors.ink }}>
          {t('inactivity.title')}
        </Text>
      </View>
      <Text testID="inactivity-prompt-body" style={{ fontSize: 14, color: colors.ink2, marginBottom: 12 }}>
        {t('inactivity.body')}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PressScale
          testID="inactivity-continue"
          hitSlop={{ top: 5, bottom: 5 }}
          accessibilityRole="button"
          onPress={onContinue}
          style={{ flex: 1, backgroundColor: colors.brick, borderRadius: 10, paddingVertical: 10, ...shapes.button }}
        >
          <Text style={{ textAlign: 'center', fontSize: 14, fontWeight: '600', color: colors.onBrick }}>
            {t('inactivity.continueCta')}
          </Text>
        </PressScale>
        <PressScale
          testID="inactivity-save-exit"
          hitSlop={{ top: 5, bottom: 5 }}
          accessibilityRole="button"
          onPress={onSaveExit}
          style={{ borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, ...shapes.button }}
        >
          <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink2 }}>{t('inactivity.saveExitCta')}</Text>
        </PressScale>
      </View>
    </Animated.View>
  );
}
