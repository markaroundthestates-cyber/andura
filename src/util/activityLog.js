// The activity log's switch ("Improve my training"), on its own so firebase.js can ask
// without importing the log (react/lib/debugLog.ts owns the rest).

export const COLLECT_KEY = 'andura-behavior-collect';

/** This device's switch. Default ON: only an explicit 'false' turns it off. */
export function activityLogOn() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(COLLECT_KEY) !== 'false';
  } catch { return false; }
}

// The account whose old copy this phone deleted because of a switch from before the choice was
// synced: done once, or it would fight a device that sends its own log again.
export const OLD_COPY_DELETED_KEY = 'andura-activity-copy-deleted';

/**
 * The account's choice, this phone's or the cloud's, whichever was made last. Null = never
 * made since the choice is synced.
 * @param {any} cloud the `wv2/settings` data in the cloud @returns {boolean|null}
 */
export function newestActivityChoice(cloud) {
  let here;
  try { here = JSON.parse(localStorage.getItem('wv2-settings-store') ?? 'null')?.state; } catch { /* unreadable: the cloud's */ }
  const newest = (cloud?.fieldTs?.activityLog ?? 0) > (here?.fieldTs?.activityLog ?? 0) ? cloud : here;
  return typeof newest?.activityLog === 'boolean' ? newest.activityLog : null;
}

/**
 * This phone was switched off before the choice was synced, so nothing says when. The last row
 * it wrote does: a later row in the account comes from a device that still has the log on.
 * @param {any} copy the account's copy, id -> row @returns {Promise<boolean>} no such row
 */
export async function nobodyLoggedSince(copy) {
  try {
    const { allEvents } = await import('../storage/behaviorStore.js');
    const last = (await allEvents()).reduce((max, e) => Math.max(max, e.t), 0);
    return last > 0 && Object.values(copy).every((/** @type {any} */ e) => Number(e?.t) <= last);
  } catch { return false; }
}

/** Turned off for the whole account (the synced preference), not only on this device. */
export function activityLogOffForAccount() {
  try {
    return JSON.parse(localStorage.getItem('wv2-settings-store') ?? 'null')?.state?.activityLog === false;
  } catch { return false; }
}
