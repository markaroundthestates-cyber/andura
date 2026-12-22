// The question before another account takes over a phone that still holds unsent data
// (src/react/lib/accountSwitch.ts). Shared by the two sign-in screens.
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { UserRound } from 'lucide-react-native';
import { confirmAccountSwitch } from '../../../src/react/lib/accountSwitch';
import { t } from '../../../src/i18n/index.js';
import { useTheme } from '../../lib/theme';
import { ConfirmScreen } from './ConfirmScreen';

type Answer = (go: boolean) => void;

/** `question` is the screen to show instead of the caller's own while it is not null. */
export function useSwitchConfirm(): { confirmSwitch: (uid: string) => Promise<boolean>; question: React.JSX.Element | null } {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const confirmSwitch = useCallback((uid: string) => confirmAccountSwitch(uid, () => new Promise<boolean>((resolve) => {
    setAnswer(() => (go: boolean) => { setAnswer(null); resolve(go); });
  })), []);
  return { confirmSwitch, question: answer ? <Question answer={answer} /> : null };
}

function Question({ answer }: { answer: Answer }): React.JSX.Element {
  const { colors } = useTheme();
  // The phone's Back button is a no.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { answer(false); return true; });
    return () => sub.remove();
  }, [answer]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ConfirmScreen
        testID="switch-account"
        title={t('confirm.switchAccount.title')}
        backTestID="switch-account-back"
        onCancel={() => answer(false)}
        icon={<UserRound size={28} color={colors.ink} />}
        heading={t('confirm.switchAccount.heading')}
        body={[t('confirm.switchAccount.body')]}
        acceptLabel={t('confirm.switchAccount.acceptCta')}
        acceptTestID="switch-account-accept"
        acceptVariant="danger"
        onAccept={() => answer(true)}
        cancelLabel={t('confirm.logout.cancelCta')}
        cancelTestID="switch-account-cancel"
      >
        <Text
          accessibilityRole="alert"
          style={{ fontSize: 14, fontWeight: '600', color: colors.brickDark, lineHeight: 21, marginBottom: 8, textAlign: 'center' }}
        >
          {t('confirm.switchAccount.unsynced')}
        </Text>
      </ConfirmScreen>
    </SafeAreaView>
  );
}
