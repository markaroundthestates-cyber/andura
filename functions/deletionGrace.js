'use strict';

// Andura account-deletion 30-day grace purge - PURE logic (no I/O).
// `now` is always passed in so this module is fully testable via node --test.
//
// Client soft-delete (§56.5.2): "Sterge contul" writes
// `users/{uid}/account/deletionRequestedAt` (epoch ms) and wipes the LOCAL
// device only. The cloud node is retained for 30 days so the user can restore
// it by signing back in. This scheduled function is the BACKSTOP that performs
// the eventual hard purge once the grace window has elapsed.

// 30-day grace window in ms. Mirrors the client DELETION_GRACE_MS
// (src/react/lib/accountDeletion.ts) + auth.js buildSoftDeleteFlag.
const GRACE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Decide whether a single user's deletion marker is past the grace window.
 * Defensive: a malformed / missing / non-positive timestamp is NEVER treated as
 * due (we must never purge a user without an aged, well-formed marker).
 *
 * @param {unknown} accountNode value of users/{uid}/account
 * @param {number} now epoch ms
 * @returns {boolean} true only when a valid marker is >= GRACE_MS old
 */
function isDeletionDue(accountNode, now) {
  if (!accountNode || typeof accountNode !== 'object') return false;
  const raw = accountNode.deletionRequestedAt;
  // Number(true) is 1, i.e. an "aged" marker: only a number or a string of digits counts.
  const requestedAt = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof requestedAt !== 'number' || !Number.isFinite(requestedAt) || requestedAt <= 0) return false;
  // Guard against a clock-skew / future-dated marker: a negative age is never due.
  return now - requestedAt >= GRACE_MS;
}

/**
 * PURE selection: given the whole `users` snapshot value, return the list of
 * uids whose deletion marker has aged past the grace window. Skips any user
 * without a valid aged marker (no marker, malformed, or still within grace).
 *
 * @param {Record<string, unknown>|null|undefined} users users node value
 * @param {number} now epoch ms
 * @returns {string[]} uids to hard-delete
 */
function selectExpiredUids(users, now) {
  if (!users || typeof users !== 'object') return [];
  const due = [];
  for (const uid of Object.keys(users)) {
    const user = users[uid];
    if (!user || typeof user !== 'object') continue;
    if (isDeletionDue(user.account, now)) due.push(uid);
  }
  return due;
}

/** One non-empty RTDB key: no '/', nothing else the database refuses in a key. */
function isSafeKey(key) {
  // eslint-disable-next-line no-control-regex
  return typeof key === 'string' && key.length > 0 && key.length <= 768 && !/[.#$[\]/\x00-\x1f\x7f]/.test(key);
}

/** RTDB key for an email, as the rules and the client (partner.ts emailKey) compute it.
 *  Null when there is no usable email. */
function emailKey(email) {
  if (typeof email !== 'string') return null;
  const key = email.trim().toLowerCase().split('.').join(',');
  return key.includes('@') && isSafeKey(key) ? key : null;
}

/** [key, value] pairs of a node; none for a missing or malformed one. */
function entries(node) {
  return node && typeof node === 'object' ? Object.entries(node) : [];
}

function has(node, key) {
  return !!node && typeof node === 'object' && Object.hasOwn(node, key) && node[key] !== null;
}

/**
 * PURE: the multi-path update that erases what one user left OUTSIDE users/{uid} (that
 * node, with the marker, goes last: see accountPurge.js). In other people's nodes only
 * the entry keyed by the uid, or the message sent from it, is ever named.
 * Friends are found from THEIR side (whoever lists the uid), not from the user's own
 * list: that also covers a friend the user had already removed, and it does not depend
 * on data that may be gone.
 *
 * @param {string} uid
 * @param {unknown} email the account's verified email, null when unknown
 * @param {Record<string, any>} tree root nodes read for this run: users,
 *   partnerInbox, friendRequests, liveSessions, feedOwners
 * @returns {Record<string, null>}
 */
function outsideUpdates(uid, email, tree) {
  if (!isSafeKey(uid)) throw new Error('deletion-grace: unsafe uid');
  /** @type {Record<string, null>} */
  const updates = {};
  const drop = (...keys) => {
    if (keys.every(isSafeKey)) updates[keys.join('/')] = null;
  };

  // The user's own nodes.
  drop('partnerInbox', uid);
  drop('liveSessions', uid);
  drop('betaNotify', uid); // holds the email (betaNotify.ts)
  const ownKey = emailKey(email);
  if (ownKey) drop('friendRequests', ownKey);

  // Entries in other people's nodes. The user's own nodes are skipped: they go whole,
  // and an update may not name a path together with one inside it.
  for (const [fid, user] of entries(tree.users)) {
    if (fid !== uid && has(user && user.partners, uid)) drop('users', fid, 'partners', uid);
  }
  for (const [fid, inbox] of entries(tree.partnerInbox)) {
    if (fid === uid) continue;
    for (const [id, msg] of entries(inbox)) {
      if (msg && msg.from === uid) drop('partnerInbox', fid, id);
    }
  }
  for (const [host, live] of entries(tree.liveSessions)) {
    if (host === uid) continue;
    if (has(live && live.members, uid)) drop('liveSessions', host, 'members', uid);
    if (has(live && live.beats, uid)) drop('liveSessions', host, 'beats', uid);
  }
  for (const [key, requests] of entries(tree.friendRequests)) {
    if (key !== ownKey && has(requests, uid)) drop('friendRequests', key, uid);
  }

  // The public desktop feeds: every token the user claimed, plus the current one if it
  // predates the claims. users/{uid}/feedToken is written by its owner, so it proves
  // nothing: a feed claimed by, or in use at, another account stays.
  const tokens = entries(tree.feedOwners).filter(([, owner]) => owner === uid).map(([token]) => token);
  const current = has(tree.users, uid) ? tree.users[uid].feedToken : null;
  if (!has(tree.feedOwners, current)) tokens.push(current);
  for (const token of tokens) {
    if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) continue;
    drop('feedOwners', token);
    const usedElsewhere = entries(tree.users).some(([other, u]) => other !== uid && u && u.feedToken === token);
    if (!usedElsewhere) drop('feeds', token);
  }
  return updates;
}

module.exports = {
  GRACE_MS,
  isDeletionDue,
  selectExpiredUids,
  isSafeKey,
  emailKey,
  outsideUpdates,
};
