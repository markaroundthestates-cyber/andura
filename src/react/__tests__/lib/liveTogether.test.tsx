// Training together with 2 and 3 people, end to end: several "phones" (each with its
// own localStorage and workout store) over one in-memory RTDB judged by the real
// database.rules.json (fakeRtdb.ts). One phone is awake at a time; the others are
// moved by switching to them.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FakeRtdb, type Tree } from './fakeRtdb';

const EMAIL: Record<string, string> = { ana: 'ana.host@example.com', bob: 'Bob@example.com', cip: 'cip.x.y@example.com' };
let me: string | null = null;
vi.mock('../../../auth.js', async (orig) => ({
  ...(await orig<typeof import('../../../auth.js')>()),
  getAuthState: () => (me ? { uid: me, idToken: `h.${btoa(JSON.stringify({ email: EMAIL[me] })).replace(/=+$/, '')}.s`, expiry: Date.now() + 3600e3 } : null),
}));
vi.mock('../../../firebase.js', async (orig) => ({
  ...(await orig<typeof import('../../../firebase.js')>()),
  buildAuthUrl: async (p: string) => `https://rtdb.test/${p}.json`,
}));

import * as partner from '../../lib/partner';
import * as live from '../../lib/liveSession';
import { hardDeleteCloudUser } from '../../lib/accountDeletion';
import { useLiveTraining, LIVE_POLL_MS } from '../../routes/screens/antrenor/workout/useLiveTraining';
import PartnerInbox from '../../components/PartnerInbox';
import { RejoinLine } from '../../components/Antrenor/RejoinLine';
import { useWorkoutStore } from '../../stores/workoutStore';
import { toast } from '../../lib/toast';

let db: FakeRtdb;
type Phone = { ls: Record<string, string>; store: Partial<ReturnType<typeof useWorkoutStore.getState>> };
let phones: Record<string, Phone> = {};
let awake: string | null = null;
const IDLE = { liveSession: null, sessionStart: null, pausedSnapshot: null, restEndsAt: null, sessionTrainWith: [] as string[], sessionPlanOptions: null };

/** Pick up a phone. `device` tells two phones on one account apart. */
function on(uid: string, device = uid): void {
  const s = useWorkoutStore.getState();
  if (awake) {
    phones[awake] = {
      ls: { ...localStorage } as Record<string, string>,
      store: { liveSession: s.liveSession, sessionStart: s.sessionStart, pausedSnapshot: s.pausedSnapshot, restEndsAt: s.restEndsAt, sessionTrainWith: s.sessionTrainWith, sessionPlanOptions: s.sessionPlanOptions },
    };
  }
  useWorkoutStore.setState({ ...IDLE, ...(phones[device]?.store ?? {}) });
  localStorage.clear();
  for (const [k, v] of Object.entries(phones[device]?.ls ?? {})) localStorage.setItem(k, v);
  awake = device;
  me = uid;
  db.auth = { uid, token: { email: EMAIL[uid]!, email_verified: true } };
}

const WORKOUT = {
  workoutTitle: 'Workout', sessionType: 'LOWER',
  exercises: [{ name: 'Presa', engineName: 'Leg Press', sets: 3 }, { name: 'Flexii', engineName: 'Leg Curl', sets: 3 }],
} as never;
const at = (engineName: string, setIdx: number) => ({ exName: engineName, engineName, setIdx, sets: 3 });
const BYE = { exName: '', engineName: '', setIdx: 0, sets: 0, restEndsAt: null, joinedAt: 0 };

async function befriend(a: string, b: string): Promise<void> {
  on(a);
  partner.setMyPartnerName(a);
  expect(await partner.sendFriendRequest(EMAIL[b]!)).toBe('ok');
  on(b);
  partner.setMyPartnerName(b);
  const { requests } = await partner.checkPartnerInbox();
  expect(await partner.acceptFriendRequest(requests.find((r) => r.from === a)!)).toBe(true);
  on(a);
  await partner.checkPartnerInbox();
}

async function host(uid: string, friends: string[]): Promise<void> {
  on(uid);
  useWorkoutStore.setState({ sessionTrainWith: friends, sessionStart: Date.now() });
  expect(await live.startLiveSession(WORKOUT, friends)).toBe(true);
}

async function join(uid: string, device = uid): Promise<void> {
  on(uid, device);
  const [invite] = await live.findLiveInvites();
  live.markInviteAnswered(invite!);
  useWorkoutStore.setState({ liveSession: { host: invite!.host, startedAt: invite!.plan.startedAt }, sessionStart: Date.now() });
}

/** The phone in hand shows this exercise and set, long enough for one read of the others. */
async function lift(engineName: string, setIdx: number): Promise<void> {
  const h = renderHook(() => useLiveTraining(at(engineName, setIdx)));
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  h.unmount();
}
const poll = async (n = 1): Promise<void> => { await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_POLL_MS * n + 20); }); };
const beat = (h: string, uid: string): Tree | undefined => db.get(`liveSessions/${h}/beats/${uid}`) as Tree | undefined;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  db = new FakeRtdb();
  phones = {};
  awake = null;
  localStorage.clear();
  useWorkoutStore.setState({ ...IDLE, sessionsHistory: [], lastSession: null });
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
    (url.startsWith('https://rtdb.test/') ? db.fetch(url, init) : Promise.resolve(new Response('{}', { status: 200 })))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  me = null;
  useWorkoutStore.setState(IDLE);
});

describe('three people, the whole way', () => {
  it('request, accept, start, join, take turns, finish: nobody is refused anything', async () => {
    await befriend('ana', 'bob');
    await befriend('ana', 'cip');
    db.calls = [];
    await host('ana', ['bob', 'cip']);
    await lift('Leg Press', 0);
    await join('bob');
    await lift('Leg Press', 0);
    await vi.advanceTimersByTimeAsync(1000);
    await join('cip');
    const cip = renderHook(() => useLiveTraining(at('Leg Press', 0)));
    await poll();
    expect(cip.result.current.others.map((o) => o.uid).sort()).toEqual(['ana', 'bob']);
    expect(cip.result.current.cue).toBe(false);
    db.put('liveSessions/ana/beats/ana/setIdx', 1); // not the one right before him
    await poll();
    expect(cip.result.current.cue).toBe(false);
    db.put('liveSessions/ana/beats/bob/setIdx', 1);
    await poll();
    expect(cip.result.current.cue).toBe(true);
    cip.unmount();
    await live.endLive(useWorkoutStore.getState().liveSession!, BYE);
    expect(beat('ana', 'cip')).toMatchObject({ done: true });
    expect(db.calls.filter((c) => c.startsWith('!'))).toEqual([]);
  });
});

describe('the host leads', () => {
  it('his replaced slots pass the rules as deployed and reach the guest; a replaced slot is still the same step for "your turn"', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    const swaps = [{ of: 'Leg Press', to: 'Reverse Hack Squat' }];
    db.calls = [];
    const ana = renderHook(() => useLiveTraining({ ...at('Reverse Hack Squat', 0), of: 'Leg Press' }, { swaps }));
    await poll();
    ana.unmount();
    expect(beat('ana', 'ana')).toMatchObject({ engineName: 'Reverse Hack Squat', of: 'Leg Press', swaps });
    await join('bob');
    const onLeaderSwaps = vi.fn(() => false);
    // He kept Leg Press (sets logged): another exercise, the same step.
    const bob = renderHook(() => useLiveTraining(at('Leg Press', 1), { swaps: [{ of: 'x', to: 'y' }], onLeaderSwaps }));
    await poll();
    expect(onLeaderSwaps).toHaveBeenCalledWith('ana', swaps);
    db.put('liveSessions/ana/beats/ana/setIdx', 1);
    await poll();
    expect(bob.result.current.cue).toBe(true);
    bob.unmount();
    expect(beat('ana', 'bob')).not.toHaveProperty('swaps');
    expect(db.calls.filter((c) => c.startsWith('!'))).toEqual([]);
  });
});

describe('the host leaves first', () => {
  it('with two friends still training, they keep seeing each other', async () => {
    await befriend('ana', 'bob');
    await befriend('ana', 'cip');
    await host('ana', ['bob', 'cip']);
    await lift('Leg Press', 0);
    await join('bob');
    await lift('Leg Press', 0);
    await join('cip');
    await lift('Leg Press', 0);
    on('ana');
    await live.endLive(useWorkoutStore.getState().liveSession!, BYE);
    on('bob');
    await lift('Leg Press', 2);
    expect(beat('ana', 'bob')).toMatchObject({ setIdx: 2 });
    on('cip');
    const cip = renderHook(() => useLiveTraining(at('Leg Press', 1)));
    await poll();
    expect(cip.result.current.others.find((o) => o.uid === 'bob')!.beat.setIdx).toBe(2);
    expect(cip.result.current.others.find((o) => o.uid === 'ana')!.beat.done).toBe(true);
    cip.unmount();
  });

  it('a friend who has not answered yet is not invited into a session the host has left', async () => {
    await befriend('ana', 'bob');
    await befriend('ana', 'cip');
    await host('ana', ['bob', 'cip']);
    await lift('Leg Press', 0);
    await live.endLive(useWorkoutStore.getState().liveSession!, BYE);
    expect(db.get('liveSessions/ana/endedAt')).toEqual(expect.any(Number));
    on('bob');
    expect(await live.findLiveInvites()).toEqual([]);
  });

  it('saved with no signal, the session still closes once it is back', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    db.online = false;
    const done = live.endLive(useWorkoutStore.getState().liveSession!, BYE);
    await vi.advanceTimersByTimeAsync(5000);
    db.online = true;
    await vi.advanceTimersByTimeAsync(30_000);
    await done;
    expect(db.get('liveSessions/ana/endedAt')).toEqual(expect.any(Number));
  });
});

describe('"your turn"', () => {
  it('with the host on another machine, the two on this one still take turns', async () => {
    await befriend('ana', 'bob');
    await befriend('ana', 'cip');
    await host('ana', ['bob', 'cip']);
    await lift('Leg Curl', 0);
    await join('bob');
    await lift('Leg Press', 0);
    await vi.advanceTimersByTimeAsync(1000);
    await join('cip');
    await lift('Leg Press', 0);
    on('bob');
    const bob = renderHook(() => useLiveTraining(at('Leg Press', 0)));
    await poll();
    db.put('liveSessions/ana/beats/cip/setIdx', 1);
    await poll();
    expect(bob.result.current.cue).toBe(true);
    bob.unmount();
  });

  it('a set he takes back takes my turn back too, words and all', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await lift('Leg Press', 0);
    await join('bob');
    const bob = renderHook(() => useLiveTraining(at('Leg Press', 0)));
    await poll();
    db.put('liveSessions/ana/beats/ana/setIdx', 1);
    await poll();
    expect(bob.result.current.cue).toBe(true);
    expect(toast.getSnapshot()).toHaveLength(1);
    db.put('liveSessions/ana/beats/ana/setIdx', 0);
    await poll();
    expect(bob.result.current.cue).toBe(false);
    expect(toast.getSnapshot()).toHaveLength(0);
    db.put('liveSessions/ana/beats/ana/setIdx', 1); // done for real this time
    await poll();
    expect(bob.result.current.cue).toBe(true);
    bob.unmount();
  });

  it('arriving at a machine where a friend already lifted is not a turn', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await lift('Leg Press', 0);
    await join('bob');
    const bob = renderHook(({ ex }) => useLiveTraining(at(ex, 0)), { initialProps: { ex: 'Leg Curl' } });
    await poll();
    db.put('liveSessions/ana/beats/ana/setIdx', 2);
    await poll();
    bob.rerender({ ex: 'Leg Press' });
    await poll();
    expect(bob.result.current.cue).toBe(false);
    bob.unmount();
  });

  it('my own rest ending does not take my turn away', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await lift('Leg Press', 1);
    await join('bob');
    useWorkoutStore.setState({ restEndsAt: Date.now() + 60_000 });
    const bob = renderHook(() => useLiveTraining(at('Leg Press', 1)));
    await poll();
    db.put('liveSessions/ana/beats/ana/setIdx', 2);
    await poll();
    expect(bob.result.current.cue).toBe(true);
    act(() => useWorkoutStore.setState({ restEndsAt: null }));
    await poll();
    expect(bob.result.current.cue).toBe(true);
    bob.unmount();
  });
});

describe('signal', () => {
  it('a set logged without signal reaches the friend when it is back', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    const ana = renderHook(({ s }) => useLiveTraining(at('Leg Press', s)), { initialProps: { s: 0 } });
    await poll();
    db.online = false;
    ana.rerender({ s: 1 });
    await poll();
    db.online = true;
    await poll(2);
    expect(beat('ana', 'ana')).toMatchObject({ setIdx: 1 });
    ana.unmount();
  });

  it('a beat still on its way when he leaves does not put him back in', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await join('bob');
    const bob = renderHook(({ s }) => useLiveTraining(at('Leg Press', s)), { initialProps: { s: 0 } });
    await poll();
    const send = globalThis.fetch;
    let slow = true;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (slow && init?.method === 'PUT') { slow = false; await new Promise((r) => setTimeout(r, 4000)); }
      return send(url, init);
    });
    bob.rerender({ s: 1 }); // slow to land
    bob.rerender({ s: 2 }); // waits behind it
    const session = useWorkoutStore.getState().liveSession!;
    act(() => { useWorkoutStore.setState({ liveSession: null }); });
    bob.unmount();
    void live.endLive(session, BYE);
    await poll(3);
    expect(beat('ana', 'bob')).toMatchObject({ done: true });
  });

  it('Start without signal: the invite goes out once it is back', async () => {
    await befriend('ana', 'bob');
    useWorkoutStore.setState({ sessionTrainWith: ['bob'], sessionStart: Date.now() });
    db.online = false;
    const sent = live.startLiveSession(WORKOUT, ['bob']);
    await vi.advanceTimersByTimeAsync(5000);
    db.online = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await sent).toBe(true);
    expect(useWorkoutStore.getState().liveSession).toMatchObject({ host: 'ana' });
    on('bob');
    expect(await live.findLiveInvites()).toHaveLength(1);
  });

  it('a workout dropped while its invite is still on the way stays dropped', async () => {
    await befriend('ana', 'bob');
    useWorkoutStore.setState({ sessionTrainWith: ['bob'], sessionStart: Date.now() });
    const sent = live.startLiveSession(WORKOUT, ['bob']);
    useWorkoutStore.getState().discardSession();
    await sent;
    await vi.advanceTimersByTimeAsync(100);
    expect(useWorkoutStore.getState().liveSession).toBeNull();
    on('bob');
    expect(await live.findLiveInvites()).toEqual([]);
  });
});

describe('an older session does not leak into a newer one', () => {
  it('a friend still in the previous session is not in the new one', async () => {
    await befriend('ana', 'bob');
    await befriend('ana', 'cip');
    await host('ana', ['bob']);
    await join('bob');
    await vi.advanceTimersByTimeAsync(1000);
    await host('ana', ['bob', 'cip']);
    on('bob');
    const bob = renderHook(() => useLiveTraining(at('Leg Press', 2)));
    await poll();
    expect(bob.result.current.others).toEqual([]);
    bob.unmount();
    on('ana');
    const ana = renderHook(() => useLiveTraining(at('Leg Press', 0)));
    await poll();
    expect(ana.result.current.others).toEqual([]);
    ana.unmount();
    on('bob');
    expect(await live.findLiveInvites()).toHaveLength(1); // the new one still asks
  });

  it('two devices, one host: finishing the old session leaves the new one open', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    const old = useWorkoutStore.getState().liveSession!;
    await vi.advanceTimersByTimeAsync(1000);
    await host('ana', ['bob']);
    await live.endLive(old, BYE);
    expect(db.get('liveSessions/ana/endedAt')).toBeUndefined();
  });
});

describe('invites', () => {
  it('joined on the phone: the tablet does not ask again', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    on('bob');
    phones['bob-tablet'] = { ls: { ...localStorage } as Record<string, string>, store: IDLE };
    await join('bob');
    await lift('Leg Press', 0);
    on('bob', 'bob-tablet');
    expect(await live.findLiveInvites()).toEqual([]);
  });

  it('the question goes away when the host ends before the answer', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    on('bob');
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    expect(await screen.findByTestId('live-invite')).toBeInTheDocument();
    db.put('liveSessions/ana/endedAt', Date.now());
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(screen.queryByTestId('live-invite')).toBeNull());
  });

  it('a forgotten paused workout: still asked, told its sets are kept, and Start keeps them', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    on('bob');
    const monday = Date.now() - 4 * 24 * 3600e3;
    const st = useWorkoutStore.getState();
    st.startSession(monday);
    st.logSet(0, { kg: 62.5, reps: 8, rating: 'potrivit', engineName: 'Leg Press', exerciseName: 'Presa', timestamp: monday + 300_000 });
    st.pauseSession('Picioare');
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    expect(await screen.findByTestId('live-invite-paused')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('live-invite-join'));
    // Only looking at the preview: the pause is still there to resume.
    expect(useWorkoutStore.getState().pausedSnapshot?.sessionStart).toBe(monday);
    st.startSession(Date.now());
    expect(useWorkoutStore.getState().abandonedSession).toMatchObject({ sessionStart: monday, history: { 0: [{ kg: 62.5, reps: 8 }] } });
    useWorkoutStore.setState({ history: {}, abandonedSession: null });
  });

  it('"Not today" leaves the paused workout alone; one without sets has nothing to announce', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    on('bob');
    const st = useWorkoutStore.getState();
    st.startSession(Date.now() - 3600e3);
    st.pauseSession('Picioare');
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('live-invite-skip'));
    expect(screen.queryByTestId('live-invite-paused')).toBeNull();
    expect(useWorkoutStore.getState().pausedSnapshot).not.toBeNull();
  });

  it('no invite in the middle of a workout', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    on('bob');
    useWorkoutStore.getState().startSession(Date.now());
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(screen.queryByTestId('live-invite')).toBeNull();
  });

  it('"Train with" then the app dies before Start: the invite is still there', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    on('bob');
    render(<MemoryRouter><PartnerInbox /></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('live-invite-join'));
    expect(localStorage.getItem('wv2-live-answered')).toBeNull();
    expect(await live.findLiveInvites()).toEqual([]); // not asked again over the preview
  });
});

describe('left the session, the host is still in it', () => {
  async function bobLeft(): Promise<void> {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await lift('Leg Press', 0);
    await join('bob');
    await lift('Leg Press', 1);
    await live.leaveLive();
    useWorkoutStore.setState(IDLE);
  }
  const refresh = (): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(21_000); });

  it('no dialog, one line on the hub, one tap back in', async () => {
    await bobLeft();
    expect(await live.findLiveInvites()).toEqual([]);
    render(<MemoryRouter><RejoinLine /></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('live-rejoin'));
    await waitFor(() => expect(useWorkoutStore.getState().liveSession).toMatchObject({ host: 'ana' }));
    expect(useWorkoutStore.getState().sessionPlanOptions).toMatchObject({ livePlan: { sessionType: 'LOWER' } });
    expect(live.hasLeft()).toBe(false);
    await lift('Leg Press', 1);
    expect(beat('ana', 'bob')).not.toMatchObject({ done: true });
  });

  it('the line goes away when the host ends', async () => {
    await bobLeft();
    render(<MemoryRouter><RejoinLine /></MemoryRouter>);
    await screen.findByTestId('live-rejoin');
    db.put('liveSessions/ana/endedAt', Date.now());
    await refresh();
    expect(screen.queryByTestId('live-rejoin')).toBeNull();
  });

  it('ended between the last look and the tap: no workout starts', async () => {
    await bobLeft();
    render(<MemoryRouter><RejoinLine /></MemoryRouter>);
    const line = await screen.findByTestId('live-rejoin');
    db.put('liveSessions/ana/endedAt', Date.now());
    fireEvent.click(line);
    await waitFor(() => expect(screen.queryByTestId('live-rejoin')).toBeNull());
    expect(useWorkoutStore.getState().liveSession).toBeNull();
  });

  it('not for a host who went silent, nor for a session he never joined', async () => {
    await bobLeft();
    db.put('liveSessions/ana/beats/ana/ts', Date.now() - 20 * 60_000);
    expect(await live.findLeftSession()).toBeNull();
    db.put('liveSessions/ana/beats/ana/ts', Date.now());
    expect(await live.findLeftSession()).not.toBeNull();
    localStorage.removeItem('wv2-live-left');
    expect(await live.findLeftSession()).toBeNull();
  });
});

describe('the app is killed, or left open', () => {
  it('killed mid-session: reopened, he is in the same live session, at the same place in the turns', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await join('bob');
    await lift('Leg Press', 1);
    const before = beat('ana', 'bob')!;
    const saved = localStorage.getItem('wv2-workout-store')!;
    useWorkoutStore.setState(IDLE);
    localStorage.setItem('wv2-workout-store', saved);
    await useWorkoutStore.persist.rehydrate();
    await vi.advanceTimersByTimeAsync(5000);
    await lift('Leg Press', 2);
    expect(beat('ana', 'bob')).toMatchObject({ setIdx: 2, joinedAt: before.joinedAt });
  });

  it('left open for a day: his sets are kept for their own day, and nobody is asked to join', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    const start = useWorkoutStore.getState().sessionStart!;
    useWorkoutStore.setState({ history: { 0: [{ kg: 90, reps: 8, rating: 'potrivit', timestamp: start }] } as never });
    vi.setSystemTime(Date.now() + 25 * 3600e3);
    await useWorkoutStore.persist.rehydrate();
    expect(useWorkoutStore.getState()).toMatchObject({ liveSession: null, sessionStart: null, abandonedSession: { sessionStart: start } });
    useWorkoutStore.setState({ history: {}, abandonedSession: null });
    on('bob');
    expect(await live.findLiveInvites()).toEqual([]);
  });
});

describe('friends and accounts change mid-session', () => {
  it('removed by the host, the friend stops seeing them', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await lift('Leg Press', 1);
    await join('bob');
    const bob = renderHook(() => useLiveTraining(at('Leg Press', 0)));
    await poll();
    expect(bob.result.current.others).toHaveLength(1);
    db.put('liveSessions/ana/members/bob', null);
    await poll();
    expect(bob.result.current.others).toEqual([]);
    bob.unmount();
  });

  it('a friend who removes the host leaves his live session at once', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await join('bob');
    await lift('Leg Press', 1);
    expect(beat('ana', 'bob')).toBeDefined();
    expect(await partner.removeFriend('ana')).toBe(true);
    expect(beat('ana', 'bob')).toBeUndefined();
    expect(useWorkoutStore.getState().liveSession).toBeNull();
  });

  it('signing out or throwing a paused workout away tells the others', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await join('bob');
    await lift('Leg Press', 1);
    await live.leaveLive();
    expect(beat('ana', 'bob')).toMatchObject({ done: true });
    expect(useWorkoutStore.getState().liveSession).toBeNull();
    on('ana');
    await live.leaveLive();
    expect(db.get('liveSessions/ana/endedAt')).toEqual(expect.any(Number));
  });

  it('signed out while the inbox was loading: nothing of the old account lands in the next', async () => {
    await befriend('ana', 'bob');
    await partner.sendFriendRequest(EMAIL['cip']!);
    const real = db.fetch;
    db.fetch = async (url, init) => {
      const r = await real(url, init);
      if (url.includes('friendRequests/cip')) {
        localStorage.clear();
        me = 'bob';
      }
      return r;
    };
    const res = await partner.checkPartnerInbox();
    expect(res).toEqual({ sessions: [], requests: [] });
    expect(partner.askedEmails()).toEqual([]);
  });
});

describe('"Delete now"', () => {
  it('takes back requests sent from another device, and leaves the friend\'s live session', async () => {
    await befriend('ana', 'bob');
    await host('ana', ['bob']);
    await join('bob');
    await lift('Leg Press', 1);
    on('bob', 'bob-pc');
    partner.setMyPartnerName('bob');
    expect(await partner.sendFriendRequest(EMAIL['cip']!)).toBe('ok');
    on('bob', 'bob-new-phone'); // signed in again: nothing local
    expect(await hardDeleteCloudUser()).toBe(true);
    expect(db.get('friendRequests')).toBeUndefined();
    expect(beat('ana', 'bob')).toBeUndefined();
    expect(db.get('users/bob')).toBeUndefined();
    // His place in the host's member list is the host's to remove: at the host's next check.
    on('ana');
    await partner.checkPartnerInbox();
    expect(JSON.stringify(db.tree)).not.toContain('bob');
  });

  it('a cancelled request is not kept in the account', async () => {
    await befriend('ana', 'bob');
    expect(await partner.sendFriendRequest(EMAIL['cip']!)).toBe('ok');
    expect(await partner.cancelFriendRequest(EMAIL['cip']!)).toBe(true);
    expect(Object.keys(db.get('users/ana') as Tree)).toEqual(['partners']);
  });
});
