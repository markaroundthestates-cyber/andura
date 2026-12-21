// ══ storeSync — wv2 hydrate no-clobber integration (08.050/051) ═════════════
// Exercises hydrateStoresFromCloud against the REAL Zustand stores + a stubbed
// RTDB GET. Proves the new-device recovery case (empty local pulls cloud) AND
// the no-clobber case (local edits survive a stale remote), end to end through
// the per-store merge wiring.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AUTH_STORAGE_KEYS } from '../../../auth.js';
import { hydrateStoresFromCloud, pushStoreNow, __resetStoreSyncForTest, startStoreSyncSubscriptions, flushPendingStorePushes, hasPendingStorePushes } from '../../lib/storeSync';
import { DB } from '../../../db.js';
import { applyHistoryImport } from '../../lib/historyImportStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useProgresStore } from '../../stores/progresStore';
import { useNutritionStore } from '../../stores/nutritionStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useAerobicStore } from '../../stores/aerobicStore';
import { useScheduleStore } from '../../stores/scheduleStore';
import { useSettingsStore } from '../../stores/settingsStore';

const UID = 'storesync-uid-1';

function seedAuth(): void {
  localStorage.setItem(AUTH_STORAGE_KEYS.uid, UID);
  localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'fake-id-token');
  localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 60 * 60 * 1000));
}

/** Stub fetch to return per-node RTDB envelopes for GET users/{uid}/wv2/<node>. */
function stubFetch(nodes: Record<string, unknown>): void {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    if (method !== 'GET') return { ok: true, json: async () => ({}) } as Response;
    for (const [node, payload] of Object.entries(nodes)) {
      if (url.includes(`users/${UID}/wv2/${node}`)) {
        return { ok: true, json: async () => payload } as Response;
      }
    }
    return { ok: true, json: async () => null } as Response;
  }));
}

beforeEach(() => {
  localStorage.clear();
  __resetStoreSyncForTest();
  useWorkoutStore.getState().reset();
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null, streak: 0, lastStreakDate: null });
  useProgresStore.getState().reset();
  useNutritionStore.getState().reset();
  useOnboardingStore.getState().reset();
  useAerobicStore.getState().reset();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('hydrateStoresFromCloud — new-device recovery (empty local)', () => {
  it('pulls remote session history + weight log + nutrition when local is empty', async () => {
    seedAuth();
    stubFetch({
      workout: { data: { sessionsHistory: [{ title: 'Push', meta: '', ts: 1000 }], streak: 5, lastStreakDate: '2026-05-25' }, updatedAt: 1000 },
      progres: { data: { weightLog: [{ kg: 81, date: '2026-05-20', ts: 900 }], bodyData: [], targetObiectiv: { weightKg: 75, month: '2026-09' } }, updatedAt: 1000 },
      nutrition: { data: { dailyLog: [{ dateISO: '2026-05-20', kcal: 2400, protein: 150, ts: 900 }] }, updatedAt: 1000 },
    });

    await hydrateStoresFromCloud();

    expect(useWorkoutStore.getState().sessionsHistory.map((s) => s.ts)).toEqual([1000]);
    expect(useWorkoutStore.getState().streak).toBe(5);
    expect(useWorkoutStore.getState().lastStreakDate).toBe('2026-05-25');
    expect(useProgresStore.getState().weightLog).toHaveLength(1);
    expect(useProgresStore.getState().targetObiectiv.weightKg).toBe(75);
    expect(useNutritionStore.getState().dailyLog).toHaveLength(1);
  });
});

describe('hydrateStoresFromCloud — NO CLOBBER (local edits survive)', () => {
  it('local session NOT dropped; remote-only sessions added (union by ts)', async () => {
    seedAuth();
    useWorkoutStore.setState({
      sessionsHistory: [{ title: 'LocalPull', meta: '', ts: 2000 }],
      streak: 8,
    });
    stubFetch({
      workout: { data: { sessionsHistory: [{ title: 'RemoteOld', meta: '', ts: 1000 }, { title: 'SHOULD-NOT-WIN', meta: '', ts: 2000 }], streak: 3 }, updatedAt: 500 },
    });

    await hydrateStoresFromCloud();

    const hist = useWorkoutStore.getState().sessionsHistory;
    expect(hist.map((s) => s.ts).sort()).toEqual([1000, 2000]);
    // Local ts=2000 wins the collision.
    expect(hist.find((s) => s.ts === 2000)?.title).toBe('LocalPull');
    // Remote-only ts=1000 added.
    expect(hist.find((s) => s.ts === 1000)?.title).toBe('RemoteOld');
    // Streak never regresses — max(8,3)=8.
    expect(useWorkoutStore.getState().streak).toBe(8);
  });

  it('local weight entry for a date NOT overwritten by a stale remote value', async () => {
    seedAuth();
    useProgresStore.getState().addWeightEntry({ kg: 80, date: '2026-05-25' });
    stubFetch({
      progres: { data: { weightLog: [{ kg: 99, date: '2026-05-25', ts: 1 }, { kg: 81, date: '2026-05-20', ts: 1 }], bodyData: [] }, updatedAt: 1 },
    });

    await hydrateStoresFromCloud();

    const log = useProgresStore.getState().weightLog;
    expect(log.find((e) => e.date === '2026-05-25')?.kg).toBe(80); // local wins
    expect(log.find((e) => e.date === '2026-05-20')?.kg).toBe(81); // remote added
  });

  it('the same day edited on two devices: the later edit wins (Codex audit 12-15)', async () => {
    seedAuth();
    useProgresStore.getState().addWeightEntry({ kg: 80, date: '2026-05-25' });
    useNutritionStore.getState().setDailyKcal('2026-05-25', 1500);
    const later = Date.now() + 60_000;
    stubFetch({
      progres: { data: { weightLog: [{ kg: 79.5, date: '2026-05-25', ts: later }], bodyData: [] }, updatedAt: later },
      nutrition: { data: { dailyLog: [{ dateISO: '2026-05-25', kcal: 2000, protein: null, ts: later }] }, updatedAt: later },
    });

    await hydrateStoresFromCloud();

    expect(useProgresStore.getState().weightLog.find((e) => e.date === '2026-05-25')?.kg).toBe(79.5);
    expect(useNutritionStore.getState().dailyLog.find((e) => e.dateISO === '2026-05-25')?.kcal).toBe(2000);
  });

  it('a CSV import is not undone by an older same-day manual entry (Codex fix-review 12-16 sync #3)', async () => {
    seedAuth();
    const date = '2026-05-25';
    const manualTs = Date.parse('2026-05-25T15:30:00Z'); // logged by hand that afternoon
    useProgresStore.setState({ weightLog: [{ kg: 66.2, date, ts: manualTs }] });
    useNutritionStore.setState({ dailyLog: [{ dateISO: date, kcal: 1850, protein: 110, ts: manualTs }] });
    applyHistoryImport([{ date, kg: 65.5 }], [{ dateISO: date, kcal: 2140, protein: 132 }]); // weeks later
    // The PC kept the manual entries and pushed them after its pull.
    stubFetch({
      progres: { data: { weightLog: [{ kg: 66.2, date, ts: manualTs }], bodyData: [] }, updatedAt: Date.now() },
      nutrition: { data: { dailyLog: [{ dateISO: date, kcal: 1850, protein: 110, ts: manualTs }] }, updatedAt: Date.now() },
    });

    await hydrateStoresFromCloud();

    const w = useProgresStore.getState().weightLog.find((e) => e.date === date)!;
    expect(w.kg).toBe(65.5);
    expect(w.ts).toBe(Date.UTC(2026, 4, 25)); // ordering key unchanged
    expect(useNutritionStore.getState().dailyLog.find((e) => e.dateISO === date)?.kcal).toBe(2140);
  });

  it("a kcal edit here survives the PC's later protein-only edit (Codex fix-review 12-16 sync #4)", async () => {
    seedAuth();
    const day = '2026-12-14';
    const t0 = Date.now() - 600_000;
    useNutritionStore.setState({ dailyLog: [{ dateISO: day, kcal: 1500, protein: 150, ts: t0 }] }); // pre-12-16 entry
    useNutritionStore.getState().setDailyKcal(day, 2000);
    // The PC (never pulled the 2000) set protein afterwards with the new client.
    const t2 = Date.now() + 60_000;
    stubFetch({ nutrition: { data: { dailyLog: [{ dateISO: day, kcal: 1500, protein: 180, ts: t2, kcalTs: t0, proteinTs: t2 }] }, updatedAt: t2 } });

    await hydrateStoresFromCloud();

    const e = useNutritionStore.getState().dailyLog.find((x) => x.dateISO === day)!;
    expect(e.kcal).toBe(2000);
    expect(e.protein).toBe(180);
  });

  it('a set corrected on another device reaches this one (Codex audit 12-15)', async () => {
    seedAuth();
    const set0 = { kg: 100, reps: 8, rating: 'potrivit', timestamp: 6900 };
    const sess = { title: 'Push', meta: '', ts: 7000, exercises: [{ exerciseId: 'bench', name: 'Bench', sets: [set0], totalVolume: 800, peakOneRM: 126.7 }] };
    useWorkoutStore.setState({ sessionsHistory: [sess] as never, lastSession: sess as never });
    const fixed = { ...sess, editedAt: 9000, exercises: [{ ...sess.exercises[0]!, sets: [{ ...set0, kg: 90 }] }] };
    stubFetch({ workout: { data: { sessionsHistory: [fixed], lastSession: fixed }, updatedAt: 9000 } });

    await hydrateStoresFromCloud();

    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0]!.kg).toBe(90);
    expect(useWorkoutStore.getState().lastSession!.exercises![0]!.sets[0]!.kg).toBe(90);
  });

  it('a completed local onboarding profile is NOT reset by an older remote', async () => {
    seedAuth();
    useOnboardingStore.setState({
      data: { age: 30, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 80, height: 180, targetWeight: null, targetDate: null },
      completed: true,
      completedAt: Date.now(),
    });
    stubFetch({
      onboarding: { data: { data: { age: 99, sex: 'f', goal: 'slabire', frequency: '2', experience: 'incepator', weight: 60, height: 160 }, completed: true, completedAt: 1 }, updatedAt: 1 },
    });

    await hydrateStoresFromCloud();

    // Newer local profile preserved.
    expect(useOnboardingStore.getState().data.age).toBe(30);
    expect(useOnboardingStore.getState().completed).toBe(true);
  });

  it('does nothing destructive when remote node is absent (empty cloud)', async () => {
    seedAuth();
    useNutritionStore.getState().setDailyKcal('2026-05-25', 2000);
    stubFetch({}); // no nodes → all GET return null

    await hydrateStoresFromCloud();

    expect(useNutritionStore.getState().dailyLog.find((e) => e.dateISO === '2026-05-25')?.kcal).toBe(2000);
  });

  it('aerobic: two devices logging different classes union; subjectiveByDate from both kept', async () => {
    seedAuth();
    // This device logged a local class + a self-report for one day.
    useAerobicStore.setState({
      sessions: [{ date: '2026-05-30', type: 'zumba', minutes: 50, kcal: 300, ts: 2000 }],
      lastDuration: 60,
      subjectiveByDate: { '2026-05-30': 'rested' },
    });
    // Remote (other device) has a DIFFERENT class + a self-report for a DIFFERENT day,
    // plus a colliding session ts that must NOT win over local.
    stubFetch({
      aerobic: {
        data: {
          sessions: [
            { date: '2026-05-29', type: 'step', minutes: 45, kcal: 280, ts: 1000 },
            { date: '2026-05-30', type: 'spinning', minutes: 99, kcal: 999, ts: 2000 },
          ],
          lastDuration: 30,
          subjectiveByDate: { '2026-05-29': 'tired' },
        },
        updatedAt: 1,
      },
    });

    await hydrateStoresFromCloud();

    const st = useAerobicStore.getState();
    // Union by ts — both distinct classes kept, no class dropped.
    expect(st.sessions.map((s) => s.ts).sort()).toEqual([1000, 2000]);
    // Local ts=2000 wins the collision (zumba, not spinning).
    expect(st.sessions.find((s) => s.ts === 2000)?.type).toBe('zumba');
    // Remote-only class pulled down.
    expect(st.sessions.find((s) => s.ts === 1000)?.type).toBe('step');
    // subjectiveByDate object-union — both days present.
    expect(st.subjectiveByDate['2026-05-30']).toBe('rested');
    expect(st.subjectiveByDate['2026-05-29']).toBe('tired');
    // lastDuration LWW: local recent beats older remote envelope.
    expect(st.lastDuration).toBe(60);
  });

  it('aerobic: a DELETED class stays gone after hydrate (tombstone wins over remote union)', async () => {
    seedAuth();
    // This device logged then DELETED the class ts=2000 (tombstone recorded).
    useAerobicStore.setState({
      sessions: [],
      lastDuration: 50,
      subjectiveByDate: {},
      deletedTs: [2000],
    });
    // Remote still carries the deleted class (logged before the delete synced).
    stubFetch({
      aerobic: {
        data: {
          sessions: [{ date: '2026-05-30', type: 'spinning', minutes: 50, kcal: 300, ts: 2000 }],
          lastDuration: 50,
          subjectiveByDate: {},
        },
        updatedAt: 1,
      },
    });

    await hydrateStoresFromCloud();

    const st = useAerobicStore.getState();
    // The tombstoned class must NOT resurrect.
    expect(st.sessions.find((s) => s.ts === 2000)).toBeUndefined();
    expect(st.sessions).toHaveLength(0);
    expect(st.deletedTs).toContain(2000);
  });

  it('aerobic: a remote-device deletion (remote tombstone) removes a local class on hydrate', async () => {
    seedAuth();
    // Local still has the class; the OTHER device deleted it (remote tombstone).
    useAerobicStore.setState({
      sessions: [{ date: '2026-05-30', type: 'zumba', minutes: 50, kcal: 300, ts: 3000 }],
      lastDuration: 50,
      subjectiveByDate: {},
      deletedTs: [],
    });
    stubFetch({
      aerobic: { data: { sessions: [], lastDuration: 50, subjectiveByDate: {}, deletedTs: [3000] }, updatedAt: 1 },
    });

    await hydrateStoresFromCloud();

    const st = useAerobicStore.getState();
    expect(st.sessions.find((s) => s.ts === 3000)).toBeUndefined();
    expect(st.deletedTs).toContain(3000);
  });

  it('workout: a DELETED session stays gone after hydrate (tombstone wins)', async () => {
    seedAuth();
    useWorkoutStore.setState({
      sessionsHistory: [],
      lastSession: null,
      deletedSessionTs: [1234],
    });
    stubFetch({
      workout: { data: { sessionsHistory: [{ title: 'Mislog', meta: '', ts: 1234 }], deletedSessionTs: [] }, updatedAt: 1 },
    });

    await hydrateStoresFromCloud();

    const hist = useWorkoutStore.getState().sessionsHistory;
    expect(hist.find((s) => s.ts === 1234)).toBeUndefined();
    expect(useWorkoutStore.getState().deletedSessionTs).toContain(1234);
  });

  // F0 dedup #4a — cross-channel tombstone reconciliation. A session deleted via
  // the wv2 tombstone channel (Channel B) must also have its GHOST flat-`logs`
  // rows (Channel A, what dp.js reads) pruned on hydrate. The join is the per-set
  // timestamp (logs[].ts === session.exercises[].sets[].timestamp).
  it('reconcile: a tombstoned session\'s ghost `logs` rows are pruned on hydrate', async () => {
    seedAuth();
    // Local has the session (logged on this device) + its flat logs (Channel A).
    // sessionStart (logs[].session) differs from session.ts (the tombstone key) —
    // the reconciliation must match on the per-set ts, not the session id.
    useWorkoutStore.setState({
      sessionsHistory: [
        { title: 'Mislog', meta: '', ts: 5000, exercises: [
          { exerciseId: 'flat-db-press', exerciseName: 'Flat DB Press', engineName: 'Flat DB Press', totalVolume: 0, peakOneRM: 0,
            sets: [{ kg: 100, reps: 5, rating: 'potrivit' as const, timestamp: 4901 }] },
        ] },
      ],
      lastSession: null,
      deletedSessionTs: [],
    });
    DB.set('logs', [
      { ex: 'Flat DB Press', w: 100, kg: 100, ts: 4901, session: 4900, set: 1, sets: 1, reps: '5', date: '' },
      { ex: 'Squat', w: 120, kg: 120, ts: 3000, session: 2900, set: 1, sets: 1, reps: '5', date: '' },
    ]);
    // The OTHER device deleted session ts=5000 → remote tombstone arrives.
    stubFetch({
      workout: { data: { sessionsHistory: [], deletedSessionTs: [5000] }, updatedAt: 9 },
    });

    await hydrateStoresFromCloud();

    expect(useWorkoutStore.getState().deletedSessionTs).toContain(5000);
    const logs = DB.get<Array<{ ts: number }>>('logs') ?? [];
    // The ghost row (ts=4901, owned by the tombstoned session) is gone.
    expect(logs.find((r) => r.ts === 4901)).toBeUndefined();
    // The unrelated row survives (precise per-set-timestamp join, no over-removal).
    expect(logs.find((r) => r.ts === 3000)).toBeDefined();
  });

  it('reconcile: a NON-deleted session keeps its `logs` rows on hydrate (no over-prune)', async () => {
    seedAuth();
    useWorkoutStore.setState({
      sessionsHistory: [
        { title: 'Push', meta: '', ts: 6000, exercises: [
          { exerciseId: 'flat-db-press', exerciseName: 'Flat DB Press', engineName: 'Flat DB Press', totalVolume: 0, peakOneRM: 0,
            sets: [{ kg: 100, reps: 5, rating: 'potrivit' as const, timestamp: 5901 }] },
        ] },
      ],
      lastSession: null,
      deletedSessionTs: [],
    });
    DB.set('logs', [
      { ex: 'Flat DB Press', w: 100, kg: 100, ts: 5901, session: 5900, set: 1, sets: 1, reps: '5', date: '' },
    ]);
    // Remote just confirms the same session, no tombstone.
    stubFetch({
      workout: { data: { sessionsHistory: [{ title: 'Push', meta: '', ts: 6000 }], deletedSessionTs: [] }, updatedAt: 9 },
    });

    await hydrateStoresFromCloud();

    const logs = DB.get<Array<{ ts: number }>>('logs') ?? [];
    expect(logs.find((r) => r.ts === 5901)).toBeDefined();
  });

  it('no-op when unauthenticated (null user path → no fetch result applied)', async () => {
    // No seedAuth — getUserPath() null.
    useNutritionStore.getState().setDailyKcal('2026-05-25', 1500);
    stubFetch({ nutrition: { data: { dailyLog: [{ dateISO: '2026-05-25', kcal: 9999, protein: null, ts: 1 }] }, updatedAt: 9 } });

    await hydrateStoresFromCloud();

    expect(useNutritionStore.getState().dailyLog.find((e) => e.dateISO === '2026-05-25')?.kcal).toBe(1500);
  });
});

// cyc23-rest-01 — weight goal converges cross-device. Pre-fix the local side of
// the targetObiectiv LWW used a synthetic `Date.now() - 1`, so local ALWAYS won
// and a goal set on device B never propagated to device A. Now both sides key on
// the real per-write stamp targetObiectivUpdatedAt (set in setTargetObiectiv).
describe('hydrateStoresFromCloud — weight goal cross-device convergence (cyc23-rest-01)', () => {
  it('device A goal (t1) loses to a newer remote goal set on device B (t2 > t1)', async () => {
    seedAuth();
    // Device A set its goal first.
    useProgresStore.setState({
      targetObiectiv: { weightKg: 80, month: '2026-09' },
      targetObiectivUpdatedAt: 1000, // t1
    });
    // Device B set a different goal LATER (t2 > t1) — must win.
    stubFetch({
      progres: {
        data: {
          weightLog: [], bodyData: [],
          targetObiectiv: { weightKg: 72, month: '2026-12' },
          targetObiectivUpdatedAt: 2000, // t2
        },
        updatedAt: 2000,
      },
    });

    await hydrateStoresFromCloud();

    const st = useProgresStore.getState();
    expect(st.targetObiectiv.weightKg).toBe(72); // B converges onto A
    expect(st.targetObiectiv.month).toBe('2026-12');
    expect(st.targetObiectivUpdatedAt).toBe(2000);
  });

  it("device A's later edit (t3 > t2) wins the next sync over a stale remote", async () => {
    seedAuth();
    // A edits AGAIN, now newer than the last remote.
    useProgresStore.setState({
      targetObiectiv: { weightKg: 75, month: '2026-10' },
      targetObiectivUpdatedAt: 3000, // t3
    });
    stubFetch({
      progres: {
        data: {
          weightLog: [], bodyData: [],
          targetObiectiv: { weightKg: 72, month: '2026-12' },
          targetObiectivUpdatedAt: 2000, // t2 < t3 — stale
        },
        updatedAt: 2000,
      },
    });

    await hydrateStoresFromCloud();

    const st = useProgresStore.getState();
    expect(st.targetObiectiv.weightKg).toBe(75); // local newer write wins
    expect(st.targetObiectivUpdatedAt).toBe(3000);
  });

  it('legacy/no-goal local does NOT spuriously clobber a real remote goal', async () => {
    seedAuth();
    // Fresh device — no goal set yet (cold-start stamp 0).
    expect(useProgresStore.getState().targetObiectivUpdatedAt).toBe(0);
    expect(useProgresStore.getState().targetObiectiv.weightKg).toBeNull();
    stubFetch({
      progres: {
        data: {
          weightLog: [], bodyData: [],
          targetObiectiv: { weightKg: 70, month: '2026-08' },
          targetObiectivUpdatedAt: 1500,
        },
        updatedAt: 1500,
      },
    });

    await hydrateStoresFromCloud();

    const st = useProgresStore.getState();
    expect(st.targetObiectiv.weightKg).toBe(70); // remote real goal adopted
    expect(st.targetObiectivUpdatedAt).toBe(1500);
  });

  it('setTargetObiectiv stamps a real targetObiectivUpdatedAt (not 0)', () => {
    const before = Date.now();
    useProgresStore.getState().setTargetObiectiv({ weightKg: 68, month: '2026-11' });
    const at = useProgresStore.getState().targetObiectivUpdatedAt;
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeGreaterThan(0);
  });
});

// FIX 7 — pushStoreNow flushes a store to the cloud SYNCHRONOUSLY (bypassing the 3s
// debounce) so a redo-onboarding reset (completed:false) reaches the cloud before any
// hydrate can resurrect the OLD completed profile.
describe('pushStoreNow — synchronous reset push (redo-onboarding survives a hydrate)', () => {
  /** Capture every PATCH body keyed by node path. */
  function stubPatchCapture(): { patches: Array<{ url: string; body: unknown }> } {
    const patches: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'PATCH') {
        patches.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
        return { ok: true, json: async () => ({}) } as Response;
      }
      return { ok: true, json: async () => null } as Response;
    }));
    return { patches };
  }

  it('PATCHes the onboarding node immediately with completed:false (no debounce wait)', async () => {
    seedAuth();
    const { patches } = stubPatchCapture();
    // Simulate the redo-onboarding reset: profile cleared, completed false (the
    // store's own reset sets data:{...EMPTY}, completed:false, completedAt:null).
    useOnboardingStore.getState().reset();

    const ok = await pushStoreNow('onboarding');
    expect(ok).toBe(true);

    const onboardingPatch = patches.find((p) => p.url.includes(`users/${UID}/wv2/onboarding`));
    expect(onboardingPatch).toBeDefined();
    const body = onboardingPatch!.body as { data?: { completed?: boolean }; updatedAt?: number };
    // The cloud now reflects the reset — a subsequent hydrate reads completed:false.
    expect(body.data?.completed).toBe(false);
    expect(typeof body.updatedAt).toBe('number');
  });

  it('a hydrate AFTER the synchronous push does NOT resurrect the old completed profile', async () => {
    seedAuth();
    // The local reset is in place (completed:false). The cloud has been flushed by
    // pushStoreNow to completed:false, so the remote node now mirrors the reset —
    // a hydrate reading that node keeps completed false (no resurrection).
    useOnboardingStore.getState().reset();
    const resetData = useOnboardingStore.getState().data;
    stubFetch({
      onboarding: { data: { data: resetData, completed: false, completedAt: null }, updatedAt: Date.now() },
    });
    await hydrateStoresFromCloud();
    expect(useOnboardingStore.getState().completed).toBe(false);
  });

  it('returns false for an unknown node (no-op)', async () => {
    seedAuth();
    stubPatchCapture();
    expect(await pushStoreNow('not-a-real-node')).toBe(false);
  });
});

// sync_push_retry_v1 (founder 2026-10-10: "am terminat sesiunea de mai bine de 1 ora")
// — he tapped Finish at 15:04:11 and the phone went dark; the 3 s debounced PATCH never
// left the frozen page and resuming only PULLED, so the session reached the cloud at
// 16:43 when he cold-started the app. A push that did not land stays pending.
describe('push retry — nothing finished on the phone stays on the phone', () => {
  function stubPatch(state: { ok: boolean; patches: string[] }): void {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') { state.patches.push(url); return { ok: state.ok, json: async () => ({}) } as Response; }
      return { ok: true, json: async () => null } as Response;
    }));
  }
  const workoutPatches = (s: { patches: string[] }): number => s.patches.filter((u) => u.includes('wv2/workout')).length;

  afterEach(() => { vi.useRealTimers(); __resetStoreSyncForTest(); });

  it('a push that failed is sent again on the next flush, once', async () => {
    seedAuth();
    const state = { ok: false, patches: [] as string[] };
    stubPatch(state);
    await hydrateStoresFromCloud(); // a push waits for the first read
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    startStoreSyncSubscriptions();
    useWorkoutStore.setState({ streak: 11 });
    await vi.advanceTimersByTimeAsync(3500);
    expect(workoutPatches(state)).toBe(1);
    state.ok = true;
    expect(await flushPendingStorePushes()).toBe(true);
    expect(workoutPatches(state)).toBe(2);
    await flushPendingStorePushes();
    expect(workoutPatches(state)).toBe(2);
  });

  it('nothing owed after the push lands; a failed one stays owed', async () => {
    seedAuth();
    const state = { ok: false, patches: [] as string[] };
    stubPatch(state);
    await hydrateStoresFromCloud(); // a push waits for the first read
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    startStoreSyncSubscriptions();
    expect(hasPendingStorePushes()).toBe(false);
    useWorkoutStore.setState({ streak: 13 });
    expect(hasPendingStorePushes()).toBe(true);
    await vi.advanceTimersByTimeAsync(3500);
    expect(hasPendingStorePushes()).toBe(true);
    state.ok = true;
    await flushPendingStorePushes();
    expect(hasPendingStorePushes()).toBe(false);
  });

  it('a device that has not pulled since cannot push back a session deleted elsewhere (Codex fix-review 12-16 sync #8)', async () => {
    seedAuth();
    const X = Date.parse('2026-12-10T18:00:00Z');
    const KEEP = Date.parse('2026-12-12T18:00:00Z');
    const bodies: Array<{ data: { sessionsHistory: Array<{ ts: number }>; deletedSessionTs: number[] } }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
        if (url.includes('wv2/workout')) bodies.push(JSON.parse(String(init!.body)));
        return { ok: true, json: async () => ({}) } as Response;
      }
      if (url.includes('wv2/workout/data/deletedSessionTs')) return { ok: true, json: async () => [X] } as Response;
      return { ok: true, json: async () => null } as Response;
    }));
    await hydrateStoresFromCloud(); // a push waits for the first read
    useWorkoutStore.setState({ sessionsHistory: [{ title: 'Legs', meta: '', ts: X }, { title: 'Push', meta: '', ts: KEEP }] as never, deletedSessionTs: [] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    startStoreSyncSubscriptions();
    useWorkoutStore.setState({ streak: 3 });
    await vi.advanceTimersByTimeAsync(3500);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.data.sessionsHistory.map((s) => s.ts)).toEqual([KEEP]);
    expect(bodies[0]!.data.deletedSessionTs).toEqual([X]);
  });

  it('first session finished offline + app killed: reopening pushes it when the cloud has no workout node (Codex fix-review 12-16 sync combo a)', async () => {
    seedAuth();
    const state = { ok: true, patches: [] as string[] };
    stubPatch(state); // every GET answers null = node absent
    useWorkoutStore.setState({ sessionsHistory: [{ title: 'Full body', meta: '', ts: Date.parse('2026-12-14T07:00:00Z') }] as never });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await hydrateStoresFromCloud();
    await vi.advanceTimersByTimeAsync(3500);
    expect(workoutPatches(state)).toBe(1);
  });

  it('a FAILED read of the workout node never pushes local over it', async () => {
    seedAuth();
    const patches: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') { patches.push(url); return { ok: true, json: async () => ({}) } as Response; }
      return { ok: false, status: 503, json: async () => null } as Response;
    }));
    useWorkoutStore.setState({ sessionsHistory: [{ title: 'Full body', meta: '', ts: Date.parse('2026-12-14T07:00:00Z') }] as never });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await hydrateStoresFromCloud();
    await vi.advanceTimersByTimeAsync(3500);
    expect(patches.filter((u) => u.includes('wv2/workout'))).toHaveLength(0);
  });

  it('going to the background sends a push still waiting out its debounce', async () => {
    seedAuth();
    const state = { ok: true, patches: [] as string[] };
    stubPatch(state);
    await hydrateStoresFromCloud(); // a push waits for the first read
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    startStoreSyncSubscriptions();
    useWorkoutStore.setState({ streak: 12 });
    expect(workoutPatches(state)).toBe(0);
    await flushPendingStorePushes(true);
    expect(workoutPatches(state)).toBe(1);
    await vi.advanceTimersByTimeAsync(3500);
    expect(workoutPatches(state)).toBe(1);
  });
});


describe('hydrate — a week edit and an old account (Codex audit 12-15)', () => {
  const OLD_DAYS = ['training', 'rest', 'training', 'rest', 'training', 'rest', 'rest'];
  it('a toggle not pushed yet survives a pull of the older cloud week', async () => {
    seedAuth();
    const s = useScheduleStore.getState();
    useScheduleStore.setState({ editMode: true, editedAt: 0 });
    stubFetch({ schedule: { data: { weekStartISO: s.weekStartISO, days: OLD_DAYS }, updatedAt: Date.now() - 60_000 } });
    useScheduleStore.getState().toggleDay(6);
    const edited = useScheduleStore.getState().days;
    await hydrateStoresFromCloud();
    expect(useScheduleStore.getState().days).toEqual(edited);
  });

  it('an offline toggle kept across a restart is pushed after the pull (Codex fix-review 12-16 sync #2)', async () => {
    seedAuth();
    const s = useScheduleStore.getState();
    const EDIT = ['rest', 'training', 'training', 'rest', 'training', 'rest', 'rest'];
    const editedAt = Date.now() - 60_000;
    useScheduleStore.setState({ days: EDIT as never, editedAt });
    const patches: Array<{ url: string; body: { data: { days: string[]; editedAt: number } } }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') { patches.push({ url, body: JSON.parse(String(init!.body)) }); return { ok: true, json: async () => ({}) } as Response; }
      if (url.includes('wv2/schedule')) return { ok: true, json: async () => ({ data: { weekStartISO: s.weekStartISO, days: OLD_DAYS }, updatedAt: editedAt - 3_600_000 }) } as Response;
      return { ok: true, json: async () => null } as Response;
    }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await hydrateStoresFromCloud(); // cold boot: no subscription fired, nothing pending before
      expect(hasPendingStorePushes()).toBe(true);
      await vi.advanceTimersByTimeAsync(3500);
    } finally { vi.useRealTimers(); }
    const sched = patches.filter((p) => p.url.includes('wv2/schedule'));
    expect(sched).toHaveLength(1);
    expect(sched[0]!.body.data.days).toEqual(EDIT);
    expect(sched[0]!.body.data.editedAt).toBe(editedAt);
  });

  it("the PC's later re-push of older days does not revert the phone's edit (Codex fix-review 12-16 sync #2)", async () => {
    seedAuth();
    const s = useScheduleStore.getState();
    const EDIT = ['rest', 'training', 'training', 'rest', 'training', 'rest', 'rest'];
    const editedAt = Date.now() - 60_000;
    useScheduleStore.setState({ days: EDIT as never, editedAt });
    // The PC adopted the old days at an older edit, then pushed them after its pull: newer push time.
    stubFetch({ schedule: { data: { weekStartISO: s.weekStartISO, days: OLD_DAYS, editedAt: editedAt - 86_400_000 }, updatedAt: Date.now() } });
    await hydrateStoresFromCloud();
    expect(useScheduleStore.getState().days).toEqual(EDIT);
  });

  it('a newer week from the other phone is adopted', async () => {
    seedAuth();
    const s = useScheduleStore.getState();
    useScheduleStore.setState({ editMode: true, editedAt: 0 });
    useScheduleStore.getState().toggleDay(6);
    stubFetch({ schedule: { data: { weekStartISO: s.weekStartISO, days: OLD_DAYS }, updatedAt: Date.now() + 60_000 } });
    await hydrateStoresFromCloud();
    expect(useScheduleStore.getState().days).toEqual(OLD_DAYS);
  });

  it('an answer that arrives after sign-out is dropped', async () => {
    seedAuth();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      await gate;
      if (url.includes('wv2/workout')) {
        return { ok: true, json: async () => ({ data: { sessionsHistory: [{ title: 'A', meta: '', ts: 1000 }], streak: 9 }, updatedAt: 5 }) } as Response;
      }
      return { ok: true, json: async () => null } as Response;
    }));
    const pending = hydrateStoresFromCloud();
    localStorage.removeItem(AUTH_STORAGE_KEYS.uid);
    localStorage.removeItem(AUTH_STORAGE_KEYS.idToken);
    release();
    await pending;
    expect(useWorkoutStore.getState().sessionsHistory).toEqual([]);
  });
});

describe('Health Connect inbox', () => {
  const date = '2025-01-03';
  const healthConnect = { days: { [date]: { kg: 73, kcal: 2150 } } };
  it('hydrates canonical data first and imports gaps only once', async () => {
    seedAuth();
    stubFetch({ healthConnect, progres: { data: { weightLog: [{ date, ts: 1, kg: 75 }] } } });
    await hydrateStoresFromCloud();
    await hydrateStoresFromCloud();
    expect(useProgresStore.getState().weightLog).toMatchObject([{ kg: 75 }]);
    expect(useNutritionStore.getState().dailyLog).toMatchObject([{ kcal: 2150 }]);
  });
  it('discards the inbox when the account changes mid-read', async () => {
    seedAuth();
    stubFetch({ healthConnect });
    const pending = hydrateStoresFromCloud();
    localStorage.clear();
    await pending;
    expect(useNutritionStore.getState().dailyLog).toEqual([]);
    expect(useProgresStore.getState().weightLog).toEqual([]);
  });
  it('skips stores whose remote read failed', async () => {
    seedAuth();
    stubFetch({ healthConnect, progres: false, nutrition: false });
    await hydrateStoresFromCloud();
    expect(useNutritionStore.getState().dailyLog).toEqual([]);
    expect(useProgresStore.getState().weightLog).toEqual([]);
  });
});

describe('settings changed while the cloud was out of reach', () => {
  const remote = { settings: { data: { theme: 'clasic', unitSystem: 'metric' }, updatedAt: 5000 } };
  const boot = async (): Promise<void> => { __resetStoreSyncForTest(); startStoreSyncSubscriptions(); await hydrateStoresFromCloud(); };

  it('a change made offline survives the app being killed and is sent at the next start', async () => {
    seedAuth();
    useSettingsStore.setState({ theme: 'clasic' } as never);
    startStoreSyncSubscriptions();
    useSettingsStore.getState().setTheme('luxury' as never);
    stubFetch(remote);
    await boot();
    expect(useSettingsStore.getState().theme).toBe('luxury');
    expect(hasPendingStorePushes()).toBe(true);
  });

  it('once the change reached the cloud, a later change from another device is adopted', async () => {
    seedAuth();
    stubFetch({});
    await hydrateStoresFromCloud(); // a push waits for the first read
    startStoreSyncSubscriptions();
    useSettingsStore.getState().setTheme('luxury' as never);
    expect(await flushPendingStorePushes(true)).toBe(true);
    // That device may still run a version without per-field stamps (it keeps the ones it pulled).
    const { fieldTs } = useSettingsStore.getState();
    stubFetch({ settings: { data: { ...remote.settings.data, fieldTs }, updatedAt: Date.now() + 1 } });
    await boot();
    expect(useSettingsStore.getState().theme).toBe('clasic');
    // Adopting is not an edit of his: nothing is owed afterwards.
    await boot();
    expect(useSettingsStore.getState().theme).toBe('clasic');
  });

  it('a newer change from another device wins over an older unsent one', async () => {
    seedAuth();
    startStoreSyncSubscriptions();
    useSettingsStore.getState().setTheme('luxury' as never);
    stubFetch({ settings: { data: { theme: 'clasic', fieldTs: { theme: Date.now() + 60_000 } }, updatedAt: Date.now() + 60_000 } });
    await boot();
    expect(useSettingsStore.getState().theme).toBe('clasic');
  });
});

it('a session an older client wrote out of the cloud again is sent again, not left on this device only', async () => {
  seedAuth();
  const theirs = { workout: { data: { sessionsHistory: [{ title: 'Pull', meta: '', ts: 1000 }] }, updatedAt: 1000 } };
  useWorkoutStore.setState({ sessionsHistory: [{ title: 'Push', meta: '', ts: 2000 }] as never });
  startStoreSyncSubscriptions();
  stubFetch(theirs);
  await hydrateStoresFromCloud();
  expect(await flushPendingStorePushes(true)).toBe(true); // ours reached the cloud …
  await hydrateStoresFromCloud(); // … and the other client put its own state back
  expect(hasPendingStorePushes()).toBe(false); // no ping-pong
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 6 * 60_000);
  await hydrateStoresFromCloud();
  clock.mockRestore();
  expect(hasPendingStorePushes()).toBe(true);
});

// The night Health Connect import pushes with pushStoreNow and has no store subscriptions:
// a failed send must stay owed across a restart, not live only in memory.
describe('pushStoreNow — a failed push stays owed', () => {
  it('owed until the cloud takes it', async () => {
    seedAuth();
    stubFetch({});
    await hydrateStoresFromCloud();
    const { unsentNodes } = await import('../../../util/unsent.js');
    const path = `users/${UID}`;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      ((init?.method || 'GET').toUpperCase() === 'PATCH' ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, json: async () => null }) as Response));
    expect(await pushStoreNow('progres')).toBe(false);
    expect(unsentNodes(path)).toContain('progres');
    stubFetch({});
    expect(await pushStoreNow('progres')).toBe(true);
    expect(unsentNodes(path)).not.toContain('progres');
  });
});

// Audit 12-21: the merge appended cloud-only sessions after the local ones whatever their
// date; the engines read the tail as the latest and the 500 cap archives the head.
describe('hydrate — sessions stay oldest first', () => {
  it('a Wednesday from the web lands between Monday and Friday from the phone', async () => {
    seedAuth();
    useWorkoutStore.setState({ sessionsHistory: [{ title: 'Mon', meta: '', ts: 1000 }, { title: 'Fri', meta: '', ts: 5000 }] } as never);
    stubFetch({ workout: { data: { sessionsHistory: [{ title: 'Wed', meta: '', ts: 3000 }] }, updatedAt: 6000 } });
    await hydrateStoresFromCloud();
    expect(useWorkoutStore.getState().sessionsHistory.map((s) => s.title)).toEqual(['Mon', 'Wed', 'Fri']);
  });
});
