// ══ SEND TO FRIENDS (RN port) ═══════════════════════════════════════════════
// RN twin of src/react/components/SendToFriendsButtons.tsx. One button per
// training friend to send a finished session to his account (partner lib, same
// cachedFriends / wasSentToFriend / sendSessionToFriend). Hidden when partner
// sync is off, the session came from a friend, or there are no friends.

import { useState } from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { Check, Send } from 'lucide-react-native';
import { t } from '../../../src/i18n/index.js';
import {
  cachedFriends,
  partnerEnabled,
  sendSessionToFriend,
  wasSentToFriend,
} from '../../../src/react/lib/partner';
import type { LastSessionSummary } from '../../../src/react/stores/workoutStore';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';

export function SendToFriendsButtons({
  session,
  style,
}: {
  session: LastSessionSummary;
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element | null {
  const { colors } = useTheme();
  const friends = partnerEnabled() && !session.fromPartner ? cachedFriends() : [];
  const [sent, setSent] = useState<ReadonlySet<string>>(
    () => new Set(friends.filter((f) => wasSentToFriend(session.ts, f.uid)).map((f) => f.uid)),
  );
  if (friends.length === 0) return null;
  return (
    <View testID="send-to-friends" style={[{ gap: 8 }, style]}>
      {friends.map((f) => {
        const done = sent.has(f.uid);
        const name = f.name || t('partner.fallbackName');
        return (
          <PressScale
            key={f.uid}
            testID={`send-to-friend-${f.uid}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: done }}
            disabled={done}
            onPress={() => {
              setSent((s) => new Set([...s, f.uid]));
              void sendSessionToFriend(session, f.uid);
            }}
            style={{
              width: '100%',
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.lineStrong,
              backgroundColor: colors.paper2,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              opacity: done ? 0.7 : 1,
            }}
          >
            {done ? <Check size={16} color={colors.ink} /> : <Send size={16} color={colors.ink} />}
            <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 16, color: colors.ink }}>
              {done ? t('partner.send.sent', { name }) : t('partner.send.cta', { name })}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
}
