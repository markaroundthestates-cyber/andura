// ══ SCREEN PLACEHOLDER (Wave 2) ════════════════════════════════════════════
// Wave 2 builds the NAV SKELETON only — real screen bodies are later waves. Each
// route renders this with its screen name + canonical route, so the tree is
// navigable + visually labelled while the actual content is ported. Styled with
// Pulse tokens so the shell already reads on-brand. testID exposes the screen for
// nav-shell assertions.

import { View, Text } from 'react-native';
import { useTheme } from '../lib/theme';

export function Placeholder({ name, route }: { name: string; route: string }) {
  const { colors } = useTheme();
  return (
    <View
      testID={`screen-${route}`}
      className="flex-1 items-center justify-center"
      style={{ backgroundColor: colors.paper, padding: 24, gap: 8 }}
    >
      <Text className="font-display text-2xl font-bold" style={{ color: colors.brick }}>{name}</Text>
      <Text className="font-mono" style={{ fontSize: 12, color: colors.ink2 }}>
        {route}
      </Text>
    </View>
  );
}
