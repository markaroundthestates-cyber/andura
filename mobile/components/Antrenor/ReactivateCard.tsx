// ══ REACTIVATE CARD (RN port) — Win-Back Inactive >14 Zile ════════════════
// RN twin of src/react/components/Antrenor/ReactivateCard.tsx. Rendered when
// lastSession age > 14 days + not dismissed. Same testID (reactivate-icon) +
// i18n keys. Border uses the line-strong (warm interactive boundary) token.

import { View, Text } from 'react-native';
import { Hand } from 'lucide-react-native';
import type { LastSessionSummary } from '../../../src/react/stores/workoutStore';
import { CoachSurface } from './CoachSurface';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';
import { DP } from '../../../src/engine/dp.js';

// The engine eases a comeback only from this gap on; before it the plan resumes as it was.
const EASED_RETURN_DAYS = DP.RETURN_GAP_MIN_WEEKS * 7;

interface Props {
  lastSession: LastSessionSummary;
  onStart: () => void;
  onDismiss: () => void;
}

export function ReactivateCard({ lastSession, onStart, onDismiss }: Props): React.JSX.Element {
  const { colors } = useTheme();
  const daysAgo = Math.floor((Date.now() - lastSession.ts) / 86400000);
  return (
    <CoachSurface
      style={{ marginBottom: 16 }}
      inner={{ padding: 16 }}
      plainStyle={{ borderColor: colors.lineStrong }}
      accessibilityLabel={t('reactivate.title')}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <Hand size={20} color={colors.brick} testID="reactivate-icon" />
        <Text className="font-display" style={{ fontSize: 16, fontWeight: '700', color: colors.ink }}>
          {t('reactivate.title')}
        </Text>
      </View>
      <Text style={{ fontSize: 14, lineHeight: 21, color: colors.ink2 }}>
        {t(daysAgo >= EASED_RETURN_DAYS ? 'reactivate.body' : 'reactivate.bodyShort', { days: daysAgo })}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <PressScale
          onPress={onStart}
          style={{
            flex: 1,
            backgroundColor: colors.brick,
            borderRadius: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.paper }}>
            {t('reactivate.startCta')}
          </Text>
        </PressScale>
        <PressScale
          onPress={onDismiss}
          style={{
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 8,
            paddingHorizontal: 14,
            paddingVertical: 10,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: '500', color: colors.ink2 }}>
            {t('reactivate.dismissCta')}
          </Text>
        </PressScale>
      </View>
    </CoachSurface>
  );
}
