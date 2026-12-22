// RN twin of src/react/components/Antrenor/RejoinLine.tsx: the live session he left, still on,
// one tap back in (useRejoin.ts).
import { Pressable, Text } from 'react-native';
import { useRejoin } from '../../../src/react/lib/useRejoin';
import { t } from '../../../src/i18n/index.js';
import { goto } from '../../lib/nav';
import { useTheme } from '../../lib/theme';

export function RejoinLine(): React.JSX.Element | null {
  const { colors } = useTheme();
  const { left, rejoin } = useRejoin();
  if (!left) return null;
  return (
    <Pressable
      onPress={() => { void rejoin().then((ok) => { if (ok) goto('workout'); }); }}
      testID="live-rejoin"
      accessibilityRole="button"
      accessibilityLabel={t('live.rejoinAria', { name: left.plan.hostName })}
      style={{ minHeight: 48, justifyContent: 'center', marginBottom: 8 }}
    >
      <Text style={{ fontSize: 14, color: colors.ink2 }}>
        {t('live.stillOn', { name: left.plan.hostName })} · <Text style={{ fontWeight: '700', color: colors.brick }}>{t('live.rejoinCta')}</Text>
      </Text>
    </Pressable>
  );
}
