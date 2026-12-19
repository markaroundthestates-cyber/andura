// ══ SEND TO FRIENDS (RN port) — one "Trimite si lui <nume>" per friend ═════
// RN twin of src/react/components/SendToFriendsButtons.tsx. The MANUAL copy of a
// finished session to a training friend (the automatic copy was dropped when
// live sessions landed). A friend it already went to reads "Trimis lui <nume>";
// nothing renders without friends; a session that came FROM a friend is never
// offered back. testIDs kept (send-to-friends / send-to-friend-{uid}).

import { useState } from 'react';
import { View, Text } from 'react-native';
import { Check, Send } from 'lucide-react-native';
import { cachedFriends, partnerEnabled, sendSessionToFriend, wasSentToFriend } from '../../../src/react/lib/partner';
import type { LastSessionSummary } from '../../../src/react/stores/workoutStore';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

export function SendToFriendsButtons({ session }: { session: LastSessionSummary }): React.JSX.Element | null {
  const { colors } = useTheme();
  const friends = partnerEnabled() && !session.fromPartner ? cachedFriends() : [];
  const [sent, setSent] = useState<ReadonlySet<string>>(
    () => new Set(friends.filter((f) => wasSentToFriend(session.ts, f.uid)).map((f) => f.uid)),
  );
  if (friends.length === 0) return null;
  return (
    <View testID="send-to-friends" style={{ gap: 8, marginBottom: 8 }}>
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
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.lineStrong,
              backgroundColor: colors.paper2,
              opacity: done ? 0.7 : 1,
            }}
          >
            {done ? <Check size={16} color={colors.ink} /> : <Send size={16} color={colors.ink} />}
            <Text style={{ fontSize: 15, fontWeight: '600', color: colors.ink }}>
              {done ? t('partner.send.sent', { name }) : t('partner.send.cta', { name })}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
}
