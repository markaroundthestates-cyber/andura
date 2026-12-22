// Founder 2026-10-23: he and his friend train together. 2026-11-07: the code flow
// was clumsy (his code expired unanswered) → friends by email + "Cu cine te
// antrenezi azi?". Two "phones" share one fake RTDB that enforces the same rules as
// database.rules.json (probed live), so the whole flow runs: request by email →
// "Accepta" → session goes out → "L-ai facut si tu?" → history; remove a friend.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, renderHook, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const EMAIL: Record<string, string> = { daniel: 'maziludaniel@example.com', friend: 'Sade.13@example.com', other: 'other@example.com' };
let currentUid: string | null = null;
const jwt = (email: string): string => `h.${btoa(JSON.stringify({ email })).replace(/=+$/, '')}.s`;
vi.mock('../../../auth.js', async (orig) => ({
  ...(await orig<typeof import('../../../auth.js')>()),
  getAuthState: () => (currentUid ? { uid: currentUid, idToken: jwt(EMAIL[currentUid]!), expiry: Date.now() + 3600e3 } : null),
}));
vi.mock('../../../firebase.js', async (orig) => ({
  ...(await orig<typeof import('../../../firebase.js')>()),
  buildAuthUrl: async (p: string) => `https://rtdb.test/${p}.json`,
}));

import {
  acceptFriendRequest, acceptPartnerSession, askedEmails, cachedFriends, cancelFriendRequest, checkPartnerInbox,
  declineFriendRequest, emailKey, planPartnerImport, removeFriend, sendFriendRequest, sendSessionToFriend,
  leaveFriendsForGood, setMyPartnerName, wasSentToFriend, withdrawShared,
} from '../../lib/partner';
import PartnerInbox from '../../components/PartnerInbox';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';
import { setMissingEquipmentExercises } from '../../../engine/schedule/scheduleAdapter.js';
import { DB } from '../../../db.js';
import { effectiveLoadKg } from '../../../engine/bodyweightLoad.js';

// ── fake RTDB with the friend rules ───────────────────────────────────────────
type Tree = Record<string, unknown>;
let tree: Tree = {};
let online = true;
const at = (path: string[]): unknown => path.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Tree)[k] : undefined), tree);
function put(path: string[], v: unknown): void {
  let o = tree;
  for (const k of path.slice(0, -1)) o = (o[k] ??= {}) as Tree;
  if (v === null) delete o[path[path.length - 1]!];
  else o[path[path.length - 1]!] = v;
}
const keyOf = (uid: string): string => emailKey(EMAIL[uid]!);
function allowed(method: string, p: string[], body: Tree | null): boolean {
  const uid = currentUid;
  if (!uid) return false;
  const [root, a, b] = p;
  if (root === 'users') return a === uid;
  if (root === 'friendRequests') {
    if (method === 'GET') return p.length === 2 ? a === keyOf(uid) : b === uid || a === keyOf(uid);
    if (b !== uid && a !== keyOf(uid)) return false;
    if (method === 'DELETE') return true;
    // The email owner may only remove a request, never create one "from" someone else.
    return b === uid && typeof body?.name === 'string' && body.name.length <= 40 && typeof body.ts === 'number';
  }
  if (root === 'liveSessions') {
    const node = at(['liveSessions', a!]) as Tree | undefined;
    const members = (node?.members ?? {}) as Tree;
    if (method === 'GET') return a === uid || members[uid] !== undefined;
    if (a === uid) {
      const m = (p.length === 2 ? body?.members : undefined) as Tree | undefined;
      return !m || Object.keys(m).every((f) => at(['users', uid, 'partners', f]) !== undefined);
    }
    return b === 'beats' && p[3] === uid && members[uid] !== undefined && node?.endedAt === undefined;
  }
  if (root === 'partnerInbox') {
    if (method === 'GET') return a === uid && p.length === 2;
    if (a === uid) return true;
    if (method !== 'PUT' || at(p) !== undefined || body?.from !== uid || !b) return false;
    if (at(['users', a!, 'partners', uid]) !== undefined) return true;
    return body.type === 'accept' && at(['friendRequests', keyOf(uid), a!]) !== undefined;
  }
  return false;
}
const fakeFetch = vi.fn(async (url: string, init?: RequestInit) => {
  if (!online) throw new TypeError('offline');
  const p = url.replace('https://rtdb.test/', '').replace('.json', '').split('/');
  const method = init?.method ?? 'GET';
  const body = init?.body ? (JSON.parse(String(init.body)) as Tree) : null;
  if (!allowed(method, p, body)) return { ok: false, json: async () => null } as Response;
  if (method === 'PUT') put(p, body);
  if (method === 'DELETE') put(p, null);
  return { ok: true, json: async () => structuredClone(at(p) ?? null) } as Response;
});

// ── phones: each keeps its own localStorage ──────────────────────────────────
const phones: Record<string, Record<string, string>> = {};
let onPhone: string | null = null;
function switchTo(uid: string): void {
  if (onPhone) phones[onPhone] = { ...localStorage } as Record<string, string>;
  localStorage.clear();
  for (const [k, v] of Object.entries(phones[uid] ?? {})) localStorage.setItem(k, v);
  onPhone = uid;
  currentUid = uid;
}

const DAY = Date.UTC(2026, 10, 7, 16);
const set = (kg: number, reps: number, i: number) => ({ kg, reps, rating: 'potrivit' as const, timestamp: DAY + i * 120e3 });
const ex = (engineName: string, kg: number, reps: number, base: number) => ({
  exerciseId: engineName.toLowerCase().replace(/\W+/g, '-'), exerciseName: engineName, engineName,
  sets: [set(kg, reps, base), set(kg, reps, base + 1), set(kg, reps, base + 2)],
  totalVolume: 3 * kg * reps, peakOneRM: kg,
});
const LEGS: LastSessionSummary = {
  title: 'Workout', meta: '', ts: DAY + 3600e3, durationMin: 52,
  exercises: [
    ex('Barbell Back Squat (High Bar)', 60, 8, 0),
    ex('Leg Press', 90, 8, 3),
    ex('Walking Lunge', 20, 10, 6),
    ex('Leg Curl', 100, 8, 9),
  ],
};

beforeEach(() => {
  tree = {}; online = true; onPhone = null;
  for (const k of Object.keys(phones)) delete phones[k];
  localStorage.clear();
  vi.stubGlobal('fetch', fakeFetch);
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null, streak: 0, lastStreakDate: null, deletedSessionTs: [] });
});
afterEach(() => { vi.unstubAllGlobals(); currentUid = null; });

async function befriend(): Promise<void> {
  switchTo('daniel');
  setMyPartnerName('Daniel');
  expect(await sendFriendRequest(' SADE.13@example.com ')).toBe('ok');
  expect(askedEmails()).toEqual(['sade.13@example.com']);
  switchTo('friend');
  setMyPartnerName('Sade');
  const { requests } = await checkPartnerInbox();
  expect(requests).toEqual([expect.objectContaining({ from: 'daniel', name: 'Daniel' })]);
  expect(await acceptFriendRequest(requests[0]!)).toBe(true);
  expect(cachedFriends().map((f) => f.name)).toEqual(['Daniel']);
  switchTo('daniel');
  await checkPartnerInbox();
}

describe('training friends — adding by email', () => {
  it('a request by email → accepted in his app → both list each other', async () => {
    await befriend();
    expect(cachedFriends()).toEqual([expect.objectContaining({ uid: 'friend', name: 'Sade' })]);
    expect(askedEmails()).toEqual([]);
    expect(at(['friendRequests'])).toEqual({ [keyOf('friend')]: {} });
  });

  it('wrong / own / repeated email is refused with a reason; a stranger never sees the request', async () => {
    switchTo('daniel');
    setMyPartnerName('Daniel');
    expect(await sendFriendRequest('not-an-email')).toBe('invalid');
    expect(await sendFriendRequest('MaziluDaniel@example.com')).toBe('self');
    expect(await sendFriendRequest('sade.13@example.com')).toBe('ok');
    expect(await sendFriendRequest('sade.13@example.com')).toBe('already');
    switchTo('other');
    expect((await checkPartnerInbox()).requests).toEqual([]);
  });

  it('asked each other at once: one accept settles both requests', async () => {
    switchTo('daniel');
    setMyPartnerName('Daniel');
    await sendFriendRequest('sade.13@example.com');
    switchTo('friend');
    setMyPartnerName('Sade');
    await sendFriendRequest('MaziluDaniel@example.com');
    switchTo('daniel');
    const { requests } = await checkPartnerInbox();
    await acceptFriendRequest(requests[0]!);
    switchTo('friend');
    expect((await checkPartnerInbox()).requests).toEqual([]);
    switchTo('daniel');
    await checkPartnerInbox();
    expect(askedEmails()).toEqual([]);
  });

  it('declined or cancelled requests leave the waiting list', async () => {
    switchTo('daniel');
    setMyPartnerName('Daniel');
    await sendFriendRequest('sade.13@example.com');
    await sendFriendRequest('other@example.com');
    expect(await cancelFriendRequest('other@example.com')).toBe(true);
    switchTo('friend');
    const { requests } = await checkPartnerInbox();
    await declineFriendRequest(requests[0]!);
    switchTo('daniel');
    await checkPartnerInbox();
    expect(askedEmails()).toEqual([]);
    expect(cachedFriends()).toEqual([]);
  });

  it('a request sent from the PC is completed on the phone too (founder 2026-11-08)', async () => {
    // PC: Daniel asks Sade. The phone (same account, other device) never saw it.
    switchTo('daniel');
    setMyPartnerName('Daniel');
    await sendFriendRequest('sade.13@example.com');
    const pc = { ...localStorage } as Record<string, string>;
    switchTo('friend');
    setMyPartnerName('Sade');
    const { requests } = await checkPartnerInbox();
    await acceptFriendRequest(requests[0]!);
    // Daniel's phone: no friends cached, no request of its own out.
    currentUid = 'daniel';
    localStorage.clear();
    expect(askedEmails()).toEqual([]);
    await checkPartnerInbox();
    expect(cachedFriends().map((f) => f.name)).toEqual(['Sade']);
    expect(Object.keys(pc).length).toBeGreaterThan(0);
  });
});

describe('training friends — nobody pairs himself (Codex fix-review 12-16 auth #1)', () => {
  it('a forged request + accept lists nobody: only the sender creates a request', async () => {
    // "other" knows Daniel's uid (an ex-friend) and tries the two REST writes.
    switchTo('other');
    const forged = await fakeFetch(`https://rtdb.test/friendRequests/${keyOf('other')}/daniel.json`, {
      method: 'PUT', body: JSON.stringify({ name: 'Daniel', ts: DAY }),
    });
    expect(forged.ok).toBe(false);
    const accept = await fakeFetch('https://rtdb.test/partnerInbox/daniel/a_other_1.json', {
      method: 'PUT', body: JSON.stringify({ type: 'accept', from: 'other', name: 'Andura Support', email: EMAIL.other, ts: DAY }),
    });
    expect(accept.ok).toBe(false);
    switchTo('daniel');
    await checkPartnerInbox();
    expect(cachedFriends()).toEqual([]);
  });

  it('the name an accept carries is trimmed to 40 chars, and a non-string name is dropped', async () => {
    switchTo('daniel');
    setMyPartnerName('Daniel');
    await sendFriendRequest('sade.13@example.com');
    switchTo('friend');
    await fakeFetch('https://rtdb.test/partnerInbox/daniel/a_friend_1.json', {
      method: 'PUT', body: JSON.stringify({ type: 'accept', from: 'friend', name: `  ${'Sade'.repeat(15)}  `, email: 'sade.13@example.com', ts: DAY }),
    });
    switchTo('daniel');
    await checkPartnerInbox();
    expect(cachedFriends().map((f) => f.name)).toEqual(['Sade'.repeat(10)]);
    expect(at(['users', 'daniel', 'partners', 'friend', 'name'])).toBe('Sade'.repeat(10));
  });
});

describe('training friends — a session travels', () => {
  beforeEach(() => {
    useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: ['squat'] } }));
  });

  it('offline it waits in the outbox, then arrives', async () => {
    await befriend();
    online = false;
    await sendSessionToFriend(LEGS, 'friend');
    expect(wasSentToFriend(LEGS.ts, 'friend')).toBe(true);
    online = true;
    await checkPartnerInbox(); // outbox retried
    switchTo('friend');
    const { sessions } = await checkPartnerInbox();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.name).toBe('Daniel');
  });

  it('a session sent to a friend is marked as trained together, once, for every device', async () => {
    await befriend();
    useWorkoutStore.setState({ sessionsHistory: [LEGS, { ...LEGS, ts: LEGS.ts + 3 * 864e5 }] });
    await sendSessionToFriend(LEGS, 'friend');
    const [sent, other] = useWorkoutStore.getState().sessionsHistory;
    expect(sent).toMatchObject({ ts: LEGS.ts, withFriends: true });
    expect(sent!.editedAt).toBeGreaterThan(0);
    expect(other!.withFriends).toBeUndefined();
    await sendSessionToFriend(LEGS, 'friend');
    expect(useWorkoutStore.getState().sessionsHistory[0]!.editedAt).toBe(sent!.editedAt);
  });

  it('the friend gets exactly what he can do — weights as logged, his own PRs, streak', async () => {
    await befriend();
    await sendSessionToFriend(LEGS, 'friend');
    switchTo('friend');
    setMissingEquipmentExercises(['Walking Lunge']);
    const prior = (exName: string, w: number) => ({ date: '2026-11-01', ex: exName, w, kg: w, set: 1, sets: 1, reps: '8', ts: DAY - 6 * 864e5, session: DAY - 6 * 864e5, rpe: 7.5 });
    DB.set('logs', [prior('Leg Press', 80), prior('Leg Curl', 110)]);
    const { sessions: [msg] } = await checkPartnerInbox();
    msg!.session.exercises[3]!.sets[0]!.isPR = true; // the sender's PR flags don't travel as truth
    const plan = planPartnerImport(msg!.session);
    expect(plan.exercises.map((e) => e.engineName)).toEqual(['Leg Press', 'Leg Curl']);
    expect(plan.skipped).toHaveLength(2);
    await acceptPartnerSession(msg!);
    const st = useWorkoutStore.getState();
    expect(st.sessionsHistory[0]).toMatchObject({ ts: LEGS.ts, fromPartner: 'Daniel', sets: 6, volumeKg: 3 * 90 * 8 + 3 * 100 * 8 });
    expect(st.streak).toBe(1);
    const [press, curl] = st.sessionsHistory[0]!.exercises!;
    expect(press!.sets.some((s) => s.isPR)).toBe(true);
    expect(curl!.sets.some((s) => s.isPR)).toBe(false);
    expect((await checkPartnerInbox()).sessions).toEqual([]);
    await acceptPartnerSession(msg!);
    expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(1);
  });

  it('bodyweight lifts arrive on MY bodyweight, not on the sender\'s', async () => {
    await befriend();
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 100 } }));
    const his = effectiveLoadKg('Pull-up', 10, 100);
    await sendSessionToFriend({ ...LEGS, exercises: [ex('Pull-up', his, 6, 0)] }, 'friend');
    switchTo('friend');
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 60 } }));
    const { sessions: [msg] } = await checkPartnerInbox();
    const mine = effectiveLoadKg('Pull-up', 10, 60);
    expect(planPartnerImport(msg!.session).exercises[0]!.sets[0]!.kg).toBe(mine); // the sheet shows it too
    await acceptPartnerSession(msg!);
    expect(mine).toBeLessThan(his);
    const pull = useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!;
    expect(pull.sets.map((s) => s.kg)).toEqual([mine, mine, mine]);
    expect(pull.totalVolume).toBe(3 * mine * 6);
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: null } }));
  });

  it('withdrawShared takes back my requests and live traces, and keeps the friends', async () => {
    await befriend();
    switchTo('daniel');
    await checkPartnerInbox();
    setMyPartnerName('Daniel');
    expect(await sendFriendRequest('nou@test.ro')).toBe('ok');
    put(['liveSessions', 'daniel'], { hostName: 'Daniel', beats: { friend: { name: 'Radu' } } });
    put(['liveSessions', 'friend'], { hostName: 'Radu', members: { daniel: true }, beats: { daniel: { name: 'Daniel' }, friend: { name: 'Radu' } } });
    await withdrawShared();
    expect(at(['friendRequests', 'nou@test,ro', 'daniel'])).toBeUndefined();
    expect(at(['liveSessions', 'daniel'])).toBeUndefined();
    expect(at(['liveSessions', 'friend', 'beats', 'daniel'])).toBeUndefined();
    expect(at(['liveSessions', 'friend', 'beats', 'friend'])).toBeDefined(); // his own stays
    expect(at(['users', 'daniel', 'partners', 'friend'])).toBeDefined();
  });

  it('leaveFriendsForGood: the friend drops me and my place in his live session; requests to me go', async () => {
    await befriend();
    switchTo('daniel');
    put(['liveSessions', 'friend'], { members: { daniel: true }, beats: { daniel: { name: 'Daniel' } } });
    put(['friendRequests', keyOf('daniel'), 'altul'], { name: 'Altul', ts: 1 });
    await leaveFriendsForGood(['friend']);
    expect(at(['friendRequests', keyOf('daniel'), 'altul'])).toBeUndefined();
    switchTo('friend');
    put(['liveSessions', 'friend', 'beats', 'daniel'], { name: 'Daniel' });
    await checkPartnerInbox();
    expect(at(['users', 'friend', 'partners', 'daniel'])).toBeUndefined();
    expect(at(['liveSessions', 'friend', 'beats', 'daniel'])).toBeUndefined();
    expect(cachedFriends()).toEqual([]);
  });

  it('nothing in the message gives away the sender\'s body weight', async () => {
    await befriend();
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 87 } }));
    const pull = effectiveLoadKg('Pull-up', 10, 87);
    const push = effectiveLoadKg('Push-up', 0, 87);
    await sendSessionToFriend({ ...LEGS, exercises: [ex('Pull-up', pull, 6, 0), ex('Push-up', push, 12, 3), ex('Leg Press', 90, 8, 6)] }, 'friend');
    const sent = at(['partnerInbox', 'friend', `s_${LEGS.ts}`, 'session', 'exercises']) as Array<{ sets: Array<Tree>; totalVolume: number; peakOneRM: number }>;
    expect(sent.map((e) => e.sets.map((x) => [x.kg, x.addedKg]))).toEqual([
      [[10, 10], [10, 10], [10, 10]], [[0, 0], [0, 0], [0, 0]], [[90, undefined], [90, undefined], [90, undefined]],
    ]);
    expect(sent.map((e) => e.totalVolume)).toEqual([3 * 10 * 6, 0, 3 * 90 * 8]);
    expect(sent.map((e) => e.peakOneRM)).toEqual([12, 0, 90]);
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: null } }));
  });

  it('a weigh-in saved after the workout does not change the belt weight that goes out', async () => {
    await befriend();
    const pull = effectiveLoadKg('Pull-up', 10, 87);
    useProgresStore.setState({ weightLog: [
      { kg: 87, date: '2026-11-06', ts: DAY - 864e5 },
      { kg: 85, date: '2026-11-07', ts: DAY, editedAt: LEGS.ts + 3600e3 }, // imported from the scale the next day
    ] });
    const sentKg = (): unknown => (at(['partnerInbox', 'friend', `s_${LEGS.ts}`, 'session', 'exercises']) as Array<{ sets: Tree[] }>)[0]!.sets[0]!.kg;
    await sendSessionToFriend({ ...LEGS, exercises: [ex('Pull-up', pull, 6, 0)] }, 'friend');
    expect(sentKg()).toBe(10);
    // The weight is gone since: the total still holds it, so it does not travel.
    useProgresStore.setState({ weightLog: [] });
    put(['partnerInbox', 'friend', `s_${LEGS.ts}`], null);
    await sendSessionToFriend({ ...LEGS, exercises: [ex('Pull-up', pull, 6, 0)] }, 'friend');
    expect(sentKg()).toBe(0);
  });

  it('bodyweight lifts from a friend on the older app arrive with the kg he sent, as before', async () => {
    await befriend();
    await fakeFetch('https://rtdb.test/partnerInbox/friend/s_1.json', {
      method: 'PUT', body: JSON.stringify({ type: 'session', from: 'daniel', name: 'Daniel', ts: DAY, session: { ...LEGS, exercises: [ex('Pull-up', 110, 6, 0)] } }),
    });
    switchTo('friend');
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 60 } }));
    const { sessions: [msg] } = await checkPartnerInbox();
    expect(msg!.session.exercises[0]!.sets[0]).not.toHaveProperty('addedKg');
    await acceptPartnerSession(msg!);
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets.map((s) => s.kg)).toEqual([110, 110, 110]);
    useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: null } }));
  });

  it('a stranger cannot send a session', async () => {
    await befriend();
    switchTo('other');
    useWorkoutStore.setState({});
    expect(await sendSessionToFriend(LEGS, 'friend')).toBe(false);
  });

  it('a malformed session (an exercise without sets) is dropped, not left to crash the inbox', async () => {
    await befriend();
    switchTo('daniel');
    const bad = { ...LEGS, exercises: [{ exerciseId: 'leg-press', exerciseName: 'Leg Press', engineName: 'Leg Press' }] };
    await fakeFetch('https://rtdb.test/partnerInbox/friend/m1.json', {
      method: 'PUT', body: JSON.stringify({ type: 'session', from: 'daniel', name: 'Daniel', ts: DAY, session: bad }),
    });
    switchTo('friend');
    expect((await checkPartnerInbox()).sessions).toEqual([]);
    expect(at(['partnerInbox', 'friend', 'm1'])).toBeUndefined();
  });
});

describe('training friends — malformed sets never reach the sheet (Codex fix-review 12-16 auth #2)', () => {
  const bad = (sets: unknown[]) => ({
    ...LEGS, exercises: [{ exerciseId: 'leg-press', exerciseName: 'Leg Press', engineName: 'Leg Press', sets, totalVolume: 0, peakOneRM: 0 }],
  });
  it.each([
    ['kg as an object', [{ kg: { a: 1 }, reps: 8 }]],
    ['kg as a string', [{ kg: '90', reps: 8 }]],
    ['kg out of range', [{ kg: 1e6, reps: 8 }]],
    ['reps not an integer', [{ kg: 90, reps: 7.5 }]],
    ['reps out of range', [{ kg: 90, reps: 1e9 }]],
    ['a set that is not an object', [null]],
  ])('%s → the message is dropped', async (_label, sets) => {
    await befriend();
    switchTo('daniel');
    await fakeFetch('https://rtdb.test/partnerInbox/friend/m1.json', {
      method: 'PUT', body: JSON.stringify({ type: 'session', from: 'daniel', name: 'Daniel', ts: DAY, session: bad(sets) }),
    });
    switchTo('friend');
    expect((await checkPartnerInbox()).sessions).toEqual([]);
    expect(at(['partnerInbox', 'friend', 'm1'])).toBeUndefined();
  });

  it('a real session (90 kg x 8, a 0 kg timed hold) still arrives', async () => {
    await befriend();
    switchTo('daniel');
    const plank = { exerciseId: 'plank', exerciseName: 'Plank', engineName: 'Plank', sets: [{ kg: 0, reps: 0, durationSec: 45, rating: 'potrivit', timestamp: DAY }], totalVolume: 0, peakOneRM: 0 };
    await sendSessionToFriend({ ...LEGS, exercises: [...(LEGS.exercises ?? []), plank] } as never, 'friend');
    switchTo('friend');
    expect((await checkPartnerInbox()).sessions).toHaveLength(1);
  });
});

describe('training friends — the sheet', () => {
  it('a friend request asks once for the name, then one tap accepts', async () => {
    switchTo('daniel');
    setMyPartnerName('Daniel');
    await sendFriendRequest('sade.13@example.com');
    switchTo('friend');
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    expect((await screen.findByTestId('partner-request')).textContent).toContain('Daniel');
    const accept = screen.getByTestId('partner-request-accept') as HTMLButtonElement;
    expect(accept.disabled).toBe(true); // no name yet
    fireEvent.change(screen.getByTestId('partner-request-name'), { target: { value: 'Sade' } });
    fireEvent.click(accept);
    await waitFor(() => expect(screen.queryByTestId('partner-request')).toBeNull());
    expect(cachedFriends().map((f) => f.uid)).toEqual(['daniel']);
  });

  it('a session: one tap adds it; "Nu" drops it', async () => {
    await befriend();
    await sendSessionToFriend(LEGS, 'friend');
    await sendSessionToFriend({ ...LEGS, ts: LEGS.ts + 864e5 }, 'friend');
    switchTo('friend');
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('partner-inbox-add'));
    await waitFor(() => expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(1));
    fireEvent.click(await screen.findByTestId('partner-inbox-no'));
    await waitFor(() => expect(screen.queryByTestId('partner-inbox')).toBeNull());
    expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(1);
  });
});

describe('training friends — remove', () => {
  it('removing on one phone drops the friend on the other', async () => {
    await befriend();
    switchTo('friend');
    expect(await removeFriend('daniel')).toBe(true);
    expect(cachedFriends()).toEqual([]);
    switchTo('daniel');
    await checkPartnerInbox();
    expect(cachedFriends()).toEqual([]);
  });

  it('removing a friend also takes him out of my live session (Codex fix-review 12-16 auth #3)', async () => {
    const { startLiveSession } = await import('../../lib/liveSession');
    await befriend();
    expect(await startLiveSession({ workoutTitle: 'Workout', exercises: [{ name: 'Presa', engineName: 'Leg Press', sets: 3 }] } as never, ['friend'])).toBe(true);
    expect(await removeFriend('friend')).toBe(true);
    expect(at(['liveSessions', 'daniel', 'members', 'friend'])).toBeUndefined();
    switchTo('friend');
    const r = await fakeFetch('https://rtdb.test/liveSessions/daniel.json');
    expect(r.ok).toBe(false); // no read, no beat
  });
  it('the friend who leaves is out of MY live session too, at my next check', async () => {
    const { startLiveSession } = await import('../../lib/liveSession');
    await befriend();
    switchTo('daniel');
    expect(await startLiveSession({ workoutTitle: 'Workout', exercises: [{ name: 'Presa', engineName: 'Leg Press', sets: 3 }] } as never, ['friend'])).toBe(true);
    switchTo('friend');
    expect(await removeFriend('daniel')).toBe(true);
    switchTo('daniel');
    await checkPartnerInbox();
    expect(at(['liveSessions', 'daniel', 'members', 'friend'])).toBeUndefined();
  });
});

// ── live sessions (founder 2026-11-07: "sa ii dea si lui antrenamentul meu... cu
// greutatile lui... sau cat e la mine pauza sa ii inceapa lui... daca o sa fim 3")
describe('training together — live session', () => {
  const PLAN = {
    workoutTitle: '__engine_workout_title_fallback__', sessionType: 'LOWER', exerciseCount: 3, estimatedDuration: 40,
    intensityMod: 'normal' as const, volumeKg: 0, exercises: [
      { id: 'sq', name: 'Genuflexiuni', engineName: 'Barbell Back Squat (High Bar)', sets: 3, targetReps: 8, targetKg: 60, restSec: 120 },
      { id: 'lp', name: 'Presa', engineName: 'Leg Press', sets: 3, targetReps: 8, targetKg: 90, restSec: 90 },
      { id: 'lc', name: 'Flexii', engineName: 'Leg Curl', sets: 2, targetReps: 10, targetKg: 100, restSec: 60 },
    ],
  };

  it('Start publishes the plan to the friends picked; each sees it once', async () => {
    const { startLiveSession, findLiveInvites, markInviteAnswered } = await import('../../lib/liveSession');
    await befriend();
    expect(await startLiveSession(PLAN as never, ['friend'])).toBe(true);
    expect(useWorkoutStore.getState().liveSession).toMatchObject({ host: 'daniel' });
    switchTo('friend');
    const invites = await findLiveInvites();
    expect(invites).toHaveLength(1);
    expect(invites[0]!.plan).toMatchObject({
      host: 'daniel', hostName: 'Daniel',
      exercises: [{ engineName: 'Barbell Back Squat (High Bar)', sets: 3 }, { engineName: 'Leg Press', sets: 3 }, { engineName: 'Leg Curl', sets: 2 }],
    });
    markInviteAnswered(invites[0]!);
    expect(await findLiveInvites()).toEqual([]);
    switchTo('other');
    expect(await findLiveInvites()).toEqual([]); // not his friend, not a member
  });

  it('the friend runs the same exercises with HIS prescription; what he refuses becomes his alternative', async () => {
    const { composeLivePlan } = await import('../../lib/livePlan');
    switchTo('friend');
    useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: ['squat'] } }));
    // Relative to now: fixed calendar dates aged out of the engine's recency window.
    const day = (d: number) => Date.now() - d * 86_400_000;
    DB.set('logs', [3, 6, 10].flatMap((d) => [0, 1, 2].map((k) => ({
      date: new Date(day(d)).toISOString().slice(0, 10), ex: 'Leg Press', w: 70, kg: 70, set: k + 1, sets: 1, reps: '10', ts: day(d) + k, session: day(d), rpe: 7.5,
    }))));
    const plan = composeLivePlan({
      host: 'daniel', hostName: 'Daniel', title: 'Workout', sessionType: 'LOWER', startedAt: Date.now(),
      exercises: PLAN.exercises.map((e) => ({ engineName: e.engineName, sets: e.sets })),
    });
    const names = plan.exercises.map((e) => e.engineName);
    expect(names).not.toContain('Barbell Back Squat (High Bar)');
    expect(names.slice(-2)).toEqual(['Leg Press', 'Leg Curl']);
    expect(plan.exercises[0]!.swapReason).toBeTruthy(); // the squat slot → his alternative
    const press = plan.exercises.find((e) => e.engineName === 'Leg Press')!;
    expect(press.sets).toBe(3);
    expect(press.targetKg).toBeLessThan(90); // his 70s, not the host's 90
    // Each slot knows the host lift it runs for: a friend's busy / "Fa-l acum" finds it (2026-12-21).
    expect(plan.exercises.map((e) => e.liveOf)).toEqual(PLAN.exercises.map((e) => e.engineName));
    useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: [] } }));
  });

  // Dan (12-15 audit): L5-S1, refuses squat/deadlift/hip-thrust and lists every
  // hinge under "Nu pot face asta". Daniel's legs day (RDL + Leg Curl) handed him
  // Reverse Hyper: the pick-list's last-option fallback re-admits listed rows.
  const HINGES = ['Romanian Deadlift', 'DB Romanian Deadlift', 'DB Single-Leg RDL', 'Trap Bar Deadlift',
    'Glute-Ham Raise', 'Reverse Hyper', 'Hyperextension Bodyweight', 'Cable Pull-Through'];
  const LEGS_DAY = ['Barbell Back Squat (High Bar)', 'Romanian Deadlift', 'Hip Thrust', 'Leg Press', 'Leg Curl'];

  it('a friend never gets a lift from his "Nu pot face asta" list, not even as the last alternative', async () => {
    const { composeLivePlan } = await import('../../lib/livePlan');
    switchTo('friend');
    useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: ['squat', 'deadlift', 'hip-thrust'] } }));
    setMissingEquipmentExercises(HINGES);
    const plan = composeLivePlan({
      host: 'daniel', hostName: 'Daniel', title: 'Workout', sessionType: 'LEGS', startedAt: Date.now(),
      exercises: LEGS_DAY.map((engineName) => ({ engineName, sets: 3 })),
    });
    const names = plan.exercises.map((e) => e.engineName);
    for (const h of [...HINGES, 'Romanian Deadlift', 'Hip Thrust', 'Barbell Back Squat (High Bar)']) expect(names).not.toContain(h);
    expect(names).toContain('Leg Curl');
    setMissingEquipmentExercises([]);
    useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: [] } }));
  });

  it('a friend with a back pain report gets no loaded hinge from the host', async () => {
    const { composeLivePlan } = await import('../../lib/livePlan');
    switchTo('friend');
    DB.set('pain-cdl', [{ type: 'pain', region: 'lombar', ts: Date.now() - 86_400_000 }]);
    const plan = composeLivePlan({
      host: 'daniel', hostName: 'Daniel', title: 'Workout', sessionType: 'LEGS', startedAt: Date.now(),
      exercises: LEGS_DAY.map((engineName) => ({ engineName, sets: 3 })),
    });
    const names = plan.exercises.map((e) => e.engineName);
    for (const h of ['Romanian Deadlift', 'Barbell Back Squat (High Bar)', 'Hip Thrust']) expect(names).not.toContain(h);
    DB.set('pain-cdl', []);
  });

  it('an invite from another phone is clamped to 1-20 sets; a plan row without a string name drops the invite (Codex fix-review 12-16 auth #2)', async () => {
    const { findLiveInvites } = await import('../../lib/liveSession');
    await befriend();
    switchTo('daniel');
    const publish = (plan: unknown[]) => fakeFetch('https://rtdb.test/liveSessions/daniel.json', {
      method: 'PUT', body: JSON.stringify({ hostName: 'Daniel', title: 'Workout', startedAt: Date.now(), members: { friend: true }, plan }),
    });
    await publish([{ engineName: 'Leg Press', sets: 1e300 }, { engineName: 'Leg Curl', sets: -4 }, { engineName: 'Lat Pulldown', sets: 3.6 }]);
    switchTo('friend');
    const [invite] = await findLiveInvites();
    expect(invite!.plan.exercises.map((e) => e.sets)).toEqual([20, 1, 4]);
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    expect(await screen.findByTestId('live-invite')).toBeInTheDocument();
    switchTo('daniel');
    await publish([{ engineName: { x: 1 }, sets: 3 }, { engineName: 'Leg Curl', sets: 3 }]);
    switchTo('friend');
    expect(await findLiveInvites()).toEqual([]);
  });

  it('a beat name written as an object shows as text, the strip does not crash (Codex fix-review 12-16 auth #3)', async () => {
    const { LiveStrip } = await import('../../components/Workout/LiveStrip');
    const beat = { name: { x: 1 }, exName: 'Presa', engineName: 'Leg Press', setIdx: 0, sets: 3, restEndsAt: null, joinedAt: 0, ts: 0 };
    render(<LiveStrip live={{ others: [{ uid: 'friend', beat }], cue: false, ended: false } as never} myEngineName="Leg Press" canFollow={() => false} onFollow={() => {}} />);
    expect(screen.getByTestId('live-friend-friend').textContent).toContain('[object Object]');
  });

  it('after the host ended the session, nobody posts a beat in it', async () => {
    const { startLiveSession, endLive } = await import('../../lib/liveSession');
    await befriend();
    await startLiveSession({ workoutTitle: 'Workout', exercises: [{ name: 'Presa', engineName: 'Leg Press', sets: 3 }] } as never, ['friend']);
    await endLive({ host: 'daniel' });
    switchTo('friend');
    const r = await fakeFetch('https://rtdb.test/liveSessions/daniel/beats/friend.json', {
      method: 'PUT', body: JSON.stringify({ name: 'Sade', exName: 'Presa', engineName: 'Leg Press', setIdx: 0, sets: 3, restEndsAt: null, joinedAt: DAY, ts: DAY }),
    });
    expect(r.ok).toBe(false);
  });

  it('rotation: two people alternate; with three, only the one right before you cues you', async () => {
    const { predecessor } = await import('../../lib/liveSession');
    const b = (joinedAt: number) => ({ name: '', exName: '', engineName: '', setIdx: 0, sets: 3, restEndsAt: null, joinedAt, ts: Date.now() });
    expect(predecessor('daniel', 'friend', { daniel: b(1), friend: b(2) })).toBe('daniel');
    expect(predecessor('daniel', 'daniel', { daniel: b(1), friend: b(2) })).toBe('friend');
    const three = { daniel: b(1), friend: b(3), other: b(2) };
    expect(predecessor('daniel', 'other', three)).toBe('daniel');
    expect(predecessor('daniel', 'friend', three)).toBe('other');
    expect(predecessor('daniel', 'daniel', three)).toBe('friend');
    expect(predecessor('daniel', 'friend', { daniel: b(1), friend: b(2), other: { ...b(0), done: true } })).toBe('daniel');
    // A phone that went silent (dead, closed without a goodbye) leaves the rotation.
    expect(predecessor('daniel', 'friend', { ...three, other: { ...b(2), ts: Date.now() - 20 * 60_000 } })).toBe('daniel');
  });

  it('in session: each sees the other, and "Randul tau" when the one before finishes a set', { timeout: 15000 }, async () => {
    const { startLiveSession } = await import('../../lib/liveSession');
    const { useLiveTraining } = await import('../../routes/screens/antrenor/workout/useLiveTraining');
    await befriend();
    await startLiveSession(PLAN as never, ['friend']);
    // Daniel on Leg Press, set 1 logged.
    useWorkoutStore.setState({ sessionStart: Date.now() - 600e3, restEndsAt: Date.now() + 60e3 });
    const host = renderHook(() => useLiveTraining({ exName: 'Presa', engineName: 'Leg Press', setIdx: 1, sets: 3 }));
    await waitFor(() => expect(at(['liveSessions', 'daniel', 'beats', 'daniel'])).toMatchObject({ engineName: 'Leg Press', setIdx: 1 }));
    host.unmount();
    // Sade joins on Leg Press, nothing logged yet.
    switchTo('friend');
    useWorkoutStore.setState({ liveSession: { host: 'daniel', startedAt: at(['liveSessions', 'daniel', 'startedAt']) as number }, sessionStart: Date.now(), restEndsAt: null });
    const friend = renderHook(() => useLiveTraining({ exName: 'Presa', engineName: 'Leg Press', setIdx: 0, sets: 3 }));
    await waitFor(() => expect(friend.result.current.others.map((o) => o.beat.name)).toEqual(['Daniel']));
    expect(friend.result.current.cue).toBe(false);
    // Daniel logs set 2 → Sade's turn.
    put(['liveSessions', 'daniel', 'beats', 'daniel', 'setIdx'], 2);
    await act(async () => { await new Promise((r) => setTimeout(r, 3200)); });
    await waitFor(() => expect(friend.result.current.cue).toBe(true), { timeout: 4000 });
    friend.unmount();
    useWorkoutStore.setState({ liveSession: null, sessionStart: null });
  });
});
