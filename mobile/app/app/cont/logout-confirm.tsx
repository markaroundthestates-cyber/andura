// ══ LOGOUT CONFIRM (RN port, W6b) ════════════════════════════════════════
// RN twin of src/react/routes/screens/cont/LogoutConfirm.tsx. ALL logic kept
// verbatim: §A007 authSignOut() token clear + H1 shared-device local-wipe
// (in-memory store resets + wipeUserDataOnLogout cloud-safe) + U-14 skip-auth
// reset. Only markup → ConfirmScreen scaffold. i18n keys + testIDs preserved.
// Navigation: web navigate()/gotoPath → the RN nav shim (gotoReplace to /auth,
// goto('settings-danger') for cancel).

import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { LogOut } from 'lucide-react-native';
import { useAppStore } from '../../../../src/react/stores/appStore';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { useNutritionStore } from '../../../../src/react/stores/nutritionStore';
import { useOnboardingStore } from '../../../../src/react/stores/onboardingStore';
import { useSettingsStore } from '../../../../src/react/stores/settingsStore';
import { useScheduleStore } from '../../../../src/react/stores/scheduleStore';
import { useProgresStore } from '../../../../src/react/stores/progresStore';
import { useAerobicStore } from '../../../../src/react/stores/aerobicStore';
import { useCoachStore } from '../../../../src/react/stores/coachStore';
import { signOut as authSignOut } from '../../../../src/auth.js';
import { signOutNativeGoogle } from '../../../lib/googleAuth';
import { wipeUserDataOnLogout } from '../../../../src/util/dataReset.js';
import { hasPendingPush, flushPendingPush, getUserPath } from '../../../../src/firebase.js';
import { hasPendingStorePushes, flushPendingStorePushes } from '../../../../src/react/lib/storeSync';
import { t } from '../../../../src/i18n/index.js';
import { ConfirmScreen } from '../../../components/cont/ConfirmScreen';
import { goto, gotoReplace } from '../../../lib/nav';
import { dark } from '../../../lib/tokens';
import { disableNativePush } from '../../../lib/nativePush';

// H1 shared-device PII leak fix — verbatim from web. Resets in-memory Zustand so
// the UI shows empty state immediately, then the authoritative localStorage +
// IndexedDB wipe (cloud untouched, A's RTDB backup survives for re-login).
function wipeLocalUserDataOnLogout(): void {
  try {
    useWorkoutStore.getState().reset();
    useWorkoutStore.getState().resetStreak();
    useWorkoutStore.setState({ lastSession: null, sessionsHistory: [] });
    useNutritionStore.getState().reset();
    useOnboardingStore.getState().reset();
    useSettingsStore.getState().reset();
    useScheduleStore.getState().resetWeekly();
    useProgresStore.getState().reset();
    useAerobicStore.getState().reset();
    useCoachStore.setState({ schedContext: 'workout', persona: 'gigica', reactivateDismissed: false });
    void wipeUserDataOnLogout();
  } catch {
    // Non-fatal — never block the sign-out + navigate on a wipe failure.
  }
}

// The wipe above drops every local copy, so anything not yet pushed to the account
// would be lost: flush first (bounded), and if the cloud is still owed data
// (offline), warn and ask before signing out (PWA LogoutConfirm parity).
const FLUSH_TIMEOUT_MS = 5000;
const owesCloud = (): boolean => hasPendingPush() || hasPendingStorePushes();
// global.css --danger (same as ConfirmScreen's danger accent).
const DANGER = '#ff7d6a';

export default function LogoutConfirm() {
  const setAuthenticated = useAppStore((s) => s.setAuthenticated);
  const setSkipAuth = useAppStore((s) => s.setSkipAuth);
  // "Incearca fara cont": nothing is in the cloud, so the wipe below loses everything.
  const [hasAccount] = useState(() => getUserPath() !== null);
  const [saving, setSaving] = useState(false);
  const [unsynced, setUnsynced] = useState(false);
  const savingRef = useRef(false);
  const cancelled = useRef(false);
  const signingOut = useRef(false);

  async function handleAccept(): Promise<void> {
    if (savingRef.current) return;
    if (!unsynced && owesCloud() && getUserPath()) {
      savingRef.current = true;
      setSaving(true);
      await Promise.race([
        Promise.all([flushPendingPush(), flushPendingStorePushes(true)]).catch(() => false),
        new Promise((r) => setTimeout(r, FLUSH_TIMEOUT_MS)),
      ]);
      savingRef.current = false;
      setSaving(false);
      if (cancelled.current) return;
      if (owesCloud()) {
        setUnsynced(true);
        return;
      }
    }
    await handleConfirm();
  }

  async function handleConfirm(): Promise<void> {
    // One sign-out at a time: a second tap while the token is being removed must not
    // run the wipe twice.
    if (signingOut.current) return;
    signingOut.current = true;
    // Unregister this phone's push token while still signed in (it would otherwise
    // keep receiving the old account's reminders). Bounded: sign-out never waits long.
    await Promise.race([disableNativePush(), new Promise((r) => setTimeout(r, 3000))]);
    if (cancelled.current) { signingOut.current = false; return; } // Cancel tapped meanwhile
    authSignOut();
    void signOutNativeGoogle();
    wipeLocalUserDataOnLogout();
    setAuthenticated(false);
    setSkipAuth(false);
    gotoReplace('auth');
  }

  function handleCancel(): void {
    cancelled.current = true;
    goto('settings-danger');
  }

  return (
    <ConfirmScreen
      testID="logout-confirm"
      title={t('confirm.logout.title')}
      backTestID="logout-confirm-back"
      onCancel={handleCancel}
      icon={<LogOut size={28} color={dark.ink} />}
      heading={t('confirm.logout.heading')}
      body={hasAccount
        ? [t('confirm.logout.body1'), t('confirm.logout.body2')]
        : [t('confirm.logout.noAccount1'), t('confirm.logout.noAccount2')]}
      acceptLabel={
        saving
          ? t('confirm.logout.savingCta')
          : unsynced
            ? t('confirm.logout.acceptAnywayCta')
            : t('confirm.logout.acceptCta')
      }
      acceptTestID="logout-confirm-accept"
      acceptVariant="danger"
      onAccept={() => { void handleAccept(); }}
      cancelLabel={t('confirm.logout.cancelCta')}
      cancelTestID="logout-confirm-cancel"
    >
      {unsynced && (
        <Text
          testID="logout-unsynced"
          accessibilityRole="alert"
          style={{ fontSize: 14, fontWeight: '600', color: DANGER, lineHeight: 21, marginBottom: 8, textAlign: 'center' }}
        >
          {t('confirm.logout.unsynced')}
        </Text>
      )}
    </ConfirmScreen>
  );
}
