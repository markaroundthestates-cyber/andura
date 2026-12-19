// Codex fix-review 12-16 auth #1 / #3 / #4 — the REAL rule strings from
// database.rules.json, evaluated as JS against snapshots (there is no RTDB emulator
// here: no Java). The rule language used by these nodes (===, &&, ||, child/val/
// exists/isString/hasChildren, string length) means the same in JS. Emails below
// carry ONE dot: RTDB's replace() swaps every '.', JS's only the first.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Tree = Record<string, unknown>;
const RULES = JSON.parse(readFileSync(resolve(__dirname, '../../database.rules.json'), 'utf8')) as { rules: Tree };

class Snap {
  constructor(private readonly v: unknown) {}
  child(k: string): Snap { return new Snap(this.v && typeof this.v === 'object' ? (this.v as Tree)[k] ?? null : null); }
  val(): unknown { return this.v ?? null; }
  exists(): boolean { return this.v !== null && this.v !== undefined; }
  isString(): boolean { return typeof this.v === 'string'; }
  hasChildren(keys: string[]): boolean { return keys.every((k) => this.child(k).exists()); }
}

function rule(path: string[], kind: '.read' | '.write' | '.validate'): string {
  const node = path.reduce<Tree>((o, k) => o[k] as Tree, RULES.rules);
  return node[kind] as string;
}

/** Evaluate one rule string; `at` = the written path, `before`/`after` = the whole DB. */
function allows(expr: string, ctx: { uid: string; email: string; verified?: boolean; before: Tree; after: Tree; at: string[]; vars: Record<string, string> }): boolean {
  const pick = (t: Tree): Snap => ctx.at.reduce((s, k) => s.child(k), new Snap(t));
  const names = ['auth', 'root', 'data', 'newData', ...Object.keys(ctx.vars)];
  const fn = new Function(...names, `return (${expr});`) as (...a: unknown[]) => boolean;
  return fn({ uid: ctx.uid, token: { email: ctx.email, email_verified: ctx.verified ?? true } }, new Snap(ctx.before), pick(ctx.before), pick(ctx.after), ...Object.values(ctx.vars)) === true;
}

function set(tree: Tree, path: string[], v: unknown): Tree {
  const out = structuredClone(tree);
  let o = out;
  for (const k of path.slice(0, -1)) o = (o[k] ??= {}) as Tree;
  if (v === null) delete o[path[path.length - 1]!];
  else o[path[path.length - 1]!] = v;
  return out;
}

const V = 'kQ7vR2xYp9MzT4bN8cWd3LfH1sA6'; // victim / recipient
const A = 'Zp3mW8qL1xN5tR7vB2cK9dF4hJ6s'; // the other account
const A_EMAIL = 'sade13@example.com';
const A_KEY = 'sade13@example,com';

describe('friendRequests: the email owner may only remove a request, never create one (auth #1)', () => {
  const W = rule(['friendRequests', '$emailKey', '$fromUid'], '.write');
  const req = { name: 'Daniel', ts: 1765900000000 };

  it('A cannot forge a request "from" V under his own email (the forced-friendship step 1)', () => {
    const at = ['friendRequests', A_KEY, V];
    expect(allows(W, { uid: A, email: A_EMAIL, before: {}, after: set({}, at, req), at, vars: { $emailKey: A_KEY, $fromUid: V } })).toBe(false);
  });

  it('the sender still writes and cancels; the recipient still declines / clears on accept', () => {
    const at = ['friendRequests', A_KEY, V];
    const withReq = set({}, at, req);
    expect(allows(W, { uid: V, email: 'maziludaniel@example.com', before: {}, after: withReq, at, vars: { $emailKey: A_KEY, $fromUid: V } })).toBe(true);
    expect(allows(W, { uid: V, email: 'maziludaniel@example.com', before: withReq, after: {}, at, vars: { $emailKey: A_KEY, $fromUid: V } })).toBe(true);
    expect(allows(W, { uid: A, email: A_EMAIL, before: withReq, after: {}, at, vars: { $emailKey: A_KEY, $fromUid: V } })).toBe(true);
  });
});

describe('an email nobody proved to own opens nothing (password sign-up with a friend\'s address)', () => {
  const req = { name: 'Daniel', ts: 1765900000000 };
  const at = ['friendRequests', A_KEY, V];
  const withReq = set({}, at, req);
  const vars = { $emailKey: A_KEY, $fromUid: V };

  it('cannot read or clear the requests sent to that address', () => {
    const R = rule(['friendRequests', '$emailKey'], '.read');
    const W = rule(['friendRequests', '$emailKey', '$fromUid'], '.write');
    for (const verified of [true, false]) {
      expect(allows(R, { uid: A, email: A_EMAIL, verified, before: withReq, after: withReq, at: at.slice(0, 2), vars })).toBe(verified);
      expect(allows(W, { uid: A, email: A_EMAIL, verified, before: withReq, after: {}, at, vars })).toBe(verified);
    }
  });

  it('cannot answer "accept" into the sender\'s inbox', () => {
    const W = rule(['partnerInbox', '$uid', '$msgId'], '.write');
    const msg = ['partnerInbox', V, 'a_1'];
    const after = set(withReq, msg, { type: 'accept', from: A, ts: 1 });
    for (const verified of [true, false]) {
      expect(allows(W, { uid: A, email: A_EMAIL, verified, before: withReq, after, at: msg, vars: { $uid: V, $msgId: 'a_1' } })).toBe(verified);
    }
  });
});

describe('cross-account matrix: a stranger reads and writes nothing of V', () => {
  const T = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';
  const live = { hostName: 'D', startedAt: 1, members: { friendUid: true } };
  const db: Tree = {
    users: { [V]: { feedToken: T, partners: { friendUid: { name: 'F' } }, wv2: { healthConnect: { days: {} } } } },
    liveSessions: { [V]: live }, feedOwners: { [T]: V }, feeds: { [T]: { v: 1 } }, partnerInbox: { [V]: {} },
  };
  const can = (uid: string, path: string[], kind: '.read' | '.write', at: string[], vars: Record<string, string>, v: unknown = { x: 1 }): boolean =>
    allows(rule(path, kind), { uid, email: 'x@example.com', before: db, after: kind === '.write' ? set(db, at, v) : db, at, vars });

  it('users/<uid> (Health Connect inbox included), partnerInbox, liveSessions', () => {
    for (const [uid, own] of [[V, true], [A, false]] as const) {
      expect(can(uid, ['users', '$uid'], '.read', ['users', V], { $uid: V })).toBe(own);
      expect(can(uid, ['users', '$uid'], '.write', ['users', V], { $uid: V })).toBe(own);
      expect(can(uid, ['users', '$uid', 'fcmTokens'], '.read', ['users', V, 'fcmTokens'], { $uid: V })).toBe(own);
      expect(can(uid, ['partnerInbox', '$uid'], '.read', ['partnerInbox', V], { $uid: V })).toBe(own);
      expect(can(uid, ['liveSessions', '$hostUid'], '.read', ['liveSessions', V], { $hostUid: V })).toBe(own);
      expect(can(uid, ['liveSessions', '$hostUid'], '.write', ['liveSessions', V], { $hostUid: V })).toBe(own);
    }
    expect(can('friendUid', ['liveSessions', '$hostUid'], '.read', ['liveSessions', V], { $hostUid: V })).toBe(true);
    expect(can('friendUid', ['liveSessions', '$hostUid'], '.write', ['liveSessions', V], { $hostUid: V })).toBe(false);
  });

  it('a message needs to be listed, signed with the own uid, and cannot overwrite', () => {
    const at = ['partnerInbox', V, 'm1'];
    const send = (uid: string, from: string): boolean =>
      can(uid, ['partnerInbox', '$uid', '$msgId'], '.write', at, { $uid: V, $msgId: 'm1' }, { type: 'session', from, ts: 1 });
    expect(send('friendUid', 'friendUid')).toBe(true);
    expect(send('friendUid', A)).toBe(false);
    expect(send(A, A)).toBe(false);
  });

  it('a feed and its owner slot stay with the owner; nothing lists the tokens', () => {
    expect(can(A, ['feeds', '$token'], '.write', ['feeds', T], { $token: T })).toBe(false);
    const own = rule(['feedOwners', '$token'], '.write').replace(/\$token\.matches\(([^)]*)\)/, 'new RegExp($1).test($token)');
    const claim = { uid: A, email: 'x@example.com', before: db, after: set(db, ['feedOwners', T], A), at: ['feedOwners', T], vars: { $token: T } };
    expect(allows(own, claim)).toBe(false);
    expect(Object.keys(RULES.rules['feeds'] as Tree)).toEqual(['$token']);
    expect(RULES.rules).not.toHaveProperty('.read');
    expect(RULES.rules).not.toHaveProperty('.write');
  });
});

describe('liveSessions beats (auth #3)', () => {
  const W = rule(['liveSessions', '$hostUid', 'beats', '$uid'], '.write');
  const VAL = rule(['liveSessions', '$hostUid', 'beats', '$uid'], '.validate');
  const live = { liveSessions: { [V]: { hostName: 'Daniel', startedAt: 1765900000000, members: { [A]: true } } } };
  const beat = { name: 'Sade', exName: 'Presa', engineName: 'Leg Press', setIdx: 1, sets: 3, restEndsAt: null, joinedAt: 1765900060000, ts: 1765900300000 };
  const at = ['liveSessions', V, 'beats', A];
  const vars = { $hostUid: V, $uid: A };

  it('a member writes his beat while the session runs, not after the host ended it', () => {
    expect(allows(W, { uid: A, email: A_EMAIL, before: live, after: set(live, at, beat), at, vars })).toBe(true);
    const ended = set(live, ['liveSessions', V, 'endedAt'], 1765903600000);
    expect(allows(W, { uid: A, email: A_EMAIL, before: ended, after: set(ended, at, beat), at, vars })).toBe(false);
  });

  it('a beat name must be a string of at most 40 chars', () => {
    const ok = (b: unknown): boolean => allows(VAL, { uid: A, email: A_EMAIL, before: live, after: set(live, at, b), at, vars });
    expect(ok(beat)).toBe(true);
    expect(ok({ ...beat, name: { x: 1 } })).toBe(false);
    expect(ok({ ...beat, name: 'x'.repeat(41) })).toBe(false);
  });
});

describe('feeds: a publish needs the account to still hold the token (auth #4)', () => {
  const W = rule(['feeds', '$token'], '.write');
  const T = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';
  const at = ['feeds', T];
  const owned = { feedOwners: { [T]: V }, users: { [V]: { feedToken: T } } };
  const feed = { v: 1, ts: 1765900000000 };

  it('the owner publishes while users/<uid>/feedToken names the token', () => {
    expect(allows(W, { uid: V, email: 'maziludaniel@example.com', before: owned, after: set(owned, at, feed), at, vars: { $token: T } })).toBe(true);
  });

  it('once disable removed feedToken, a racing publish is refused but the DELETE still lands', () => {
    const tokenGone = set(owned, ['users', V, 'feedToken'], null);
    expect(allows(W, { uid: V, email: 'maziludaniel@example.com', before: tokenGone, after: set(tokenGone, at, feed), at, vars: { $token: T } })).toBe(false);
    const withFeed = set(tokenGone, at, feed);
    expect(allows(W, { uid: V, email: 'maziludaniel@example.com', before: withFeed, after: tokenGone, at, vars: { $token: T } })).toBe(true);
  });
});

describe('feeds: a metabolic block needs users/<uid>/feedMetabolic === true (Codex review 12-16)', () => {
  const W = rule(['feeds', '$token'], '.write');
  const T = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';
  const at = ['feeds', T];
  const owned = { feedOwners: { [T]: V }, users: { [V]: { feedToken: T } } };
  const on = set(owned, ['users', V, 'feedMetabolic'], true);
  const feed = { v: 1, ts: 1765900000000 };
  const withBlock = { ...feed, metabolic: { v: 1, refDate: '2026-12-16', weights: [['2026-12-15', 84.2]], kcal: [] } };
  const ctx = (before: Tree, after: Tree, uid = V) => ({ uid, email: 'owner@example.com', before, after, at, vars: { $token: T } });

  it('ON: a publish with the block is allowed', () => {
    expect(allows(W, ctx(on, set(on, at, withBlock)))).toBe(true);
  });

  it('OFF: a publish carrying the block is refused (late publish / stale device), without it is allowed', () => {
    expect(allows(W, ctx(owned, set(owned, at, withBlock)))).toBe(false);
    expect(allows(W, ctx(owned, set(owned, at, feed)))).toBe(true);
  });

  it('the multipath revoke (consent + block -> null) passes the feed rule', () => {
    const before = set(on, at, withBlock);
    const after = set(set(before, ['users', V, 'feedMetabolic'], null), [...at, 'metabolic'], null);
    expect(allows(W, ctx(before, after))).toBe(true);
  });

  it('another uid with its own consent cannot write the block into this feed', () => {
    const both = set(on, ['users', A, 'feedMetabolic'], true);
    expect(allows(W, ctx(both, set(both, at, withBlock), A))).toBe(false);
  });
});
