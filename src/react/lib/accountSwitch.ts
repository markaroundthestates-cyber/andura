// Signing in over another account's data wipes that data (reactBoot runPostAuthSync ->
// enforceDataOwner). Asked before the new session is stored, so "no" leaves the first
// account and its data as they were, also when the app is killed with the question open.
import { getAuthState } from '../../auth.js';
import { hasPendingPush, flushPendingPush } from '../../firebase.js';
import { DATA_OWNER_UID_KEY, ownedByAnother } from '../../util/dataOwner.js';
import { unsentNodes } from '../../util/unsent.js';
import { hasPendingStorePushes, flushPendingStorePushes } from './storeSync';
import { runPostAuthSync } from './reactBoot';

const FLUSH_TIMEOUT_MS = 5000;

/** May `uid` take over this device? `ask` is called only when unsent data would be lost. */
export async function confirmAccountSwitch(uid: string, ask: () => Promise<boolean>): Promise<boolean> {
  if (!ownedByAnother(uid)) return true;
  const owner = localStorage.getItem(DATA_OWNER_UID_KEY);
  // By the owner's path too: after a session died nobody is signed in to ask about.
  const owes = (): boolean => hasPendingPush() || hasPendingStorePushes() || unsentNodes(`users/${owner}`).length > 0;
  if (!owes()) return true;
  if (getAuthState()?.uid === owner) {
    // Still signed in: send it first, as the sign-out does. The page may have just loaded
    // for this sign-in, and nothing is sent before the account was read.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      runPostAuthSync().then(() => Promise.all([flushPendingPush(), flushPendingStorePushes(true)])).catch(() => false),
      new Promise((r) => { timer = setTimeout(r, FLUSH_TIMEOUT_MS); }),
    ]);
    clearTimeout(timer);
    if (!owes()) return true;
  }
  return ask();
}
