// ══ RESUME SESSION CARD (RN port) — Mid-Session Recovery ══════════════════
// RN twin of src/react/components/Antrenor/ResumeSessionCard.tsx. Avoids nested
// Pressables so Android taps on Discard never bubble into Resume.

import { View, Text, Pressable } from 'react-native';
import { PlayCircle } from 'lucide-react-native';
import type { PausedSession } from '../../../src/react/stores/workoutStore';
import { PAUSED_SESSION_UNTITLED } from '../../../src/react/stores/workoutStore';
import { CoachSurface } from './CoachSurface';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

interface Props {
  snapshot: PausedSession;
  onResume: () => void;
  onDiscard: () => void;
}

export function ResumeSessionCard({ snapshot, onResume, onDiscard }: Props): React.JSX.Element {
  const { colors } = useTheme();
  const minutesAgo = Math.max(1, Math.floor((Date.now() - snapshot.sessionStart) / 60000));
  const displayTitle =
    snapshot.title === PAUSED_SESSION_UNTITLED ? t('resumeSession.untitledMarker') : snapshot.title;
  return (
    <CoachSurface
      testID="resume-session-card"
      style={{ marginBottom: 16 }}
      inner={{ padding: 16 }}
      plainStyle={{ borderWidth: 1.5, borderColor: colors.brick }}
    >
      <Pressable
        onPress={onResume}
        accessibilityRole="button"
        accessibilityLabel={t('resumeSession.title')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <PlayCircle size={24} color={colors.brick} testID="resume-session-icon" />
        <View style={{ flex: 1 }}>
          <Text
            className="font-mono uppercase"
            style={{ fontSize: 11, letterSpacing: 1, color: colors.brick }}
          >
            {t('resumeSession.title')}
          </Text>
          <Text className="font-display" style={{ fontSize: 16, fontWeight: '700', color: colors.ink, marginTop: 2 }}>
            {displayTitle}
          </Text>
          <Text style={{ fontSize: 14, color: colors.ink2, marginTop: 2 }}>
            {t('resumeSession.metaLine', { n: snapshot.exIdx + 1, min: minutesAgo })}
          </Text>
        </View>
      </Pressable>
      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          marginTop: 10,
          paddingTop: 10,
          borderTopWidth: 1,
          borderTopColor: colors.line,
        }}
      >
        <PressScale
          testID="resume-session-resume"
          hitSlop={{ top: 6, bottom: 6 }}
          accessibilityRole="button"
          onPress={onResume}
          style={{
            flex: 1,
            backgroundColor: colors.brick,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 9,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onBrick }}>
            {t('resumeSession.resumeCta')}
          </Text>
        </PressScale>
        <PressScale
          testID="resume-session-discard"
          hitSlop={{ top: 6, bottom: 6 }}
          accessibilityRole="button"
          onPress={onDiscard}
          style={{
            borderWidth: 1,
            borderColor: colors.lineStrong,
            borderRadius: 10,
            paddingHorizontal: 14,
            paddingVertical: 9,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink2 }}>
            {t('resumeSession.discardCta')}
          </Text>
        </PressScale>
      </View>
    </CoachSurface>
  );
}
