// ══ TRAINING FRIENDS — log once, the friends you trained with get the session ══
// Founder 2026-10-23: he and his friend train together (same exercises, same
// weights). 2026-11-07 ("Training partner e cam clumsy... ceva gen friend list...
// today we train together"): the 6-letter code was never used (his code expired
// unanswered), so friends are added BY EMAIL and a session goes out on its own to
// whoever you picked "Cu cine te antrenezi azi?" for. RTDB (database.rules.json,
// probed live before the client shipped):
//
//   friendRequests/<emailKey>/<fromUid> {name, ts}   readable by that email's owner
//                                                    (auth.token.email) + the sender
//   users/<uid>/partners/<friendUid>     {name, since} the allowlist (own node)
//   partnerInbox/<uid>/<msgId>          {type, from, ts, …} readable by <uid>; created
//                                       by a listed friend, or an 'accept' answering a
//                                       request <uid> sent to the writer's email
//
// Add: I write a request under their email → their app shows "<name> vrea sa va
// antrenati impreuna" → Accepta lists me and drops an 'accept' in my inbox → my next
// check lists them. A sent session waits in the friend's inbox until they answer
// "L-ai facut si tu?". Accepting drops what THEY can't do (their refusals + "Nu pot
// face asta" list), recomputes PRs against their own history and moves their streak —
// the same writes as a session they finished themselves.

import { buildAuthUrl, FIREBASE_FETCH_TIMEOUT_MS } from '../../firebase.js';
import { getAuthState } from '../../auth.js';
import { DB } from '../../db.js';
import { t } from '../../i18n/index.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { movementKey } from '../../engine/sessionBuilder.js';
import { buildExclusionTokens, isExcludedMovement } from '../../engine/movementExclusion.js';
import { isEquipmentMissingExercise } from '../../engine/schedule/scheduleAdapter.js';
import { bodyweightFraction, effectiveLoadKg, isBodyweightExercise } from '../../engine/bodyweightLoad.js';
import { getCurrentWeightKg } from './userProfile';
import { isEnabled } from '../../util/featureFlags.js';
import { loadOf } from '../../engine/dp/assistedLift.js';
import { useOnboardingStore } from '../stores/onboardingStore';
import { useProgresStore } from '../stores/progresStore';
import { useWorkoutStore } from '../stores/workoutStore';
import { stampAfter } from './storeMerge';
import type { LastSessionSummary, LogEntry, SessionExerciseBreakdown } from '../stores/workoutStore';
import { enrichExercisesWithPR, refreshPRRecordsFromLogs } from './prRecordsWriteback';
import { toExerciseDisplay } from './exerciseDisplay';
import { formatKg } from './format';

export interface Friend { uid: string; name: string; since: number }
export interface FriendRequest { from: string; name: string; ts: number }

/** The part of a finished session that travels to a friend. */
export interface SharedSession {
  title: string;
  ts: number;
  durationMin?: number;
  exercises: SessionExerciseBreakdown[];
}

export interface PartnerSessionMessage { id: string; from: string; name: string; ts: number; session: SharedSession }

export interface InboxCheck { sessions: PartnerSessionMessage[]; requests: FriendRequest[] }

const FRIENDS_KEY = 'wv2-partner';
const OUTBOX_KEY = 'wv2-partner-outbox';
const SENT_KEY = 'wv2-partner-sent';
const MY_NAME_KEY = 'wv2-partner-myname';
const ASKED_KEY = 'wv2-partner-asked';
const OUTBOX_TTL_MS = 7 * 86_400_000;
const EMAIL_RE = /^[^\s@/#$[\]]+@[^\s@/#$[\]]+\.[^\s@/#$[\]]+$/;

export function partnerEnabled(): boolean {
  return isEnabled('partner_sync_v1');
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch { return fallback; }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* quota / private mode — the cloud copy stays authoritative */ }
}

function myUid(): string | null {
  return getAuthState()?.uid ?? null;
}

/** The signed-in email, read from the ID token (the same claim the rules check). */
export function myEmail(): string | null {
  const token = getAuthState()?.idToken;
  const part = typeof token === 'string' ? token.split('.')[1] : undefined;
  if (!part) return null;
  try {
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { email?: unknown };
    return typeof json.email === 'string' ? json.email.trim().toLowerCase() : null;
  } catch { return null; }
}

/** RTDB key for an email — the rules compute the same: lower case, '.' → ','. */
export function emailKey(email: string): string {
  return email.trim().toLowerCase().split('.').join(',');
}

async function rest(path: string, method: 'GET' | 'PUT' | 'DELETE' = 'GET', body?: unknown): Promise<{ ok: boolean; data: unknown; denied?: boolean }> {
  try {
    const r = await fetch(await buildAuthUrl(path), {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
      signal: AbortSignal.timeout(FIREBASE_FETCH_TIMEOUT_MS),
    });
    return { ok: r.ok, data: r.ok && method === 'GET' ? await r.json() : null, denied: r.status === 401 || r.status === 403 };
  } catch { return { ok: false, data: null }; }
}

/** Last known friends (instant UI); checkPartnerInbox refreshes them from the cloud. */
export function cachedFriends(): Friend[] {
  const v = read<unknown>(FRIENDS_KEY, []);
  return Array.isArray(v) ? (v as Friend[]) : [];
}

/** Emails I asked and that have not answered yet. */
export function askedEmails(): string[] {
  return read<string[]>(ASKED_KEY, []);
}

/** True while there is something to poll for: a friend, or a request of mine out. */
export function partnerPollWorthy(): boolean {
  return cachedFriends().length > 0 || askedEmails().length > 0;
}

export function myPartnerName(): string {
  return read<string>(MY_NAME_KEY, '');
}

export function setMyPartnerName(name: string): void {
  const next = name.trim().slice(0, 40);
  // Left as it was (the field saves on blur): an empty one on a phone that has not read the
  // account yet would otherwise count as clearing the name there.
  if (next !== myPartnerName()) DB.set(MY_NAME_KEY, next);
}

export function wasSentToFriend(sessionTs: number, friendUid: string): boolean {
  return read<string[]>(SENT_KEY, []).includes(`${sessionTs}:${friendUid}`);
}

async function fetchFriends(uid: string): Promise<Friend[] | undefined> {
  const r = await rest(`users/${uid}/partners`);
  if (!r.ok || myUid() !== uid) return undefined; // answered after a sign-out: not this account's list
  const friends = Object.entries((r.data ?? {}) as Record<string, { name?: string; since?: number }>)
    .map(([fuid, v]) => ({ uid: fuid, name: String(v?.name ?? ''), since: Number(v?.since ?? 0) }))
    .sort((a, b) => a.since - b.since);
  write(FRIENDS_KEY, friends);
  return friends;
}

/** Whom I asked, kept in my own node too: the rules let nobody list the requests a user
 *  sent, so another device ("Delete now", a data reset) could not take them back. */
const sentPath = (uid: string, key = ''): string => `users/${uid}/friendRequestsSent${key && `/${key}`}`;

/** The email keys of every request sent from any device of mine. */
export async function sentRequestKeys(): Promise<string[]> {
  const uid = myUid();
  return uid ? Object.keys(((await rest(sentPath(uid))).data ?? {}) as object) : [];
}

export type RequestResult = 'ok' | 'invalid' | 'self' | 'already' | 'error';

/** Ask someone by the email they sign in with; they answer in their own app. */
export async function sendFriendRequest(rawEmail: string): Promise<RequestResult> {
  const uid = myUid();
  const name = myPartnerName();
  if (!uid || !name) return 'error';
  const email = rawEmail.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return 'invalid';
  if (email === myEmail()) return 'self';
  if (askedEmails().includes(email)) return 'already';
  await rest(sentPath(uid, emailKey(email)), 'PUT', Date.now());
  const r = await rest(`friendRequests/${emailKey(email)}/${uid}`, 'PUT', { name, ts: Date.now() });
  if (!r.ok) return 'error';
  write(ASKED_KEY, [...askedEmails(), email]);
  return 'ok';
}

/** Take back a request nobody answered. */
export async function cancelFriendRequest(email: string): Promise<boolean> {
  const uid = myUid();
  if (!uid) return false;
  const r = await rest(`friendRequests/${emailKey(email)}/${uid}`, 'DELETE');
  if (r.ok) {
    write(ASKED_KEY, askedEmails().filter((e) => e !== email));
    await rest(sentPath(uid, emailKey(email)), 'DELETE');
  }
  return r.ok;
}

/** "Accepta": list them, tell them (their next check lists me), clear the request. */
export async function acceptFriendRequest(req: FriendRequest): Promise<boolean> {
  const uid = myUid();
  const email = myEmail();
  if (!uid || !email) return false;
  const now = Date.now();
  const listed = await rest(`users/${uid}/partners/${req.from}`, 'PUT', { name: req.name, since: now });
  if (!listed.ok) return false;
  const told = await rest(`partnerInbox/${req.from}/a_${uid}_${now}`, 'PUT', { type: 'accept', from: uid, name: myPartnerName(), email, ts: now });
  if (!told.ok) {
    await rest(`users/${uid}/partners/${req.from}`, 'DELETE');
    return false;
  }
  await rest(`friendRequests/${emailKey(email)}/${req.from}`, 'DELETE');
  write(FRIENDS_KEY, [...cachedFriends().filter((f) => f.uid !== req.from), { uid: req.from, name: req.name, since: now }]);
  return true;
}

/** "Refuza": the request just goes away (the sender sees it unanswered, then gone). */
export async function declineFriendRequest(req: FriendRequest): Promise<boolean> {
  const email = myEmail();
  if (!email) return false;
  return (await rest(`friendRequests/${emailKey(email)}/${req.from}`, 'DELETE')).ok;
}

/** Remove a friend on both sides (their app drops me at its next check). */
export async function removeFriend(friendUid: string): Promise<boolean> {
  const uid = myUid();
  if (!uid) return false;
  const now = Date.now();
  await rest(`partnerInbox/${friendUid}/u_${uid}_${now}`, 'PUT', { type: 'unpair', from: uid, ts: now });
  // An ex-friend kept reading my live session and posting beats in it until my next
  // Start (Codex fix-review 12-16 auth #3). Best effort: no session → a no-op DELETE.
  await rest(`liveSessions/${uid}/members/${friendUid}`, 'DELETE');
  await rest(`liveSessions/${uid}/beats/${friendUid}`, 'DELETE');
  // And I am out of his, if I am in it now.
  await rest(`liveSessions/${friendUid}/beats/${uid}`, 'DELETE');
  if (useWorkoutStore.getState().liveSession?.host === friendUid) useWorkoutStore.getState().setLiveSession(null);
  const r = await rest(`users/${uid}/partners/${friendUid}`, 'DELETE');
  if (r.ok) {
    write(FRIENDS_KEY, cachedFriends().filter((f) => f.uid !== friendUid));
    write(OUTBOX_KEY, read<OutboxItem[]>(OUTBOX_KEY, []).filter((x) => x.to !== friendUid));
  }
  return r.ok;
}

const WITHDRAW_TIMEOUT_MS = 8000;

/** Data reset / account deletion: take back what waits with other people, before this
 *  device forgets whom it asked — my unanswered requests, my live session, my place in a
 *  friend's. The friends themselves stay (an account restored within 30 days comes back
 *  whole). Best effort: never holds the reset or the deletion for longer than 8 s. */
export async function withdrawShared(): Promise<void> {
  const uid = myUid();
  if (!uid) return;
  const asked = askedEmails().map(emailKey); // now: a reset wipes them right after this call
  await Promise.race([
    Promise.all([
      sentRequestKeys().then((sent) => Promise.all([...new Set([...asked, ...sent])].map((k) => rest(`friendRequests/${k}/${uid}`, 'DELETE'))))
        .then((gone) => (gone.every((r) => r.ok) ? rest(sentPath(uid), 'DELETE') : null)),
      rest(`liveSessions/${uid}`, 'DELETE'),
      // The rules allow it only while that session is open and I am in it.
      ...cachedFriends().map((f) => rest(`liveSessions/${f.uid}/beats/${uid}`, 'DELETE')),
    ]),
    new Promise<void>((resolve) => { setTimeout(resolve, WITHDRAW_TIMEOUT_MS); }),
  ]);
}

/** "Delete now", with the account node already gone: every friend drops me at the next
 *  check (the same message as "remove friend"), and the requests waiting for me go, with
 *  the ones I sent (`sentKeys`, read before the node went). */
export async function leaveFriendsForGood(friendUids: readonly string[], sentKeys: readonly string[] = []): Promise<void> {
  const uid = myUid();
  if (!uid) return;
  const now = Date.now();
  const email = myEmail();
  const incoming = email ? await rest(`friendRequests/${emailKey(email)}`) : { ok: false, data: null };
  await Promise.all([
    ...friendUids.map((f) => rest(`partnerInbox/${f}/u_${uid}_${now}`, 'PUT', { type: 'unpair', from: uid, ts: now })),
    ...friendUids.map((f) => rest(`liveSessions/${f}/beats/${uid}`, 'DELETE')),
    ...Object.keys((incoming.data ?? {}) as object).map((from) => rest(`friendRequests/${emailKey(email!)}/${from}`, 'DELETE')),
    ...sentKeys.map((k) => rest(`friendRequests/${k}/${uid}`, 'DELETE')),
  ]);
}

// A bodyweight set is stored as bodyweight + belt, so his pull-ups read 110 kg on a
// 60 kg friend's records, and the friend could work out his weight. Only the belt
// weight leaves the phone: as `addedKg`, which the receiver puts on his own bodyweight,
// and as `kg`, which every version requires (an older app reads addedKg the same way).
type SharedSet = SessionExerciseBreakdown['sets'][number] & { addedKg?: number };

/** The body weight a session was logged on: a weigh-in saved later did not count in it. */
function weightWhen(ts: number): number {
  const known = useProgresStore.getState().weightLog.filter((e) => (e.editedAt ?? e.ts) <= ts);
  return Number(known.length > 0
    ? known.reduce((m, e) => (e.date > m.date ? e : m)).kg
    : useOnboardingStore.getState().data.weight ?? getCurrentWeightKg());
}

/** The added load alone. Never below 0: the app has no assisted entry, so a lower total
 *  is a set logged before the weight was known. Weight unknown now: the total may still
 *  hold it (its entry was deleted since), so nothing is claimed. */
function beltKg(name: string, kg: number, bodyKg: number): number {
  if (!(bodyKg > 0) && bodyweightFraction(name) > 0) return 0;
  return Math.max(0, kg - effectiveLoadKg(name, 0, bodyKg));
}

function onMyBodyweight(name: string, s: SharedSet): SessionExerciseBreakdown['sets'][number] {
  const { addedKg, ...set } = s;
  const mine = Number(getCurrentWeightKg());
  return typeof addedKg === 'number' && Number.isFinite(addedKg) && isBodyweightExercise(name) && mine > 0
    ? { ...set, kg: effectiveLoadKg(name, addedKg, mine) }
    : set;
}

function volumeAndPeak(sets: ReadonlyArray<{ kg: number; reps: number }>): { totalVolume: number; peakOneRM: number } {
  return {
    totalVolume: sets.reduce((v, s) => v + s.kg * s.reps, 0),
    peakOneRM: Math.round(Math.max(0, ...sets.map((s) => s.kg * (1 + s.reps / 30))) * 10) / 10,
  };
}

function toShared(summary: LastSessionSummary): SharedSession {
  const bodyKg = weightWhen(summary.ts);
  return {
    title: summary.title,
    ts: summary.ts,
    ...(typeof summary.durationMin === 'number' ? { durationMin: summary.durationMin } : {}),
    exercises: (summary.exercises ?? []).map((e) => {
      const name = e.engineName ?? e.exerciseName;
      const onBody = isBodyweightExercise(name);
      const sets: SharedSet[] = e.sets.map((s) => {
        const kg = onBody ? beltKg(name, s.kg, bodyKg) : s.kg;
        return {
          kg,
          reps: s.reps,
          rating: s.rating,
          timestamp: s.timestamp,
          ...(s.durationSec ? { durationSec: s.durationSec } : {}),
          ...(onBody ? { addedKg: kg } : {}),
        };
      });
      return {
        exerciseId: e.exerciseId,
        exerciseName: e.exerciseName,
        ...(e.engineName ? { engineName: e.engineName } : {}),
        sets,
        // Both totals carry the body weight too.
        ...(onBody ? volumeAndPeak(sets) : { totalVolume: e.totalVolume, peakOneRM: e.peakOneRM }),
      };
    }),
  };
}

interface OutboxItem { to: string; id: string; body: Record<string, unknown> }

/** Send a finished session to one friend. Offline (or before they listed me) it waits
 *  in an outbox the next inbox check retries; the UI shows it sent either way. */
export async function sendSessionToFriend(summary: LastSessionSummary, friendUid: string): Promise<boolean> {
  const uid = myUid();
  if (!uid || !cachedFriends().some((f) => f.uid === friendUid)) return false;
  const item: OutboxItem = {
    to: friendUid,
    id: `s_${summary.ts}`,
    body: { type: 'session', from: uid, name: myPartnerName(), ts: Date.now(), session: toShared(summary) },
  };
  // Sent = trained together: what they did is no sign of his own preference (regularLifts.js).
  useWorkoutStore.setState((s) => ({
    sessionsHistory: s.sessionsHistory.map((x) => (x.ts === summary.ts && !x.withFriends
      ? { ...x, withFriends: true, editedAt: stampAfter(x.editedAt) } : x)),
  }));
  const mark = `${summary.ts}:${friendUid}`;
  write(SENT_KEY, [...read<string[]>(SENT_KEY, []).filter((x) => x !== mark), mark].slice(-100));
  const r = await rest(`partnerInbox/${item.to}/${item.id}`, 'PUT', item.body);
  if (!r.ok) {
    write(OUTBOX_KEY, [...read<OutboxItem[]>(OUTBOX_KEY, []).filter((x) => !(x.id === item.id && x.to === item.to)), item]);
  }
  return true;
}

async function flushOutbox(friendUids: ReadonlySet<string>): Promise<void> {
  const items = read<OutboxItem[]>(OUTBOX_KEY, []);
  if (items.length === 0) return;
  const left: OutboxItem[] = [];
  for (const it of items) {
    if (!friendUids.has(it.to) || Date.now() - Number(it.body.ts) > OUTBOX_TTL_MS) continue;
    const r = await rest(`partnerInbox/${it.to}/${it.id}`, 'PUT', it.body);
    if (!r.ok) left.push(it);
  }
  write(OUTBOX_KEY, left.length > 0 ? left : null);
}

function validSharedSet(s: unknown): boolean {
  const { kg, reps } = (s ?? {}) as { kg?: unknown; reps?: unknown };
  return typeof kg === 'number' && Number.isFinite(kg) && kg >= 0 && kg <= 1000
    && typeof reps === 'number' && Number.isInteger(reps) && reps >= 0 && reps <= 100;
}

/**
 * Refresh the friends, apply 'accept' / 'unpair' messages, drop my requests nobody
 * holds any more, retry the outbox; return the sessions waiting for an answer (oldest
 * first) and the friend requests addressed to me.
 */
export async function checkPartnerInbox(): Promise<InboxCheck> {
  const none: InboxCheck = { sessions: [], requests: [] };
  const uid = myUid();
  if (!uid || !partnerEnabled()) return none;
  const fetched = await fetchFriends(uid);
  if (fetched === undefined) return none;
  let friends = fetched;
  const email = myEmail();
  const incoming = email ? await rest(`friendRequests/${emailKey(email)}`) : { ok: false, data: null };
  const requests = Object.entries((incoming.ok ? incoming.data ?? {} : {}) as Record<string, { name?: string; ts?: number }>)
    .filter(([from]) => from !== uid && !friends.some((f) => f.uid === from))
    .map(([from, v]) => ({ from, name: String(v?.name ?? ''), ts: Number(v?.ts ?? 0) }))
    .sort((a, b) => a.ts - b.ts);
  // Always read the inbox: a request sent from ANOTHER device of mine leaves no trace
  // here (founder 2026-11-08: Dan's 'accept' sat unread on the phone until the PC,
  // which had sent the request, opened the app).
  const inbox = await rest(`partnerInbox/${uid}`);
  if (myUid() !== uid) return none; // signed out meanwhile: none of this is the next account's
  if (!inbox.ok) return { sessions: [], requests };
  const msgs = Object.entries((inbox.data ?? {}) as Record<string, Record<string, unknown>>)
    .sort(([, a], [, b]) => Number(a.ts) - Number(b.ts));
  const sessions: PartnerSessionMessage[] = [];
  for (const [id, m] of msgs) {
    const from = String(m.from ?? '');
    if (m.type === 'accept') {
      // The name lands in my friend list as typed by the other side (Codex fix-review 12-16 auth #1).
      const name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) : '';
      if (!friends.some((f) => f.uid === from)) {
        const listed = await rest(`users/${uid}/partners/${from}`, 'PUT', { name, since: Date.now() });
        if (!listed.ok) continue;
        friends = [...friends, { uid: from, name, since: Date.now() }];
        write(FRIENDS_KEY, friends);
      }
      const answeredBy = String(m.email ?? '').toLowerCase();
      write(ASKED_KEY, askedEmails().filter((e) => e !== answeredBy));
      if (EMAIL_RE.test(answeredBy)) await rest(sentPath(uid, emailKey(answeredBy)), 'DELETE');
      // We asked each other at once: their request to me is answered too. Left there, it kept
      // their "waiting" on, and came back as a new request if we stopped training together.
      if (email && incoming.ok && (incoming.data as Record<string, unknown> | null)?.[from] !== undefined) await rest(`friendRequests/${emailKey(email)}/${from}`, 'DELETE');
      await rest(`partnerInbox/${uid}/${id}`, 'DELETE');
      continue;
    }
    if (m.type === 'unpair' && friends.some((f) => f.uid === from)) {
      await rest(`users/${uid}/partners/${from}`, 'DELETE');
      // Both ways: the one who left no longer reads or posts in my live session either.
      await rest(`liveSessions/${uid}/members/${from}`, 'DELETE');
      await rest(`liveSessions/${uid}/beats/${from}`, 'DELETE');
      friends = friends.filter((f) => f.uid !== from);
      write(FRIENDS_KEY, friends);
      await rest(`partnerInbox/${uid}/${id}`, 'DELETE');
      continue;
    }
    const session = m.session as SharedSession | undefined;
    const friend = friends.find((f) => f.uid === from);
    // Every exercise must carry a name and a sets array — a malformed one would
    // throw while the inbox renders it, on every launch (the message stays put).
    // Each set too: kg as an object crashed the render, a string kg made NaN volume
    // on import (Codex fix-review 12-16 auth #2).
    if (m.type === 'session' && friend && session && Array.isArray(session.exercises)
      && session.exercises.every((e) => typeof (e?.engineName ?? e?.exerciseName) === 'string' && Array.isArray(e?.sets)
        && e.sets.every(validSharedSet))) {
      sessions.push({ id, from, name: String(m.name ?? '') || friend.name, ts: Number(m.ts), session });
      continue;
    }
    // Stale (a former friend's leftovers, an unknown type).
    await rest(`partnerInbox/${uid}/${id}`, 'DELETE');
  }
  // A request of mine that is gone without an 'accept' was declined (or cancelled).
  const asked = askedEmails();
  if (asked.length > 0) {
    const still: string[] = [];
    for (const e of asked) {
      const r = await rest(`friendRequests/${emailKey(e)}/${uid}`);
      if (!r.ok || r.data !== null) still.push(e);
      else await rest(sentPath(uid, emailKey(e)), 'DELETE');
    }
    if (myUid() !== uid) return none;
    write(ASKED_KEY, still);
  }
  await flushOutbox(new Set(friends.map((f) => f.uid)));
  // A friend made by an accept read just above no longer shows as a request.
  return { sessions, requests: requests.filter((r) => !friends.some((f) => f.uid === r.from)) };
}

/** Exercises the receiver can't do (refusals + per-exercise list) are left out. */
export function planPartnerImport(session: SharedSession): { exercises: SessionExerciseBreakdown[]; skipped: string[] } {
  const refused = useOnboardingStore.getState().data?.refusedPatterns;
  const excl = Array.isArray(refused) && refused.length > 0
    ? buildExclusionTokens([], refused, {
      kneeSafeQuads: isEnabled('dp_knee_safe_quads_v1'),
      shoulderSafe: isEnabled('dp_shoulder_safe_v1'),
    })
    : null;
  const exercises: SessionExerciseBreakdown[] = [];
  const skipped: string[] = [];
  for (const e of session.exercises) {
    const name = e.engineName ?? e.exerciseName;
    const token = movementKey(name, getExerciseMetadata(name)).split('::')[1] ?? '';
    if (isEquipmentMissingExercise(name) || (excl && isExcludedMovement(name, token, excl))) {
      skipped.push(toExerciseDisplay(name).name);
    } else if (e.sets.length > 0) {
      // What the sheet shows is what gets saved: bodyweight lifts on my own weight.
      exercises.push(isBodyweightExercise(name) ? { ...e, sets: e.sets.map((x) => onMyBodyweight(name, x)) } : e);
    }
  }
  return { exercises, skipped };
}

/** "Da, adauga": the session joins my history exactly as if I had logged it. */
export async function acceptPartnerSession(msg: PartnerSessionMessage): Promise<boolean> {
  const { exercises: kept } = planPartnerImport(msg.session);
  if (kept.length > 0) {
    const base = kept.map((e) => {
      const name = e.engineName ?? e.exerciseName;
      const sets = e.sets.map(({ isPR: _p, prType: _t, ...s }) => s);
      return {
        ...e,
        exerciseName: toExerciseDisplay(name).name,
        sets,
        ...(isBodyweightExercise(name) ? volumeAndPeak(sets) : {}),
      };
    });
    const exercises = enrichExercisesWithPR(base, (DB.get<LogEntry[]>('logs') ?? []) as LogEntry[]);
    const sets = exercises.reduce((n, e) => n + e.sets.length, 0);
    const volume = exercises.reduce((v, e) => v + e.sets.reduce((x, s) => x + loadOf(e.engineName ?? e.exerciseName, s.kg) * s.reps, 0), 0);
    const minutes = msg.session.durationMin ?? 0;
    useWorkoutStore.getState().importSession({
      title: msg.session.title,
      meta: t('postRpe.metaTemplate', {
        sets: sets === 1 ? `1 ${t('common.set')}` : `${sets} ${t('common.setsPlural')}`,
        minutes,
        kg: formatKg(volume),
      }),
      ts: msg.session.ts,
      sets,
      durationMin: minutes,
      volumeKg: volume,
      exercises,
      fromPartner: msg.name,
    });
    refreshPRRecordsFromLogs();
  }
  return dismissPartnerSession(msg);
}

/** "Nu" (or after accepting): the message leaves the inbox. */
export async function dismissPartnerSession(msg: PartnerSessionMessage): Promise<boolean> {
  const uid = myUid();
  if (!uid) return false;
  return (await rest(`partnerInbox/${uid}/${msg.id}`, 'DELETE')).ok;
}

// The live training session (liveSession.ts) talks to the same RTDB the same way.
export { rest as partnerRest, myUid as partnerUid };
