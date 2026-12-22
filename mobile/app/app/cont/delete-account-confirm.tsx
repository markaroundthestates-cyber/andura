// ══ DELETE ACCOUNT CONFIRM (RN port, W6b) ════════════════════════════════
// RN twin of src/react/routes/screens/cont/DeleteAccountConfirm.tsx. §56.5.2
// soft-delete (30-day grace): writes the cloud deletionRequestedAt MARKER, wipes
// LOCAL (Tier 0 + Tier 1 IDB), signs out; the cloud copy is retained for the
// restore window (RestoreAccount handles the choice on next sign-in). §A016
// freshness gate + §A007 token clear + token/suppress ORDERING preserved
// VERBATIM (await marker+IDB BEFORE authSignOut; suppress flag after marker).
// The __suppressFirebaseSync writes route through kv (W1b) exactly like web.
//
// The wipe ends with a full Tier-0 namespace clear via `kv.clearAll()`
// (localStorage.clear() on web, MMKV clearAll() on native — CR-03), so no
// Tier-0 data lingers on the device after an account delete (GDPR Art. 17).

import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { logger } from '../../../../src/util/logger.js';
import { kv } from '../../../../src/storage/kv';
import { useAppStore } from '../../../../src/react/stores/appStore';
import { resetInMemoryStores } from '../../../../src/react/lib/resetStores';
import { clearAccountChoices } from '../../../../src/util/dataReset.js';
import { isAuthFresh, signOut as authSignOut, getAuthState } from '../../../../src/auth.js';
import { markAccountForDeletion, readDeletionMarker } from '../../../../src/react/lib/accountDeletion';
import { disableDesktopFeed } from '../../../../src/react/lib/desktopFeed';
import { withdrawShared } from '../../../../src/react/lib/partner';
import { t } from '../../../../src/i18n/index.js';
import { useTheme } from '../../../lib/theme';
import { ConfirmScreen } from '../../../components/cont/ConfirmScreen';
import { gotoReplace } from '../../../lib/nav';
import { disownHealthConnect } from '../../../lib/healthConnect';
import { disableNativePush } from '../../../lib/nativePush';

// §56.5.2 — upper bound on the awaited cloud marker WRITE (verbatim from web).
const REMOTE_MARK_TIMEOUT_MS = 8000;
const MARK_TIMED_OUT = Symbol('mark-timed-out');

function wipeAllLocalData(): void {
  try {
    // Every in-memory store (the weight log / progres included), as on web.
    resetInMemoryStores();
    // S-01 — full namespace clear (GDPR Art. 17) via the kv adapter so the WHOLE
    // Tier-0 keyspace is wiped on EVERY platform: localStorage.clear() on web,
    // MMKV clearAll() on native (CR-03). Previously the native branch was
    // typeof-guarded → MMKV survived an account delete (GDPR Art. 17 break).
    kv.clearAll();
    clearAccountChoices(); // the language and theme still in memory
    // RE-S-02 — persist the sync-suppression window ACROSS the clear. Routed via
    // kv (MMKV on native; firebase.js READS it via kv). Set AFTER the clear so a
    // stale syncToFirebase cannot recreate users/{uid} on the next boot.
    kv.setItem('__suppressFirebaseSyncUntil', String(Date.now() + 10000));
    disownHealthConnect();
  } catch (e) {
    logger.warn('[DeleteAccountConfirm] wipe failed:', e);
  }
}

async function wipeLocalDeviceDB(uid: string): Promise<void> {
  try {
    const dbModule = await import('../../../../src/storage/db');
    await dbModule.wipeUserDB(uid);
  } catch (e) {
    logger.warn('[DeleteAccountConfirm] Tier 1 IDB wipe failed:', e);
  }
}

export default function DeleteAccountConfirm() {
  const { colors } = useTheme();
  const setAuthenticated = useAppStore((s) => s.setAuthenticated);
  const [error, setError] = useState<string | null>(null);

  // The cloud steps take seconds: one run at a time, shown on the button.
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function handleConfirm(): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await deleteAccount();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function deleteAccount(): Promise<void> {
    setError(null);
    // §A016 — destructive action gate: require recent re-auth.
    if (!isAuthFresh()) {
      authSignOut();
      setAuthenticated(false);
      router.replace('/auth?reason=delete' as never);
      return;
    }
    // §56.5.2 — AWAIT the marker write (still-valid token) BEFORE authSignOut();
    // timeout-capped so a hung network can't trap the user. The delete only goes
    // ahead once the cloud holds the marker (a timed-out write is read back) and
    // the desktop feed is taken down: otherwise the phone would be wiped while the
    // account and its public feed live on. Surface a retry instead (PWA parity).
    const authState = getAuthState();
    if (authState?.uid) {
      let marked: boolean | typeof MARK_TIMED_OUT = await Promise.race([
        markAccountForDeletion(),
        new Promise<typeof MARK_TIMED_OUT>((resolve) =>
          setTimeout(() => resolve(MARK_TIMED_OUT), REMOTE_MARK_TIMEOUT_MS),
        ),
      ]);
      if (marked === MARK_TIMED_OUT) marked = (await readDeletionMarker().catch(() => null)) !== null;
      if (marked !== true) {
        logger.warn('[DeleteAccountConfirm] marker write failed — aborting delete, surfacing retry');
        setError(t('confirm.deleteAccount.errorRetry'));
        return;
      }
      const feedOff = await Promise.race([
        disableDesktopFeed(),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), REMOTE_MARK_TIMEOUT_MS)),
      ]);
      if (!feedOff) {
        logger.warn('[DeleteAccountConfirm] desktop feed not taken down — aborting delete, surfacing retry');
        setError(t('confirm.deleteAccount.errorRetry'));
        return;
      }
      await withdrawShared();
      // This phone stops getting the account's notifications now (a restore registers it again).
      await disableNativePush();
      await wipeLocalDeviceDB(authState.uid);
    }
    // Suppress AFTER the marker write (fbPatchUserChild early-returns when set),
    // before the local wipe (DB.set debounce can't push a stale tree). firebase.js
    // reads the in-memory flag off `window` (RN polyfills global.window) AND the
    // persisted kv marker set in wipeAllLocalData — set both, like web.
    if (typeof window !== 'undefined') {
      (window as { _suppressFirebaseSync?: boolean })._suppressFirebaseSync = true;
    }
    wipeAllLocalData();
    authSignOut();
    setAuthenticated(false);
    gotoReplace('auth');
  }

  function handleCancel(): void {
    gotoReplace('settings-danger');
  }

  return (
    <ConfirmScreen
      testID="delete-account-confirm"
      title={t('confirm.deleteAccount.title')}
      backTestID="delete-confirm-back"
      onCancel={handleCancel}
      dangerHeader
      icon={<Trash2 size={28} color={colors.brickDark} />}
      dangerDisc
      heading={t('confirm.deleteAccount.heading')}
      body={[t('confirm.deleteAccount.body1'), t('confirm.deleteAccount.body2')]}
      acceptLabel={busy ? t('confirm.deleteAccount.busyCta') : t('confirm.deleteAccount.acceptCta')}
      acceptTestID="delete-confirm-accept"
      acceptVariant="danger"
      onAccept={() => { void handleConfirm(); }}
      cancelLabel={t('confirm.deleteAccount.cancelCta')}
      cancelTestID="delete-confirm-cancel"
      busy={busy}
    >
      {error && (
        <Text
          testID="delete-confirm-error"
          accessibilityRole="alert"
          style={{ fontSize: 14, color: colors.brickDark, lineHeight: 21, marginTop: 12, textAlign: 'center' }}
        >
          {error}
        </Text>
      )}
    </ConfirmScreen>
  );
}
