// ══ AJUTOR & DESPRE HUB ('/app/cont/ajutor-despre') ═════════════════════════
import { useState } from 'react';
import { View, Text } from 'react-native';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';
import SettingsSupport from './settings-support';
import SettingsFaq from './settings-faq';
import SettingsAbout from './settings-about';

type Tab = 'support' | 'faq' | 'about';

export default function AjutorDespre(): React.JSX.Element {
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>('support');

  return (
    <View testID="cont-ajutor-despre" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader
        title={t('cont.rows.ajutorDespre')}
        onBack={() => goto('cont')}
        testIdBack="ajutor-despre-back"
      />
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <View
          style={{
            flexDirection: 'row',
            gap: 4,
            padding: 4,
            borderRadius: 999,
            backgroundColor: 'rgba(16, 20, 34, 0.76)',
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          {([
            { id: 'support' as const, label: t('settings.support.title') },
            { id: 'faq' as const, label: t('settings.faq.title') },
            { id: 'about' as const, label: t('settings.about.title') },
          ]).map((seg) => {
            const active = tab === seg.id;
            return (
              <PressScale
                key={seg.id}
                testID={`hub-tab-${seg.id}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(seg.id)}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  paddingHorizontal: 8,
                  borderRadius: 999,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: active ? colors.brick : 'transparent',
                }}
              >
                <Text
                  numberOfLines={1}
                  className="font-mono font-semibold"
                  style={{ fontSize: 11, color: active ? colors.onAccent : colors.ink2 }}
                >
                  {seg.label}
                </Text>
              </PressScale>
            );
          })}
        </View>
      </View>
      <View style={{ flex: 1 }}>
        {tab === 'support' ? (
          <SettingsSupport embedded />
        ) : tab === 'faq' ? (
          <SettingsFaq embedded />
        ) : (
          <SettingsAbout embedded />
        )}
      </View>
    </View>
  );
}
