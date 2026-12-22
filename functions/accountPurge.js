'use strict';

// Andura account-deletion purge - the I/O steps, with the database, auth and logger
// passed in (index.js wires the real ones), so every step runs under node --test.
// What gets deleted is decided by the pure functions in ./deletionGrace.js.

const { isDeletionDue, selectExpiredUids, isSafeKey, outsideUpdates } = require('./deletionGrace');

// Read whole, once per run and only on a day when an account is due.
const SHARED_NODES = ['partnerInbox', 'friendRequests', 'liveSessions', 'feedOwners'];

async function read(db, path) {
  return (await db.ref(path).once('value')).val();
}

/** The account's email, only when verified: the rules give friendRequests/{emailKey}
 *  to a verified email alone. Null when the Auth account is already gone. */
async function verifiedEmail(auth, uid) {
  try {
    const user = await auth.getUser(uid);
    return user.emailVerified === true ? user.email : null;
  } catch (err) {
    if (err && err.code === 'auth/user-not-found') return null;
    throw err;
  }
}

/**
 * Hard-delete one user. The order is what makes a failure recoverable: the marker is
 * inside users/{uid}, so that node goes LAST. Any earlier failure throws with the marker
 * in place and the next daily run repeats all the steps (each one is a no-op when done).
 * The email is known only to Auth, so what is keyed by it goes before the Auth account.
 *
 * @returns {Promise<boolean>} false when the marker is no longer due (restored meanwhile)
 */
async function purgeUser({ db, auth, logger, now }, uid, tree) {
  if (!isSafeKey(uid)) throw new Error('deletion-grace: unsafe uid');
  // The users snapshot is older than the scans: ask again before anything is deleted.
  if (!isDeletionDue(await read(db, `users/${uid}/account`), now)) return false;

  const email = await verifiedEmail(auth, uid);
  await db.ref().update(outsideUpdates(uid, email, tree));
  try {
    await auth.deleteUser(uid);
  } catch (err) {
    if (!err || err.code !== 'auth/user-not-found') throw err;
    logger.info('deletion-grace: auth user already gone', { uid });
  }
  await db.ref(`users/${uid}`).remove();
  return true;
}

/** One daily run. A failed user never blocks the others and is retried the next day. */
async function runDeletionPurge(deps) {
  const { db, logger, now } = deps;
  const users = await read(db, 'users');
  const expired = selectExpiredUids(users, now);
  if (!expired.length) {
    logger.info('deletion-grace: nothing due', { scanned: users ? Object.keys(users).length : 0 });
    return;
  }

  const tree = { users };
  for (const node of SHARED_NODES) tree[node] = await read(db, node);

  const results = await Promise.allSettled(expired.map((uid) => purgeUser(deps, uid, tree)));
  let purged = 0;
  let restored = 0;
  let failed = 0;
  results.forEach((r, i) => {
    const uid = expired[i];
    if (r.status === 'rejected') {
      failed++;
      logger.error('deletion-grace: purge failed (will retry next run)', {
        uid,
        error: r.reason && r.reason.message ? r.reason.message : String(r.reason),
      });
    } else if (r.value) {
      purged++;
      logger.info('deletion-grace: purged', { uid });
    } else {
      restored++;
      logger.info('deletion-grace: no longer due, left alone', { uid });
    }
  });
  logger.info('deletion-grace tick done', { due: expired.length, purged, restored, failed });
}

module.exports = { purgeUser, runDeletionPurge };
