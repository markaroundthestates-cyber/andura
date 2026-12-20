// ══ SETTINGS FAQ (RN port, W6b) ══════════════════════════════════════════
// RN twin of src/react/routes/screens/cont/SettingsFaq.tsx. Static FAQ sections
// with chevron accordion expand. The FAQ const + sectionId/qKey/aKey structure +
// openId toggle logic + i18n keys + testIDs verbatim; markup → RN. Footer "ask
// support" link → goto('settings-support').

import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { BodyScroll } from '../../../components/cont/fields';
import { HelpCircle, ChevronRight, ChevronDown } from 'lucide-react-native';
import { t } from '../../../../src/i18n/index.js';
import { SubHeader } from '../../../components/SubHeader';
import { Kicker } from '../../../components/pulse/Kicker';
import { Card } from '../../../components/cont/fields';
import { goto } from '../../../lib/nav';
import { useTheme } from '../../../lib/theme';

interface FaqItem {
  qKey: string;
  aKey: string;
}

interface FaqSection {
  titleKey: string;
  sectionId: string;
  items: FaqItem[];
}

const FAQ: ReadonlyArray<FaqSection> = [
  {
    sectionId: 'training',
    titleKey: 'settings.faq.sections.training',
    items: [
      { qKey: 'settings.faq.items.trainingChangeProgram', aKey: 'settings.faq.items.trainingChangeProgramA' },
      { qKey: 'settings.faq.items.trainingSkipSession', aKey: 'settings.faq.items.trainingSkipSessionA' },
      { qKey: 'settings.faq.items.trainingProgress', aKey: 'settings.faq.items.trainingProgressA' },
    ],
  },
  {
    sectionId: 'account',
    titleKey: 'settings.faq.sections.account',
    items: [
      { qKey: 'settings.faq.items.accountPassword', aKey: 'settings.faq.items.accountPasswordA' },
      { qKey: 'settings.faq.items.accountMultiPhone', aKey: 'settings.faq.items.accountMultiPhoneA' },
      { qKey: 'settings.faq.items.accountDataLocation', aKey: 'settings.faq.items.accountDataLocationA' },
    ],
  },
  {
    sectionId: 'notifications',
    titleKey: 'settings.faq.sections.notifications',
    items: [
      { qKey: 'settings.faq.items.notificationsMissing', aKey: 'settings.faq.items.notificationsMissingA' },
    ],
  },
];

export default function SettingsFaq({ embedded = false }: { embedded?: boolean } = {}) {
  const { colors } = useTheme();
  const [openId, setOpenId] = useState<string | null>(null);

  function toggle(id: string): void {
    setOpenId((curr) => (curr === id ? null : id));
  }

  return (
    <View testID="settings-faq" style={embedded ? { backgroundColor: 'transparent' } : { flex: 1, backgroundColor: 'transparent' }}>
      {!embedded && (
        <SubHeader
          title={t('settings.faq.title')}
          onBack={() => goto('cont')}
          testIdBack="settings-faq-back"
        />
      )}

      <BodyScroll embedded={embedded} contentStyle={{ padding: 20 }}>
        <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 21, marginBottom: 16 }}>
          {t('settings.faq.header')}
        </Text>

        {FAQ.map((section) => (
          <View key={section.sectionId} style={{ marginBottom: 16 }}>
            <View style={{ marginBottom: 8 }}>
              <Kicker color={colors.ink3}>{t(section.titleKey)}</Kicker>
            </View>
            <Card>
              {section.items.map((item, idx) => {
                const id = `${section.sectionId}-${idx}`;
                const open = openId === id;
                const isLast = idx === section.items.length - 1;
                return (
                  <View key={id} style={isLast ? undefined : { borderBottomWidth: 1, borderBottomColor: colors.line }}>
                    <Pressable
                      testID={`faq-q-${id}`}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      onPress={() => toggle(id)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 }}
                    >
                      <HelpCircle size={20} color={colors.ink} />
                      <Text style={{ flex: 1, fontSize: 14, fontWeight: '500', color: colors.ink }}>{t(item.qKey)}</Text>
                      {open ? (
                        <ChevronDown size={20} color={colors.ink2} strokeWidth={1.6} />
                      ) : (
                        <ChevronRight size={20} color={colors.ink2} strokeWidth={1.6} />
                      )}
                    </Pressable>
                    {open && (
                      <View style={{ paddingHorizontal: 16, paddingBottom: 12, marginTop: -4 }}>
                        <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 21 }}>{t(item.aKey)}</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </Card>
          </View>
        ))}

        <Text style={{ fontSize: 12, color: colors.ink3, textAlign: 'center', marginTop: 24, lineHeight: 18 }}>
          {t('settings.faq.footerHint')}{' '}
          <Text
            onPress={() => goto('settings-support')}
            style={{ color: colors.brick, fontWeight: '500', textDecorationLine: 'underline' }}
          >
            {t('settings.faq.footerCtaLabel')}
          </Text>
          .
        </Text>
      </BodyScroll>
    </View>
  );
}
