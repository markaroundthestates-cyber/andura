'use strict';

// node --test coverage for the PURE deletion-grace selection logic.

const test = require('node:test');
const assert = require('node:assert/strict');

const { GRACE_MS, isDeletionDue, selectExpiredUids, isSafeKey, emailKey, outsideUpdates } = require('./deletionGrace');

const NOW = 1_000_000_000_000;

test('isDeletionDue: false for missing / malformed marker', () => {
  assert.equal(isDeletionDue(undefined, NOW), false);
  assert.equal(isDeletionDue(null, NOW), false);
  assert.equal(isDeletionDue({}, NOW), false);
  assert.equal(isDeletionDue({ deletionRequestedAt: 'nope' }, NOW), false);
  assert.equal(isDeletionDue({ deletionRequestedAt: 0 }, NOW), false);
  assert.equal(isDeletionDue({ deletionRequestedAt: -5 }, NOW), false);
});

test('isDeletionDue: false while still within the 30-day window', () => {
  const within = { deletionRequestedAt: NOW - GRACE_MS + 1000 }; // 1s short of 30d
  assert.equal(isDeletionDue(within, NOW), false);
});

test('isDeletionDue: true exactly at and past the 30-day boundary', () => {
  assert.equal(isDeletionDue({ deletionRequestedAt: NOW - GRACE_MS }, NOW), true);
  assert.equal(isDeletionDue({ deletionRequestedAt: NOW - GRACE_MS - 1 }, NOW), true);
});

test('isDeletionDue: false for a future-dated (clock-skew) marker', () => {
  assert.equal(isDeletionDue({ deletionRequestedAt: NOW + 5000 }, NOW), false);
});

test('selectExpiredUids: only aged markers selected, others skipped', () => {
  const users = {
    aged: { account: { deletionRequestedAt: NOW - GRACE_MS - 1 } },
    within: { account: { deletionRequestedAt: NOW - 1000 } },
    noMarker: { account: {} },
    noAccount: { weights: {} },
    malformed: { account: { deletionRequestedAt: 'x' } },
    agedToo: { account: { deletionRequestedAt: NOW - GRACE_MS } },
    nullUser: null,
  };
  const due = selectExpiredUids(users, NOW).sort();
  assert.deepEqual(due, ['aged', 'agedToo']);
});

test('selectExpiredUids: empty / non-object snapshot → []', () => {
  assert.deepEqual(selectExpiredUids(null, NOW), []);
  assert.deepEqual(selectExpiredUids(undefined, NOW), []);
  assert.deepEqual(selectExpiredUids('nope', NOW), []);
  assert.deepEqual(selectExpiredUids({}, NOW), []);
});

test('GRACE_MS is exactly 30 days', () => {
  assert.equal(GRACE_MS, 30 * 24 * 60 * 60 * 1000);
});

test('isDeletionDue: a marker of the wrong type is never an aged one', () => {
  for (const raw of [true, [5], {}, '', ' ', '-5', '1e3', NaN, Infinity]) {
    assert.equal(isDeletionDue({ deletionRequestedAt: raw }, NOW), false, String(raw));
  }
  assert.equal(isDeletionDue({ deletionRequestedAt: String(NOW - GRACE_MS) }, NOW), true);
});

const UID = 'kQ7vR2xYp9MzT4bN8cWd3LfH1sA6';
const DAN = 'pW3nT8yKe5RjV1mC6xZb9QgU2hD4';
const ANA = 'aH6sF1wLo7BvX3kP9rYt5NeJ8cM2';
const TOKEN = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';
const OLD_TOKEN = 'b81d4c02e7f64a359c0b6d1e2f7a8c95';
const OWN_NODES = [`betaNotify/${UID}`, `liveSessions/${UID}`, `partnerInbox/${UID}`];
const paths = (email, tree) => Object.keys(outsideUpdates(UID, email, tree)).sort();

test('emailKey: same key as the rules and the client; nothing usable gives null', () => {
  assert.equal(emailKey(' Mihai.Pop+Sala@Gmail.com '), 'mihai,pop+sala@gmail,com');
  for (const e of [null, undefined, '', '   ', 42, {}, 'no-at', 'a/b@x.ro', 'a#b@x.ro', 'a[b@x.ro']) {
    assert.equal(emailKey(e), null, String(e));
  }
});

test('isSafeKey: an empty or path-like key is refused', () => {
  assert.equal(isSafeKey(UID), true);
  for (const k of ['', null, undefined, 7, 'a/b', '/', '..', 'a.b', 'a#', '$a', '[0]', 'a\nb']) {
    assert.equal(isSafeKey(k), false, String(k));
  }
});

test('outsideUpdates: an unusable uid throws, it never yields a parent path', () => {
  for (const uid of ['', null, undefined, 'a/b', '.', 0]) {
    assert.throws(() => outsideUpdates(uid, 'mihai@gmail.com', {}), /unsafe uid/);
  }
});

test('outsideUpdates: missing or malformed nodes leave only the own nodes', () => {
  const bad = [undefined, null, 'x', 7, true, [], [null], { [DAN]: null }, { [DAN]: 'x' }, { [DAN]: [null, 'x'] },
    { [DAN]: { partners: 'x', members: null, beats: 3, m1: null, m2: 'x', m3: { from: null } } }];
  for (const v of bad) {
    const tree = { users: v, partnerInbox: v, friendRequests: v, liveSessions: v, feedOwners: v };
    assert.deepEqual(paths(null, tree), OWN_NODES, JSON.stringify(v));
  }
  assert.deepEqual(paths('', {}), OWN_NODES);
});

test('outsideUpdates: feeds - every claimed token and an unclaimed current one', () => {
  const tree = { users: { [UID]: { feedToken: TOKEN } }, feedOwners: { [OLD_TOKEN]: UID } };
  assert.deepEqual(paths(null, tree), [
    ...OWN_NODES, `feedOwners/${TOKEN}`, `feedOwners/${OLD_TOKEN}`, `feeds/${TOKEN}`, `feeds/${OLD_TOKEN}`,
  ].sort());
});

test('outsideUpdates: a feed of another account stays, whatever the user put in feedToken', () => {
  const claimedByDan = { users: { [UID]: { feedToken: TOKEN } }, feedOwners: { [TOKEN]: DAN } };
  assert.deepEqual(paths(null, claimedByDan), OWN_NODES);
  const usedByDan = { users: { [UID]: { feedToken: TOKEN }, [DAN]: { feedToken: TOKEN } } };
  assert.equal(paths(null, usedByDan).includes(`feeds/${TOKEN}`), false);
  for (const feedToken of ['', 'not-a-token', '../users', 42, null, {}]) {
    assert.deepEqual(paths(null, { users: { [UID]: { feedToken } } }), OWN_NODES);
  }
});

test('outsideUpdates: no path is inside another one (the database would refuse the update)', () => {
  const self = {
    users: { [UID]: { partners: { [UID]: { name: 'x' } } }, [ANA]: { partners: { [UID]: { name: 'x' } } } },
    partnerInbox: { [UID]: { m: { from: UID } } },
    liveSessions: { [UID]: { members: { [UID]: true }, beats: { [UID]: { ts: 1 } } } },
    friendRequests: { 'mihai@gmail,com': { [UID]: { name: 'x', ts: 1 } } },
  };
  const all = paths('mihai@gmail.com', self);
  for (const a of all) for (const b of all) assert.equal(b.startsWith(`${a}/`), false, `${a} > ${b}`);
  assert.equal(all.some((p) => p.startsWith(`users/${UID}`)), false); // the marker's node goes last
});
