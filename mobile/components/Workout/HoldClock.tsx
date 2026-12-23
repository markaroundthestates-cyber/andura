// RN twin of src/react/components/Workout/HoldClock.tsx — the seconds and one big "Stop".

import { Text, View } from 'react-native';
import { Square } from 'lucide-react-native';
import { WorkoutCta } from './SignatureSurface';
import { useTheme } from '../../lib/theme';
import { useHoldClock, type HoldTimer } from '../../../src/react/routes/screens/antrenor/workout/useHoldTimer';
import { t } from '../../../src/i18n/index.js';

export function HoldClock({ timer }: { timer: HoldTimer }): React.JSX.Element {
  const { colors } = useTheme();
  const { seconds, past } = useHoldClock(timer);
  return (
    <View testID="hold-clock">
      <Text
        testID="hold-clock-seconds"
        className="font-display"
        style={{ fontSize: 72, lineHeight: 84, fontFamily: 'SpaceGrotesk-Bold', fontVariant: ['tabular-nums'], color: past ? colors.brickDark : colors.ink, textAlign: 'center' }}
      >
        {seconds}
      </Text>
      <Text testID="hold-clock-label" style={{ fontSize: 14, color: colors.ink2, textAlign: 'center', marginBottom: 14 }}>
        {t(past ? 'setLog.hold.held' : 'setLog.hold.left')}
      </Text>
      <WorkoutCta testID="hold-stop" label={t('setLog.hold.stop')} icon={<Square size={18} color={colors.onAccent} />} onPress={timer.stop} />
    </View>
  );
}
