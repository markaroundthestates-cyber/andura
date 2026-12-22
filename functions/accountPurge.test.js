'use strict';

// node --test coverage for the purge steps, on an in-memory database that behaves like
// RTDB where it matters: atomic multi-path updates, no path inside another one, no bad
// keys, empty parents disappear.

const test = require('node:test');
const assert = require('node:assert/strict');

const { GRACE_MS } = require('./deletionGrace');
const { purgeUser, runDeletionPurge } = require('./accountPurge');

const NOW = 1_797_900_000_000;
const AGED = NOW - GRACE_MS - 5_000;
const MIHAI = 'kQ7vR2xYp9MzT4bN8cWd3LfH1sA6';
const DAN = 'pW3nT8yKe5RjV1mC6xZb9QgU2hD4';
const ANA = 'aH6sF1wLo7BvX3kP9rYt5NeJ8cM2';
const TOKEN = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';
const EMAIL = 'Mihai.Pop@gmail.com';

function fakeDb(root) {
  const db = { root: structuredClone(root), writes: [], reads: [], failRead: null, failWrite: null, onRead: null };
  const split = (path) => {
    const keys = path.split('/');
    assert.ok(keys.every((k) => k && !/[.#$[\]]/.test(k)), `bad path "${path}"`);
    return keys;
  };
  const get = (path) => split(path).reduce((n, k) => (n && typeof n === 'object' ? n[k] : undefined), db.root) ?? null;
  const removeAt = (node, [k, ...rest]) => {
    if (!node || typeof node !== 'object') return;
    if (rest.length) removeAt(node[k], rest);
    if (!rest.length || (node[k] && typeof node[k] === 'object' && !Object.keys(node[k]).length)) delete node[k];
  };
  const write = (all) => {
    for (const a of all) for (const b of all) assert.ok(!b.startsWith(`${a}/`), `${a} is an ancestor of ${b}`);
    if (db.failWrite && all.some((p) => db.failWrite(p))) throw new Error('write failed');
    all.map(split).forEach((keys) => removeAt(db.root, keys));
    db.writes.push(...all);
  };
  db.ref = (path) => ({
    once: async () => {
      db.reads.push(path);
      if (db.onRead) db.onRead(path);
      if (path === db.failRead) throw new Error('read failed');
      return { val: () => structuredClone(get(path)) };
    },
    update: async (values) => {
      assert.equal(path, undefined, 'only root updates');
      assert.ok(Object.values(values).every((v) => v === null), 'a purge only deletes');
      write(Object.keys(values));
    },
    remove: async () => write([path]),
  });
  return db;
}

function fakeAuth(users) {
  const gone = () => Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
  const auth = {
    users: structuredClone(users), failGet: false, failDelete: false,
    getUser: async (uid) => {
      if (auth.failGet) throw new Error('auth down');
      if (!auth.users[uid]) throw gone();
      return auth.users[uid];
    },
    deleteUser: async (uid) => {
      if (auth.failDelete) throw new Error('auth down');
      if (!auth.users[uid]) throw gone();
      delete auth.users[uid];
    },
  };
  return auth;
}

/** Mihai asked for deletion 30 days ago; Dan and Ana are his friends and stay. */
function world() {
  return {
    users: {
      [MIHAI]: { account: { deletionRequestedAt: AGED }, feedToken: TOKEN, partners: { [DAN]: { name: 'Dan', since: 1 } } },
      [DAN]: { logs: [{ ex: 'Bench Press', kg: 82.5 }], partners: { [MIHAI]: { name: 'Mihai', since: 1 }, [ANA]: { name: 'Ana', since: 2 } } },
      // Mihai had removed Ana, and her app has not read his 'unpair' yet.
      [ANA]: { logs: [{ ex: 'Squat', kg: 47.5 }], partners: { [MIHAI]: { name: 'Mihai', since: 3 } } },
    },
    partnerInbox: {
      [MIHAI]: { s_9: { type: 'session', from: DAN, ts: 9 } },
      [DAN]: {
        s_1: { type: 'session', from: MIHAI, name: 'Mihai', ts: 1 },
        [`a_${MIHAI}_2`]: { type: 'accept', from: MIHAI, email: 'mihai.pop@gmail.com', ts: 2 },
        s_3: { type: 'session', from: ANA, name: 'Mihai', ts: 3 },
      },
      [ANA]: { [`u_${MIHAI}_4`]: { type: 'unpair', from: MIHAI, ts: 4 } },
    },
    liveSessions: {
      [MIHAI]: { hostName: 'Mihai', members: { [DAN]: true } },
      [DAN]: { hostName: 'Dan', startedAt: 5, members: { [MIHAI]: true, [ANA]: true }, beats: { [MIHAI]: { name: 'Mihai' }, [ANA]: { name: 'Ana' } } },
    },
    friendRequests: {
      'mihai,pop@gmail,com': { [ANA]: { name: 'Ana', ts: 6 } },
      'vlad@yahoo,com': { [MIHAI]: { name: 'Mihai', ts: 7 }, [DAN]: { name: 'Dan', ts: 8 } },
    },
    feeds: { [TOKEN]: { streak: 4 } },
    feedOwners: { [TOKEN]: MIHAI },
    betaNotify: { [MIHAI]: { email: 'mihai.pop@gmail.com', uid: MIHAI }, [DAN]: { email: 'dan@gmail.com', uid: DAN } },
  };
}

/** What must be left: everything of Dan and Ana, nothing of Mihai. */
function worldAfter() {
  return {
    users: {
      [DAN]: { logs: [{ ex: 'Bench Press', kg: 82.5 }], partners: { [ANA]: { name: 'Ana', since: 2 } } },
      [ANA]: { logs: [{ ex: 'Squat', kg: 47.5 }] },
    },
    partnerInbox: { [DAN]: { s_3: { type: 'session', from: ANA, name: 'Mihai', ts: 3 } } },
    liveSessions: { [DAN]: { hostName: 'Dan', startedAt: 5, members: { [ANA]: true }, beats: { [ANA]: { name: 'Ana' } } } },
    friendRequests: { 'vlad@yahoo,com': { [DAN]: { name: 'Dan', ts: 8 } } },
    betaNotify: { [DAN]: { email: 'dan@gmail.com', uid: DAN } },
  };
}

function setup(root = world()) {
  const logs = [];
  const log = (level) => (msg, data) => logs.push({ level, msg, ...data });
  const db = fakeDb(root);
  const auth = fakeAuth({ [MIHAI]: { email: EMAIL, emailVerified: true }, [DAN]: { email: 'dan@gmail.com', emailVerified: true } });
  return { db, auth, logs, logger: { info: log('info'), error: log('error') }, now: NOW };
}

test('a purge leaves nothing of the user with friends, and everything of the friends', async () => {
  const d = setup();
  await runDeletionPurge(d);
  assert.deepEqual(d.db.root, worldAfter());
  assert.deepEqual(Object.keys(d.auth.users), [DAN]);
  assert.equal(JSON.stringify(d.logs).toLowerCase().includes('gmail'), false); // no email in the logs
});

test('running again changes nothing', async () => {
  const d = setup();
  await runDeletionPurge(d);
  const writes = d.db.writes.length;
  await runDeletionPurge(d);
  assert.deepEqual(d.db.root, worldAfter());
  assert.equal(d.db.writes.length, writes);
});

test('nobody due: only users is read, nothing is written', async () => {
  const w = world();
  w.users[MIHAI].account.deletionRequestedAt = NOW - GRACE_MS + 60_000;
  const d = setup(w);
  await runDeletionPurge(d);
  assert.deepEqual(d.db.reads, ['users']);
  assert.deepEqual(d.db.root, w);
  assert.ok(d.auth.users[MIHAI]);
});

test('an account restored while the run is under way loses nothing', async () => {
  for (const account of [undefined, { deletionRequestedAt: NOW - 1000 }]) {
    const w = world();
    const d = setup(w);
    d.db.onRead = (path) => {
      if (path !== 'feedOwners') return;
      if (account) d.db.root.users[MIHAI].account = account;
      else delete d.db.root.users[MIHAI].account;
    };
    await runDeletionPurge(d);
    assert.deepEqual(d.db.writes, []);
    assert.deepEqual(d.db.root.partnerInbox, w.partnerInbox);
    assert.ok(d.auth.users[MIHAI]);
    assert.equal(d.logs.at(-1).restored, 1);
  }
});

test('a failure at any step keeps the marker, and the next run finishes', async () => {
  const breaks = {
    'shared scan': (d) => { d.db.failRead = 'friendRequests'; },
    'email lookup': (d) => { d.auth.failGet = true; },
    'friends update': (d) => { d.db.failWrite = (p) => p.startsWith('partnerInbox/'); },
    'auth delete': (d) => { d.auth.failDelete = true; },
    'user node': (d) => { d.db.failWrite = (p) => p === `users/${MIHAI}`; },
  };
  for (const [step, breakIt] of Object.entries(breaks)) {
    const d = setup();
    breakIt(d);
    await runDeletionPurge(d).catch(() => {});
    assert.equal(d.db.root.users[MIHAI].account.deletionRequestedAt, AGED, step);
    Object.assign(d.db, { failRead: null, failWrite: null });
    Object.assign(d.auth, { failGet: false, failDelete: false });
    await runDeletionPurge(d);
    assert.deepEqual(d.db.root, worldAfter(), step);
    assert.equal(d.auth.users[MIHAI], undefined, step);
  }
});

test('the friends update is all or nothing', async () => {
  const w = world();
  const d = setup(w);
  d.db.failWrite = (p) => p.startsWith('liveSessions/');
  await runDeletionPurge(d);
  assert.deepEqual(d.db.root, w);
  assert.ok(d.auth.users[MIHAI]);
  assert.equal(d.logs.at(-1).failed, 1);
});

test('two friends due on the same day; one failing does not stop the other', async () => {
  const w = world();
  w.users[DAN].account = { deletionRequestedAt: AGED };
  const both = setup(w);
  await runDeletionPurge(both);
  assert.deepEqual(Object.keys(both.db.root.users), [ANA]);
  assert.equal(JSON.stringify(both.db.root).includes(MIHAI), false);
  assert.equal(JSON.stringify(both.db.root).includes(DAN), false);

  const one = setup(w);
  one.db.failWrite = (p) => p === `users/${DAN}`;
  await runDeletionPurge(one);
  assert.equal(one.db.root.users[MIHAI], undefined);
  assert.equal(one.db.root.users[DAN].account.deletionRequestedAt, AGED);
});

test('an unverified email does not own the requests sent to that address', async () => {
  const d = setup();
  d.auth.users[MIHAI].emailVerified = false;
  await runDeletionPurge(d);
  assert.deepEqual(d.db.root.friendRequests['mihai,pop@gmail,com'], { [ANA]: { name: 'Ana', ts: 6 } });
  assert.equal(d.db.root.users[MIHAI], undefined);
});

test('no Auth account and none of the shared nodes: the user node still goes', async () => {
  const d = setup({ users: { [MIHAI]: { account: { deletionRequestedAt: AGED } }, [DAN]: { logs: [1] } } });
  d.auth.users = {};
  await runDeletionPurge(d);
  assert.deepEqual(d.db.root, { users: { [DAN]: { logs: [1] } } });
});

test('purgeUser: an unusable uid touches nothing', async () => {
  for (const uid of ['', null, undefined, 'a/b']) {
    const d = setup();
    await assert.rejects(purgeUser(d, uid, { users: d.db.root.users }), /unsafe uid/);
    assert.deepEqual(d.db.reads, []);
    assert.deepEqual(d.db.root, world());
  }
});
