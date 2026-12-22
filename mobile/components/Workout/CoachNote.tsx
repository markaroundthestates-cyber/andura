// ══ COACH NOTE (RN port) — in-session brain note (volt card) ══════════════
// RN twin of src/react/components/Workout/CoachNote.tsx. The shared volt-tinted
// "Brain" note shell used by the insession-adjust-notice + baseline-note in the
// log zone. The parent decides WHICH note to show (mutually-exclusive gating);
// this is the shell. testID passed through verbatim.

import { Pressable, View, Text } from 'react-native';
import { Brain } from 'lucide-react-native';
import { withAlpha } from '../../lib/tokens';
import { useTheme } from '../../lib/theme';
import { useSignature } from '../signature';

interface CoachNoteProps {
  testID: string;
  message: string;
  actions?: ReadonlyArray<{ id: string; label: string; onPress: () => void }>;
}

export function CoachNote({ testID, message, actions = [] }: CoachNoteProps): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  return (
    <View
      testID={testID}
      accessibilityRole="text"
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        padding: 12,
        marginBottom: 12,
        borderRadius: sig.shape === 'plain' ? 16 : Math.max(sig.radius, 2),
        backgroundColor: colors.surface.base,
        borderWidth: 1,
        borderColor: withAlpha(colors.accent.volt, 0.32),
      }}
    >
      <Brain size={16} color={colors.accent.voltDeep} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text className="font-serif" style={{ fontStyle: 'italic', fontSize: 14, color: colors.ink }}>
          {message}
        </Text>
        {actions.map((action) => (
          <Pressable
            key={action.id}
            testID={`${testID}-${action.id}`}
            accessibilityRole="button"
            onPress={action.onPress}
            style={{ minHeight: 48, justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 14, fontWeight: '600', textDecorationLine: 'underline', color: colors.ink }}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
