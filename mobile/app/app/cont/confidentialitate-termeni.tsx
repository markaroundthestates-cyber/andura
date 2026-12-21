// ══ CONFIDENTIALITATE & TERMENI HUB ('/app/cont/confidentialitate-termeni') ═
import { useState } from 'react';
import { View, Text } from 'react-native';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';
import SettingsPrivacy from './settings-privacy';
import SettingsTerms from './settings-terms';

type Tab = 'privacy' | 'terms';

export default function ConfidentialitateTermeni(): React.JSX.Element {
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>('privacy');

  return (
    <View testID="cont-confidentialitate-termeni" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader
        title={t('cont.hubs.confidentialitateTermeni.title')}
        onBack={() => goto('cont')}
        testIdBack="confidentialitate-termeni-back"
      />
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <View
          accessibilityRole="tablist"
          accessibilityLabel={t('cont.hubs.confidentialitateTermeni.segAria')}
          style={{
            flexDirection: 'row',
            gap: 4,
            padding: 4,
            borderRadius: 999,
            backgroundColor: colors.surface.panel,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          {([
            { id: 'privacy' as const, label: t('cont.hubs.confidentialitateTermeni.segConfidentialitate') },
            { id: 'terms' as const, label: t('cont.hubs.confidentialitateTermeni.segTermeni') },
          ]).map((seg) => {
            const active = tab === seg.id;
            return (
              <PressScale
                key={seg.id}
                testID={`hub-tab-${seg.id}`}
                hitSlop={{ top: 8, bottom: 8 }}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(seg.id)}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  paddingHorizontal: 10,
                  borderRadius: 999,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: active ? colors.brick : 'transparent',
                }}
              >
                <Text
                  numberOfLines={1}
                  className="font-mono font-semibold"
                  style={{ fontSize: 11.5, color: active ? colors.onBrick : colors.ink2 }}
                >
                  {seg.label}
                </Text>
              </PressScale>
            );
          })}
        </View>
      </View>
      <View style={{ flex: 1 }}>
        {tab === 'privacy' ? <SettingsPrivacy embedded /> : <SettingsTerms embedded />}
      </View>
    </View>
  );
}
