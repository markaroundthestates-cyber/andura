// ══ Last-write-wins for setting-shaped keys (sync_lww_settings_v1) ══════════
//
// EVIDENCE (founder account dump 2026-10-01): phase-log carries a CUT entry from
// 2026-07-12, yet phase-override read STRENGTH (phase-change-date 2026-06-12): the
// pull merge keeps the LOCAL scalar, so the device that never made the switch kept
// re-pushing its stale token. dp-gyms has the same shape problem (its whole `gyms`
// subtree is one top-level key → shallow local-wins), so an equivalence written from
// elsewhere could never land. And the equivalence map itself is keyed by free-text
// exercise names — "Pec Deck / Cable Fly" as a source key 400'd the whole PATCH.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { syncToFirebase, syncFromFirebase, LWW_CLOUD_NODES } from '../firebase.js';
import { DB } from '../db.js';
import { gymEquivalentFor } from '../engine/dp/gymProfile.js';
import { AUTH_STORAGE_KEYS } from '../auth.js';

const FORBIDDEN = /[.$#[\]/]/;
const T_SERVER = 1790900000000; // 2026-10-02 — the stamp of a write made elsewhere

// His real gym (dump 2026-10-01), stacks trimmed, plus the equivalences he asked for.
const GYMS = {
  activeId: 'gym_mygym_domnesti',
  gyms: {
    gym_mygym_domnesti: {
      id: 'gym_mygym_domnesti',
      name: 'MyGym Domnesti',
      stacks: { matrix_cable: [4.5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59, 64, 68, 73] },
      equivalents: {
        'Converging Chest Press': 'Flat Chest Press Machine',
        'Cable Fly': 'Pec Deck / Cable Fly',
      },
    },
  },
};

function _seedAuth() {
  localStorage.setItem(AUTH_STORAGE_KEYS.uid, 'uid-lww-test');
  localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'tok-lww-test');
  localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 3_600_000));
}

/** A value written by a pre-LWW client: present locally, never stamped. */
function _legacyLocal(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function _assertNoForbiddenKeys(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(_assertNoForbiddenKeys); return; }
  for (const key of Object.keys(node)) {
    expect(FORBIDDEN.test(key), `forbidden char in cloud key "${key}"`).toBe(false);
    _assertNoForbiddenKeys(node[key]);
  }
}

describe('firebase — last-write-wins settings (phase-override, phase-change-date, dp-gyms)', () => {
  /** @type {ReturnType<typeof vi.fn>} */
  let fetchMock;
  const remote = (doc) => fetchMock.mockResolvedValue(new Response(JSON.stringify(doc), { status: 200 }));
  const lastPatch = () => JSON.parse(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][1].body);

  beforeEach(() => {
    localStorage.clear();
    _seedAuth();
    fetchMock = vi.fn().mockResolvedValue(new Response('null', { status: 200 }));
    globalThis.fetch = fetchMock;
    delete window._suppressFirebaseSync;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('a newer mirror beats the stale local token even after an old client re-pushed the plain key', async () => {
    _legacyLocal('phase-override', 'STRENGTH');
    _legacyLocal('phase-change-date', '2026-06-12');
    remote({
      'phase-override': 'STRENGTH', // clobbered back by a pre-LWW client
      'phase-change-date': '2026-06-12',
      '_lww_phase-override': { ts: T_SERVER, v: 'CUT' },
      '_lww_phase-change-date': { ts: T_SERVER, v: '2026-07-12' },
    });
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe('CUT');
    expect(DB.get('phase-change-date')).toBe('2026-07-12');
    // Adopted at the REMOTE stamp (not re-stamped "now"), so it does not outrank a later edit.
    expect(DB.get('sync-lww-ts')['phase-override']).toBe(T_SERVER);
  });

  it('no mirror anywhere → the legacy merge (local scalar kept)', async () => {
    _legacyLocal('phase-override', 'STRENGTH');
    remote({ 'phase-override': 'CUT' });
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe('STRENGTH');
  });

  it('a local edit newer than the mirror wins (true last-write-wins, not remote-wins)', async () => {
    vi.setSystemTime(new Date(T_SERVER));
    DB.set('phase-override', 'CUT'); // stamped T_SERVER
    vi.useRealTimers();
    remote({ '_lww_phase-override': { ts: T_SERVER - 86_400_000, v: 'STRENGTH' } });
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe('CUT');
  });

  it('a mirror without a value (switched to AUTO elsewhere) clears the local token', async () => {
    _legacyLocal('phase-override', 'STRENGTH');
    remote({ '_lww_phase-override': { ts: T_SERVER } });
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe(null);
  });

  it('switching back to AUTO here sticks: the stale plain CUT is not merged back', async () => {
    // Two distinct clocks: under load both sets landed in one ms, the mirrors tied and CUT came back.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(T_SERVER));
    DB.set('phase-override', 'CUT');
    await syncToFirebase();
    const cloud = lastPatch(); // what the cloud now holds: plain CUT + the CUT mirror
    vi.setSystemTime(new Date(T_SERVER + 1000));
    DB.set('phase-override', null); // AUTO
    vi.useRealTimers();
    await syncToFirebase();
    const after = lastPatch();
    expect(after['phase-override']).toBeUndefined(); // a null is never pushed: the plain CUT stays
    remote({ ...cloud, '_lww_phase-override': after['_lww_phase-override'] });
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe(null);
  });

  it('push mirrors {ts, v} only for keys this device stamped', async () => {
    _legacyLocal('phase-change-date', '2026-06-12'); // unstamped
    DB.set('phase-override', 'CUT');
    await syncToFirebase();
    const body = lastPatch();
    expect(body['phase-override']).toBe('CUT');
    expect(body['_lww_phase-override']).toEqual({ ts: expect.any(Number), v: 'CUT' });
    expect(body['_lww_phase-change-date']).toBeUndefined();
    expect(LWW_CLOUD_NODES).toContain('_lww_phase-override');
  });

  it('a push never re-sends a mirror this device only pulled (Codex audit 12-15: stale phone over the PC edit)', async () => {
    remote({ '_lww_phase-override': { ts: T_SERVER, v: 'STRENGTH' } });
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe('STRENGTH');
    fetchMock.mockResolvedValue(new Response('null', { status: 200 }));
    DB.set('weights', { '2026-12-15': 86.5 });
    await syncToFirebase();
    expect(lastPatch()['_lww_phase-override']).toBeUndefined();
    DB.set('phase-override', 'CUT');
    await syncToFirebase();
    expect(lastPatch()['_lww_phase-override']).toEqual({ ts: expect.any(Number), v: 'CUT' });
    await syncToFirebase();
    expect(lastPatch()['_lww_phase-override']).toBeUndefined();
  });

  it('an older write that landed over this device\'s mirror is repaired on the next push (Codex fix-review 12-16 sync #5a)', async () => {
    // PC: wrote the gym at T2 and its push landed.
    vi.setSystemTime(new Date(T_SERVER + 200_000));
    DB.set('dp-gyms', GYMS);
    await syncToFirebase();
    vi.useRealTimers();
    // The phone's offline write from T1 < T2 was pushed before it pulled.
    const phoneGyms = { activeId: 'gym_mygym_domnesti', gyms: { gym_mygym_domnesti: { id: 'gym_mygym_domnesti', name: 'MyGym Domnesti', stacks: { matrix_cable: [5, 10, 15] } } } };
    remote({ '_lww_dp-gyms': { ts: T_SERVER + 100_000, v: phoneGyms } });
    await syncFromFirebase();
    expect(DB.get('dp-gyms')).toEqual(GYMS); // the PC keeps its newer write
    fetchMock.mockResolvedValue(new Response('null', { status: 200 }));
    DB.set('weights', { '2026-12-14': 86.5 });
    await syncToFirebase();
    expect(lastPatch()['_lww_dp-gyms']).toEqual({ ts: T_SERVER + 200_000, v: expect.any(Object) });
  });

  it('a stamp written while pulling never claims "edited here now"', async () => {
    remote({ 'phase-override': 'CUT' }); // fresh device adopts via the legacy path
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe('CUT');
    expect(DB.get('sync-lww-ts')['phase-override']).toBeUndefined();
  });

  it('dp-gyms: a slashed equivalence key never reaches a cloud key (no whole-PATCH 400)', async () => {
    const withSlashSource = structuredClone(GYMS);
    withSlashSource.gyms.gym_mygym_domnesti.equivalents = { 'Pec Deck / Cable Fly': 'Cable Fly' };
    DB.set('dp-gyms', withSlashSource);
    await syncToFirebase();
    const body = lastPatch();
    _assertNoForbiddenKeys(body['dp-gyms']);
    _assertNoForbiddenKeys(body['_lww_dp-gyms']);
  });

  it('dp-gyms: machine names round-trip, a slashed name never becomes a cloud key', async () => {
    const named = structuredClone(GYMS);
    named.gyms.gym_mygym_domnesti.labels = { 'Pec Deck / Cable Fly': 'M-Torture Pec Deck' };
    _legacyLocal('dp-gyms', GYMS);
    DB.set('dp-gyms', named);
    await syncToFirebase();
    const pushed = lastPatch();
    _assertNoForbiddenKeys(pushed['dp-gyms']);
    _assertNoForbiddenKeys(pushed['_lww_dp-gyms']);
    localStorage.clear();
    _seedAuth();
    _legacyLocal('dp-gyms', GYMS);
    remote({ 'dp-gyms': pushed['dp-gyms'], '_lww_dp-gyms': pushed['_lww_dp-gyms'] });
    await syncFromFirebase();
    expect(DB.get('dp-gyms')).toEqual(named);
  });

  it('dp-gyms: the equivalences written elsewhere land on a device that already had the gym', async () => {
    const before = structuredClone(GYMS);
    delete before.gyms.gym_mygym_domnesti.equivalents;
    _legacyLocal('dp-gyms', before);
    // What the other side pushed: encoded exactly as syncToFirebase encodes it.
    DB.set('dp-gyms', GYMS);
    await syncToFirebase();
    const pushed = lastPatch();
    localStorage.clear();
    _seedAuth();
    _legacyLocal('dp-gyms', before);
    remote({ 'dp-gyms': pushed['dp-gyms'], '_lww_dp-gyms': pushed['_lww_dp-gyms'] });
    await syncFromFirebase();
    expect(DB.get('dp-gyms')).toEqual(GYMS);
    expect(gymEquivalentFor('Cable Fly')).toBe('Pec Deck / Cable Fly');
    expect(gymEquivalentFor('Converging Chest Press')).toBe('Flat Chest Press Machine');
  });

  it('the deload latch syncs: a second device with last mesocycle\'s latch takes this one (Codex fix-review 12-16 prog #3)', async () => {
    // The phone decided the W3 pull for mesocycle 1:3; the PC still holds 1:2's latch.
    _legacyLocal('meso-deload-pull', { meso: '1:2', pulled: false });
    remote({
      'meso-deload-pull': { meso: '1:3', pulled: true },
      '_lww_meso-deload-pull': { ts: T_SERVER, v: { meso: '1:3', pulled: true } },
    });
    await syncFromFirebase();
    expect(DB.get('meso-deload-pull')).toEqual({ meso: '1:3', pulled: true });
    // And the device that decides it pushes the mirror.
    DB.set('meso-deload-pull', { meso: '1:4', pulled: false });
    await syncToFirebase();
    expect(lastPatch()['_lww_meso-deload-pull']).toEqual({ ts: expect.any(Number), v: { meso: '1:4', pulled: false } });
  });

  it('flag OFF → mirrors ignored and not written (legacy byte-identical)', async () => {
    localStorage.setItem('_devFlags', JSON.stringify({ sync_lww_settings_v1: false }));
    _legacyLocal('phase-override', 'STRENGTH');
    remote({ '_lww_phase-override': { ts: T_SERVER, v: 'CUT' } });
    await syncFromFirebase();
    expect(DB.get('phase-override')).toBe('STRENGTH');
    DB.set('phase-override', 'CUT');
    await syncToFirebase();
    expect(lastPatch()['_lww_phase-override']).toBeUndefined();
  });
});

// ══ Learned engine state rides the same stamp (sync_lww_learned_v1) ═════════
// EVIDENCE (founder account, 2026-10-09): his phone pushed its learned state at
// 15:23; at 21:22 a second device of his — idle since the summer — opened the app
// and its old copy replaced the phone's in the cloud: hamstring recovery back to the
// inflated 192h (the phone had the recomputed 96h v2), the Leg Press 90 he logged
// that morning gone from the observed loads, behavior tuning n 11129 → 17. Values
// below are the two real copies.
describe('firebase — learned engine state is last-learned-wins', () => {
  /** @type {ReturnType<typeof vi.fn>} */
  let fetchMock;
  const remote = (doc) => fetchMock.mockResolvedValue(new Response(JSON.stringify(doc), { status: 200 }));
  const lastPatch = () => JSON.parse(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][1].body);
  const PHONE_RECOVERY = { hamstring: { hours: 96, n: 3, v: 2 }, lat: { hours: 72, n: 3, v: 2 } };
  const STALE_RECOVERY = { hamstring: { hours: 192, n: 14 }, lat: { hours: 60, n: 2 } };
  const PHONE_OBS = { 'Leg Press': { loads: [90, 190, 210, 230], templateId: 'plate_metric_daniel' } };
  const STALE_OBS = { 'Leg Press': { loads: [190, 210, 230], templateId: 'plate_metric_daniel' }, 'Pec Deck / Cable Fly': { loads: [18] } };

  /** What the phone pushes after learning: the real encoded cloud nodes. */
  async function phonePush() {
    DB.set('dp-recovery-constants', PHONE_RECOVERY);
    DB.set('dp-equipment-obs', PHONE_OBS);
    await syncToFirebase();
    const p = lastPatch();
    localStorage.clear();
    _seedAuth();
    return p;
  }

  beforeEach(() => {
    localStorage.clear();
    _seedAuth();
    fetchMock = vi.fn().mockResolvedValue(new Response('null', { status: 200 }));
    globalThis.fetch = fetchMock;
    delete window._suppressFirebaseSync;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('the idle device adopts what the phone learned, name-keyed values decoded', async () => {
    const p = await phonePush();
    _legacyLocal('dp-recovery-constants', STALE_RECOVERY);
    _legacyLocal('dp-equipment-obs', STALE_OBS);
    remote(p);
    await syncFromFirebase();
    expect(DB.get('dp-recovery-constants')).toEqual(PHONE_RECOVERY);
    expect(DB.get('dp-equipment-obs')).toEqual(PHONE_OBS);
    // ...and its next push carries the phone's copy, not its own old one.
    await syncToFirebase();
    expect(lastPatch()['dp-recovery-constants'].hamstring.hours).toBe(96);
  });

  it('the device that learned last keeps its copy whole — no stale entries unioned back', async () => {
    DB.set('dp-equipment-obs', PHONE_OBS); // stamped now
    remote({ 'dp-equipment-obs': [{ name: 'Leg Press', loads: [190, 210, 230] }, { name: 'Pec Deck / Cable Fly', loads: [18] }] });
    await syncFromFirebase();
    expect(DB.get('dp-equipment-obs')).toEqual(PHONE_OBS);
  });

  it('no stamp anywhere → the legacy union merge (local wins per entry)', async () => {
    _legacyLocal('dp-recovery-constants', PHONE_RECOVERY);
    remote({ 'dp-recovery-constants': { ...STALE_RECOVERY, quad: { hours: 96, n: 3, v: 2 } } });
    await syncFromFirebase();
    expect(DB.get('dp-recovery-constants')).toEqual({ ...PHONE_RECOVERY, quad: { hours: 96, n: 3, v: 2 } });
  });

  it('a learned write is mirrored with cloud-safe keys', async () => {
    DB.set('dp-equipment-obs', STALE_OBS);
    await syncToFirebase();
    const body = lastPatch();
    expect(body['_lww_dp-equipment-obs']).toEqual({ ts: expect.any(Number), v: expect.any(Array) });
    _assertNoForbiddenKeys(body['_lww_dp-equipment-obs']);
    expect(LWW_CLOUD_NODES).toContain('_lww_dp-recovery-constants');
  });

  it('flag OFF → learned keys keep the legacy merge and are not mirrored', async () => {
    const p = await phonePush();
    localStorage.setItem('_devFlags', JSON.stringify({ sync_lww_learned_v1: false }));
    _legacyLocal('dp-recovery-constants', STALE_RECOVERY);
    remote(p);
    await syncFromFirebase();
    expect(DB.get('dp-recovery-constants')).toEqual(STALE_RECOVERY);
    DB.set('dp-recovery-constants', PHONE_RECOVERY);
    await syncToFirebase();
    expect(lastPatch()['_lww_dp-recovery-constants']).toBeUndefined();
  });
});

// Founder 2026-10-23: "baga-i in exclude tu toate exercitiile care nu ar putea sa le
// faca" (his friend's back). The per-exercise exclusion list was device-local: lost on
// a phone switch, unreachable from another device. sync_exclusions_lww_v1.
describe('firebase — the per-exercise exclusion list syncs (sync_exclusions_lww_v1)', () => {
  const KEY = 'wv2-equipment-missing-exercises';
  let fetchMock;
  const remote = (doc) => fetchMock.mockResolvedValue(new Response(JSON.stringify(doc), { status: 200 }));
  const lastPatch = () => JSON.parse(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][1].body);

  beforeEach(() => {
    localStorage.clear();
    _seedAuth();
    fetchMock = vi.fn().mockResolvedValue(new Response('null', { status: 200 }));
    globalThis.fetch = fetchMock;
    delete window._suppressFirebaseSync;
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

  it('an exclusion made on this device is pushed with its stamp', async () => {
    const { setMissingEquipmentExercises } = await import('../engine/schedule/scheduleAdapter/equipmentMemoryStorage.js');
    setMissingEquipmentExercises(['Cable Row', 'Barbell Row']);
    await syncToFirebase();
    const body = lastPatch();
    expect(body[KEY]).toEqual(['Cable Row', 'Barbell Row']);
    expect(body[`_lww_${KEY}`]).toEqual({ ts: expect.any(Number), v: ['Cable Row', 'Barbell Row'] });
  });

  it('a list written elsewhere reaches this phone; a pre-sync local list is kept (union)', async () => {
    _legacyLocal(KEY, ['Leg Curl']);
    remote({ [`_lww_${KEY}`]: { ts: T_SERVER, v: ['Cable Row', 'Glute-Ham Raise'] } });
    await syncFromFirebase();
    expect([...DB.get(KEY)].sort()).toEqual(['Cable Row', 'Glute-Ham Raise', 'Leg Curl']);
  });

  it('the union with a pre-sync local list is mirrored, so a new device gets it too (Codex fix-review 12-16 sync #5b)', async () => {
    _legacyLocal(KEY, ['Lying Leg Curl']);
    remote({ [KEY]: ['Seated Cable Row'], [`_lww_${KEY}`]: { ts: T_SERVER, v: ['Seated Cable Row'] } });
    await syncFromFirebase();
    fetchMock.mockResolvedValue(new Response('null', { status: 200 }));
    await syncToFirebase();
    const mirror = lastPatch()[`_lww_${KEY}`];
    expect([...mirror.v].sort()).toEqual(['Lying Leg Curl', 'Seated Cable Row']);
    expect(mirror.ts).toBeGreaterThan(T_SERVER);
  });

  it('an un-exclude made here after the remote write sticks (last write wins)', async () => {
    remote({ [`_lww_${KEY}`]: { ts: T_SERVER - 120_000, v: ['Cable Row', 'Glute-Ham Raise'] } });
    await syncFromFirebase(); // this device has read the account before
    vi.setSystemTime(new Date(T_SERVER + 60_000));
    DB.set(KEY, ['Cable Row']); // "Il pun la loc" on Glute-Ham Raise, stamped later
    vi.useRealTimers();
    remote({ [`_lww_${KEY}`]: { ts: T_SERVER, v: ['Cable Row', 'Glute-Ham Raise'] } });
    await syncFromFirebase();
    expect(DB.get(KEY)).toEqual(['Cable Row']);
  });

  it('a newer remote list replaces a stamped local one (no union once synced)', async () => {
    remote({ [`_lww_${KEY}`]: { ts: T_SERVER - 120_000, v: ['Cable Row', 'Glute-Ham Raise'] } });
    await syncFromFirebase(); // this device has read the account before
    vi.setSystemTime(new Date(T_SERVER - 60_000));
    DB.set(KEY, ['Cable Row', 'Glute-Ham Raise']);
    vi.useRealTimers();
    remote({ [`_lww_${KEY}`]: { ts: T_SERVER, v: ['Cable Row'] } });
    await syncFromFirebase();
    expect(DB.get(KEY)).toEqual(['Cable Row']);
  });
});
