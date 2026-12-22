// ══ LIVE STRIP (RN port) — who you train with, where they are ══════════════
// RN twin of src/react/components/Workout/LiveStrip.tsx.

import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { Users } from 'lucide-react-native';
import { t } from '../../../src/i18n/index.js';
import { formatMMSS } from '../../../src/react/lib/format';
import type { LiveTraining } from '../../../src/react/routes/screens/antrenor/workout/useLiveTraining';
import { PulseCard } from '../pulse/PulseCard';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';

export function LiveStrip({
  live,
  myEngineName,
  canFollow,
  onFollow,
}: {
  live: LiveTraining;
  myEngineName: string;
  canFollow: (engineName: string, of?: string) => boolean;
  onFollow: (engineName: string, name: string, of?: string) => void;
}): React.JSX.Element | null {
  const { colors } = useTheme();
  const [now, setNow] = useState(() => Date.now());
  const resting = live.others.some(({ beat }) => (beat.restEndsAt ?? 0) > now);

  useEffect(() => {
    if (!resting) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [resting]);

  if (live.others.length === 0) return null;

  return (
    <View testID="live-strip" style={{ marginBottom: 16 }}>
      {live.cue && (
        <Text
          testID="live-cue"
          accessibilityLiveRegion="polite"
          style={{ fontSize: 14, fontWeight: '600', color: colors.olive, marginBottom: 6 }}
        >
          {t('live.yourTurn')}
        </Text>
      )}
      <View style={{ gap: 6 }}>
        {live.others.map(({ uid, beat }) => {
          const rest = (beat.restEndsAt ?? 0) - now;
          const follow = !beat.done && beat.engineName !== myEngineName && canFollow(beat.engineName, beat.of);
          return (
            <PulseCard
              key={uid}
              tight
              testID={`live-friend-${uid}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 }}
            >
              <Users size={15} color={colors.ink2} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.ink }}>
                {String(beat.name ?? '')}
              </Text>
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: colors.ink2 }}>
                {beat.done
                  ? t('live.done')
                  : t('live.at', {
                      exercise: beat.exName,
                      set: Math.min(beat.setIdx + 1, Math.max(beat.sets, 1)),
                      sets: beat.sets,
                    })}
                {!beat.done && rest > 0 ? ` · ${t('live.rest', { time: formatMMSS(Math.ceil(rest / 1000)) })}` : ''}
              </Text>
              {follow && (
                <PressScale
                  testID={`live-follow-${uid}`}
                  hitSlop={{ top: 16, bottom: 16, left: 8, right: 8 }}
                  accessibilityRole="button"
                  onPress={() => onFollow(beat.engineName, beat.exName, beat.of)}
                >
                  <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brick }}>
                    {t('live.follow')}
                  </Text>
                </PressScale>
              )}
            </PulseCard>
          );
        })}
      </View>
      {live.ended && (
        <Text testID="live-ended" style={{ fontSize: 12, color: colors.ink3, marginTop: 6 }}>
          {t('live.hostEnded')}
        </Text>
      )}
    </View>
  );
}
