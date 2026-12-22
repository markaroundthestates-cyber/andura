// ══ LIVE SESSION — training together, each on his own weights ════════════════
// Founder 2026-11-07: "sa ii dea si lui in aplicatie antrenamentul meu, si sa ii
// porneasca sesiune independenta... sau cat e la mine pauza sa ii inceapa lui"
// (and "daca o sa fim 3 oameni"). The host picks friends on "Cu cine te antrenezi
// azi?"; Start publishes
//
//   liveSessions/<host> {hostName, title, sessionType, startedAt, members, plan,
//                        beats: {<uid>: Beat}, endedAt}
//
// (host writes it; his LISTED friends may be members, read it and write only their
// own beat — database.rules.json, probed live). A friend's app finds the invite,
// "Hai" opens the preview with the host's exercises prescribed for HIM
// (livePlan.ts), and from then each phone posts a beat on every change (exercise,
// set, rest) and reads the others' every few seconds: where each one is, and
// "Randul tau" when the one before you in the rotation (host, then friends in the
// order they joined) finishes a set on the exercise you are on.

import { cachedFriends, myPartnerName, partnerRest as rest, partnerUid as myUid } from './partner';
import { useWorkoutStore } from '../stores/workoutStore';
import type { LivePlan } from '../stores/workoutStore';
import type { PlannedWorkoutOutput } from './engineWrappers';

export interface Beat {
  name: string;
  exName: string;
  engineName: string;
  setIdx: number;
  sets: number;
  restEndsAt: number | null;
  joinedAt: number;
  ts: number;
  done?: boolean;
  /** startedAt of the session it was sent for: the host's next one lives at the same path. */
  session?: number;
  /** Machines I marked busy ("Ocupat") in the last BUSY_SYNC_MS (founder 2026-11-22). */
  busy?: OrderMark[];
  /** Exercises I pulled forward ("Fa-l acum") in the last BUSY_SYNC_MS (founder 2026-12-21).
   *  Its own field: an older app reading `busy` must never defer what was brought forward. */
  now?: OrderMark[];
  /** The slot my exercise stands for, when it was replaced (live_leader_v1). */
  of?: string;
  /** Host only: every slot he replaced and what stands in it now (live_leader_v1). */
  swaps?: SlotSwap[];
}

/** `of` = the slot (the exercise the session was published with), `to` = what the host does there. */
export interface SlotSwap { of: string; to: string }

/** One order change in a beat. `of` = the host engineName the slot runs for (livePlan);
 *  `after` = the exercise a deferred one now sits right after (so the friend lands it there). */
export interface OrderMark { engineName: string; at: number; of?: string; after?: string }

// Founder 2026-11-22: "când dau busy la un aparat, iar Dan e cu mine în sesiune... și are
// același aparat... nu ar fi normal să i se sincronizeze și lui busy-ul meu?" — a busy
// mark travels in the beat; a friend whose CURRENT exercise is that machine, not started
// yet, gets the same move (useLiveTraining → Workout deferCurrentForPartner). Older marks
// are stale: the machine has likely freed up.
export const BUSY_SYNC_MS = 5 * 60_000;

export interface LiveState {
  hostName: string;
  endedAt: number | null;
  beats: Record<string, Beat>;
}

export interface LiveInvite { host: string; plan: LivePlan }

const INVITE_TTL_MS = 3 * 3_600_000;
const ANSWERED_KEY = 'wv2-live-answered';

function answered(): string[] {
  try { return JSON.parse(localStorage.getItem(ANSWERED_KEY) ?? '[]') as string[]; } catch { return []; }
}

const RETRY_MS = 10_000;
const PUBLISH_TRIES = 90; // 15 min: from a basement changing room to the first sets
const END_TRIES = 12;
let publishNo = 0; // a newer Start replaces one still waiting for signal

/** Send until it lands (gyms lose signal); false = gave up, or `still` said stop. */
async function untilSent(send: () => Promise<boolean>, still: () => boolean, tries: number): Promise<boolean> {
  for (let i = 0; i < tries && still(); i++) {
    if (await send()) return true;
    await new Promise((r) => setTimeout(r, RETRY_MS));
  }
  return false;
}

// "Hai" tapped, Start not yet: not asked again over the preview, but only in memory — an
// app that dies there (or a tap on Back) must find the invite again.
const held = new Set<string>();
const keyOf = (host: string, plan: { startedAt: number }): string => `${host}:${plan.startedAt}`;

export function holdInvite(plan: LivePlan): () => void {
  held.add(keyOf(plan.host, plan));
  return () => { held.delete(keyOf(plan.host, plan)); };
}

/** Neither answered nor being joined (an answer can land while a check is under way). */
export function inviteOpen(i: LiveInvite): boolean {
  const k = keyOf(i.host, i.plan);
  return !held.has(k) && !answered().includes(k);
}

/** A paused workout with sets in it: Start over it saves those sets on their own day
 *  (startSession + reactBoot's rescue), and the invite says so before the answer. */
export function pausedSetsWaiting(): boolean {
  return Object.values(useWorkoutStore.getState().pausedSnapshot?.history ?? {}).some((sets) => sets.length > 0);
}

// The sessions I joined and left before the end: no dialog asks again, the hub offers the way back.
const LEFT_KEY = 'wv2-live-left';
const leftKeys = (): string[] => { try { return JSON.parse(localStorage.getItem(LEFT_KEY) ?? '[]') as string[]; } catch { return []; } };
const keepLeft = (keys: string[]): void => { try { localStorage.setItem(LEFT_KEY, JSON.stringify(keys.slice(-5))); } catch { /* private mode */ } };
export const hasLeft = (): boolean => leftKeys().length > 0;
export const forgetLeft = (i: LiveInvite): void => keepLeft(leftKeys().filter((k) => k !== keyOf(i.host, i.plan)));
export function noteLeft(live: { host: string; startedAt: number }): void {
  const k = keyOf(live.host, live);
  if (live.host !== myUid()) keepLeft([...leftKeys().filter((x) => x !== k), k]);
}

/** Host: publish today's session for the friends picked on the TimeBudget step. Without
 *  signal it keeps trying while this workout (its picks) is still the one going on. */
export async function startLiveSession(workout: PlannedWorkoutOutput, friendUids: readonly string[]): Promise<boolean> {
  const uid = myUid();
  const friends = cachedFriends().filter((f) => friendUids.includes(f.uid));
  if (!uid || friends.length === 0) return false;
  const startedAt = Date.now();
  const picks = (): string => useWorkoutStore.getState().sessionTrainWith.join();
  const mine = picks();
  const no = ++publishNo;
  const still = (): boolean => no === publishNo && myUid() === uid && picks() === mine;
  const body = {
    hostName: myPartnerName(),
    title: workout.workoutTitle,
    ...(workout.sessionType ? { sessionType: workout.sessionType } : {}),
    startedAt,
    members: Object.fromEntries(friends.map((f) => [f.uid, true])),
    plan: workout.exercises.map((e) => ({ engineName: e.engineName ?? e.name, sets: e.sets })),
  };
  if (!(await untilSent(async () => (await rest(`liveSessions/${uid}`, 'PUT', body)).ok, still, PUBLISH_TRIES))) return false;
  // Dropped while the invite was on its way: close it, and keep it off the next workout.
  if (!still()) {
    if (no === publishNo) await endLive({ host: uid, startedAt });
    return false;
  }
  useWorkoutStore.getState().setLiveSession({ host: uid, startedAt });
  return true;
}

/** Friend: a session I left that its host is still in (a phone silent for long is not in it). */
export async function findLeftSession(): Promise<LiveInvite | null> {
  return (await findLiveInvites(true)).at(-1) ?? null;
}

/** Friend: a live session one of my friends started with me, not answered yet (`left`: one I left). */
export async function findLiveInvites(left = false): Promise<LiveInvite[]> {
  const uid = myUid();
  if (!uid) return [];
  const out: LiveInvite[] = [];
  for (const f of cachedFriends()) {
    const r = await rest(`liveSessions/${f.uid}`);
    const d = (r.ok ? r.data : null) as {
      hostName?: string; title?: string; sessionType?: string; startedAt?: number; endedAt?: number;
      members?: Record<string, boolean>; plan?: Array<{ engineName: string; sets: number }>; beats?: Record<string, Beat>;
    } | null;
    if (!d || d.endedAt || d.beats?.[f.uid]?.done || !d.members?.[uid] || !Array.isArray(d.plan) || typeof d.startedAt !== 'number') continue;
    if (Date.now() - d.startedAt > INVITE_TTL_MS) continue;
    // Already in it on another device of mine.
    const own = d.beats?.[uid];
    if (!left && own && (own.session === undefined || own.session === d.startedAt)) continue;
    if (left && (!leftKeys().includes(`${f.uid}:${d.startedAt}`) || Date.now() - Number(d.beats?.[f.uid]?.ts ?? d.startedAt) > STALE_BEAT_MS)) continue;
    // A plan row without a string name is not a plan the app wrote (Codex fix-review 12-16 auth #2).
    if (!d.plan.every((e) => typeof e?.engineName === 'string')) continue;
    out.push({
      host: f.uid,
      plan: {
        host: f.uid,
        hostName: String(d.hostName || f.name),
        title: String(d.title ?? ''),
        ...(d.sessionType ? { sessionType: d.sessionType } : {}),
        startedAt: d.startedAt,
        // sets 1e300 made the invite sheet allocate an array per set and white-screen
        // the app (Codex fix-review 12-16 auth #2): an integer 1-20, like a real plan.
        exercises: d.plan.map((e) => ({ engineName: e.engineName, sets: Math.min(20, Math.max(1, Math.round(Number(e.sets) || 3))) })),
      },
    });
  }
  return left ? out : out.filter(inviteOpen);
}

/** Started with him, or "Nu azi" — either way, don't ask again for this session. */
export function markInviteAnswered(invite: LiveInvite): void {
  try { localStorage.setItem(ANSWERED_KEY, JSON.stringify([...answered(), keyOf(invite.host, invite.plan)].slice(-20))); } catch { /* private mode */ }
}

let beatOnTheWay: Promise<unknown> = Promise.resolve();

/** False = it did not leave the phone, send it again (a refused one never will: settled). */
export async function writeBeat(live: { host: string; startedAt?: number }, beat: Omit<Beat, 'name' | 'ts'>): Promise<boolean> {
  const uid = myUid();
  if (!uid) return true;
  const sent = rest(`liveSessions/${live.host}/beats/${uid}`, 'PUT', { ...beat, ...(live.startedAt === undefined ? {} : { session: live.startedAt }), name: myPartnerName(), ts: Date.now() });
  beatOnTheWay = sent;
  const r = await sent;
  return r.ok || r.denied === true;
}

/** null = no signal, keep what is on screen. */
export async function readLive(live: { host: string; startedAt?: number }): Promise<LiveState | null> {
  const r = await rest(`liveSessions/${live.host}`);
  if (!r.ok && !r.denied) return null;
  const d = r.data as { hostName?: string; startedAt?: number; endedAt?: number; beats?: Record<string, Beat> } | null;
  // I was removed from it, it was taken down, or the host started another: nobody here.
  if (!d || (live.startedAt !== undefined && d.startedAt !== live.startedAt)) return { hostName: '', endedAt: Date.now(), beats: {} };
  const beats = Object.fromEntries(Object.entries(d.beats ?? {}).filter(([, b]) => b.session === undefined || b.session === d.startedAt));
  return { hostName: String(d.hostName ?? ''), endedAt: typeof d.endedAt === 'number' ? d.endedAt : null, beats };
}

/** Whoever posts beats in my live session is in it: kept with it until the save. */
export function noteLiveFriends(live: { startedAt: number }, beats: Record<string, Beat>): void {
  const now = useWorkoutStore.getState().liveSession;
  if (now?.startedAt !== live.startedAt) return;
  const seen = now.friends ?? [];
  const added = Object.keys(beats).filter((u) => u !== myUid() && !seen.includes(u));
  if (added.length > 0) useWorkoutStore.getState().setLiveSession({ ...now, friends: [...seen, ...added] });
}

/** For the saved session: who else was in its live session (the host, whoever posted beats). */
export function liveWith(live: { host: string; friends?: string[] } | null): { liveWith?: string[] } {
  const uids = live ? [...new Set([live.host, ...(live.friends ?? [])])].filter((u) => u !== myUid()) : [];
  return uids.length > 0 ? { liveWith: uids } : {};
}

/** Saved or discarded: a friend marks himself done; the host closes the session, unless
 *  two friends are still in it (the rules take no beats after endedAt, so they would stop
 *  seeing each other): then he only marks himself done. */
export async function endLive(live: { host: string; startedAt?: number }, last?: Omit<Beat, 'name' | 'ts'>): Promise<void> {
  const uid = myUid();
  if (!uid) return;
  await beatOnTheWay; // landing after the goodbye, it would put me back in
  await untilSent(async () => {
    if (live.host === uid) {
      const now = await rest(`liveSessions/${uid}`);
      if (!now.ok) return false;
      // Another device of mine started a newer one: not this one's to close.
      if (live.startedAt !== undefined && (now.data as { startedAt?: number } | null)?.startedAt !== live.startedAt) return true;
      const beats = (now.data as { beats?: Record<string, Beat> } | null)?.beats ?? {};
      const training = Object.entries(beats).filter(([u, b]) => u !== uid && !b.done && Date.now() - Number(b.ts) <= STALE_BEAT_MS
        && (b.session === undefined || live.startedAt === undefined || b.session === live.startedAt));
      if (last && training.length > 1) return writeBeat(live, { ...last, done: true, restEndsAt: null });
      return (await rest(`liveSessions/${uid}/endedAt`, 'PUT', Date.now())).ok;
    }
    return !last || writeBeat(live, { ...last, done: true, restEndsAt: null });
  }, () => myUid() === uid, END_TRIES);
}

/** Out of the live session without saving one: a new workout over a paused one, a paused one
 *  thrown away, sign-out. Waits at most 3 s. `republish` = my own next session is about to
 *  replace it at the same path, there is nothing to close. */
export async function leaveLive(republish = false): Promise<void> {
  const live = useWorkoutStore.getState().liveSession;
  if (!live) return;
  useWorkoutStore.getState().setLiveSession(null);
  noteLeft(live);
  if (republish && live.host === myUid()) return;
  await Promise.race([
    endLive(live, { exName: '', engineName: '', setIdx: 0, sets: 0, restEndsAt: null, joinedAt: live.startedAt }),
    new Promise<void>((resolve) => { setTimeout(resolve, 3000); }),
  ]);
}

/**
 * Whose set comes right before mine: the rotation is the host, then the friends in
 * the order they joined. With two people it is simply the other one. Whoever is done, on
 * another exercise (`here`) or silent for longer than STALE_BEAT_MS (the phone died, the
 * app was closed without a goodbye) is passed over, the host too, or the one after him
 * never hears it is his turn.
 */
export const STALE_BEAT_MS = 15 * 60_000;
export function predecessor(host: string, me: string, beats: Record<string, Beat>, here: (b: Beat) => boolean = () => true): string | null {
  const now = Date.now();
  const order = Object.entries(beats)
    .filter(([u, b]) => u === me || (!b.done && !(now - Number(b.ts) > STALE_BEAT_MS) && here(b)))
    .sort(([u, a], [v, b]) => Number(v === host) - Number(u === host) || a.joinedAt - b.joinedAt)
    .map(([u]) => u);
  if (!order.includes(me) || order.length < 2) return null;
  return order[(order.indexOf(me) - 1 + order.length) % order.length] ?? null;
}
