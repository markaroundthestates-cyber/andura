// The activity log's switch ("Improve my training"), on its own so firebase.js can ask
// without importing the log (react/lib/debugLog.ts owns the rest).

export const COLLECT_KEY = 'andura-behavior-collect';

/** This device's switch. Default ON: only an explicit 'false' turns it off. */
export function activityLogOn() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(COLLECT_KEY) !== 'false';
  } catch { return false; }
}

/** Turned off for the whole account (the synced preference), not only on this device. */
export function activityLogOffForAccount() {
  try {
    return JSON.parse(localStorage.getItem('wv2-settings-store') ?? 'null')?.state?.activityLog === false;
  } catch { return false; }
}
