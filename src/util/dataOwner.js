// Whose data this device holds. On its own so firebase.js can ask without importing the reset.

/**
 * localStorage marker recording which uid the local Tier-0 data currently
 * belongs to. Compared on every post-auth sync to detect an account switch.
 * Preserved across reset (PRESERVE_ON_RESET_KEYS) so the SAME user is not
 * re-wiped on their next login.
 */
export const DATA_OWNER_UID_KEY = 'data-owner-uid';

/** True when the local data belongs to an account other than `uid`. @param {string} uid */
export function ownedByAnother(uid) {
  try {
    const owner = localStorage.getItem(DATA_OWNER_UID_KEY);
    return owner !== null && owner !== uid;
  } catch { return false; }
}
