// ══ AJUTOR & DESPRE HUB ('/app/cont/ajutor-despre') ═════════════════════════
// RN twin of src/react/routes/screens/cont/hubs/AjutorDespre.tsx: ONE scroll
// stacking FAQ, Support and About (no segmented tabs — the PWA has none here).
import { ScrollView, View } from 'react-native';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { t } from '../../../../src/i18n/index.js';
import SettingsSupport from './settings-support';
import SettingsFaq from './settings-faq';
import SettingsAbout from './settings-about';

export default function AjutorDespre(): React.JSX.Element {
  return (
    <View testID="cont-ajutor-despre" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader
        title={t('cont.hubs.ajutorDespre.title')}
        onBack={() => goto('cont')}
        testIdBack="ajutor-despre-back"
      />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }}>
        <SettingsFaq embedded />
        <SettingsSupport embedded />
        <SettingsAbout embedded />
      </ScrollView>
    </View>
  );
}
