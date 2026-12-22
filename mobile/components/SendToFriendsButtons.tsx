// ══ SEND TO FRIENDS (RN port) — one "Trimite si lui <nume>" per friend ═════
// RN twin of src/react/components/SendToFriendsButtons.tsx, shared by PostSummary
// (right after a session) and the Istoric detail (forgot, or trained with someone
// not picked). The MANUAL copy of a finished session to a training friend (same
// partner lib: cachedFriends / wasSentToFriend / sendSessionToFriend). A friend it
// already went to reads "Trimis lui <nume>"; nothing renders without friends or
// with partner sync off; a session that came FROM a friend is never offered back,
// nor one to a friend who was in its live session (he saved his own).
// Call sites space it via `style` (web className). testIDs: send-to-friends /
// send-to-friend-{uid}.

import { useState } from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { Check, Send } from 'lucide-react-native';
import { t } from '../../src/i18n/index.js';
import {
  cachedFriends,
  partnerEnabled,
  sendSessionToFriend,
  wasSentToFriend,
} from '../../src/react/lib/partner';
import type { LastSessionSummary } from '../../src/react/stores/workoutStore';
import { PressScale } from './Press';
import { useTheme } from '../lib/theme';

export function SendToFriendsButtons({
  session,
  style,
}: {
  session: LastSessionSummary;
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element | null {
  const { colors } = useTheme();
  const friends = partnerEnabled() && !session.fromPartner ? cachedFriends().filter((f) => !session.liveWith?.includes(f.uid)) : [];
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
