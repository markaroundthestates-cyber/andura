// ══ BEHAVIOR LOG — durable interaction-log (DECISIONS §D107) ═════════════════
// Durable per-UID IndexedDB capture (replaces the legacy 500-event localStorage
// ring). Validates:
//   - collection gate (andura-behavior-collect) DEFAULT-OFF → semantic events
//     are a no-op; ON → events persist durably to behavior_tier1
//   - debug gate (andura-debug) DEFAULT-OFF → tap capture is a no-op; ON → taps
//     persist (taps are gated by the DEBUG flag, not the collect flag)
//   - the canonical BehaviorEvent carries exEngine (EN canonical) + readiness
//   - days-window prune drops rows older than RETENTION_DAYS
//   - exportJson envelope is v:2, parseable; snapshot/export are async (IDB)
//   - jsdom IDB safety (fake-indexeddb is registered globally in setup.ts)
//
// The IDB write in event() is fire-and-forget; tests await a microtask flush
// (awaiting snapshot() after a tick) so the async put settles before assertions.

import type { JSX } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import {
  debugLog,
  isDebugEnabled,
  setDebugEnabled,
  isCollectEnabled,
  setCollectEnabled,
  FLAG_KEY,
  COLLECT_KEY,
  RETENTION_DAYS,
  __resetPruneThrottleForTest,
  mirrorRecent,
  __resetMirrorForTest,
  CRASH_KEEP,
} from '../../lib/debugLog';
import { DB } from '../../../db.js';
import { AUTH_STORAGE_KEYS } from '../../../auth.js';
import { syncFromFirebase, syncToFirebase } from '../../../firebase.js';
import { useSettingsStore } from '../../stores/settingsStore';
import { useDebugCapture } from '../../lib/debugCapture';
import Dexie from 'dexie';
import { closeDb, _resetNamespaceCache, getDb, getNamespace, DB_NAME_PREFIX, STORES } from '../../../storage/db.js';

const DAY_MS = 86_400_000;

// Let the fire-and-forget IDB put (+ throttled prune) settle before reading.
// A few macrotask ticks cover the put → prune async chain in fake-indexeddb.
async function flush(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
}

async function freshDb(): Promise<void> {
  const ns = getNamespace();
  await closeDb();
  try { await Dexie.delete(`${DB_NAME_PREFIX}_${ns}`); } catch { /* swallow */ }
  _resetNamespaceCache();
}

beforeEach(async () => {
  localStorage.clear();
  await freshDb();
});

afterEach(async () => {
  cleanup();
  __resetMirrorForTest();
  await freshDb();
  localStorage.clear();
});

describe('debugLog — D107 collection gate (default ON, opt-out)', () => {
  it('collection gate defaults ON', () => {
    // Global test setup forces the key OFF for determinism; remove it to assert
    // the real prod default (absent/unset → enabled).
    localStorage.removeItem(COLLECT_KEY);
    expect(isCollectEnabled()).toBe(true);
  });

  it('collect OFF → semantic event() records nothing', async () => {
    setCollectEnabled(false);
    debugLog.event('log', { exercise: 'Bench Press', kg: 60 });
    await flush();
    expect(await debugLog.snapshot()).toHaveLength(0);
  });

  it('collect ON → semantic event() persists durably to IDB', async () => {
    setCollectEnabled(true);
    expect(isCollectEnabled()).toBe(true);
    debugLog.event('log', { exercise: 'Bench Press', kg: 60, reps: 8, rating: 'potrivit' });
    await flush();
    const snap = await debugLog.snapshot();
    expect(snap).toHaveLength(1);
    expect(snap[0]!.kind).toBe('log');
    expect(snap[0]!.payload).toMatchObject({ exercise: 'Bench Press', kg: 60 });
    expect(typeof snap[0]!.t).toBe('number');
  });

  it('setCollectEnabled(false) persists an explicit opt-out', () => {
    setCollectEnabled(true);
    setCollectEnabled(false);
    expect(isCollectEnabled()).toBe(false);
    expect(localStorage.getItem(COLLECT_KEY)).toBe('false');
  });
});

describe('debugLog — canonical BehaviorEvent (exEngine + readiness + session)', () => {
  it('persists exEngine (EN canonical), session, and readiness from the call', async () => {
    setCollectEnabled(true);
    debugLog.event(
      'log',
      { exercise: 'Impins din piept', readiness: 'green', prescribedKg: 60, enteredKg: 62.5 },
      { route: '/app/antrenor/workout', setIdx: 2 },
      1717000000000, // sessionGroupStart
      'Flat Barbell Bench Press', // EN canonical engineName
    );
    await flush();
    const e = (await debugLog.snapshot())[0]!;
    expect(e.exEngine).toBe('Flat Barbell Bench Press');
    expect(e.session).toBe(1717000000000);
    expect(e.payload?.readiness).toBe('green');
    expect(e.snap?.setIdx).toBe(2);
  });
});

describe('debugLog — durable IDB backend + days-window prune', () => {
  it(`prunes rows older than RETENTION_DAYS (${RETENTION_DAYS}d) on write`, async () => {
    setCollectEnabled(true);
    __resetPruneThrottleForTest(); // ensure the prune fires on the next write
    // Seed an ANCIENT row directly (older than the window) + a fresh event.
    const ancientT = Date.now() - (RETENTION_DAYS + 5) * DAY_MS;
    const db = getDb();
    await db.table(STORES.BEHAVIOR_TIER1).put({ id: `${ancientT}-9`, t: ancientT, kind: 'log' });
    // A fresh event triggers the (now un-throttled) days-window prune.
    debugLog.event('log', { exercise: 'Squat' });
    await flush();
    const snap = await debugLog.snapshot();
    // The ancient row is pruned; only the fresh one survives.
    expect(snap.map((r) => r.id)).not.toContain(`${ancientT}-9`);
    expect(snap.some((r) => r.payload?.exercise === 'Squat')).toBe(true);
  });

  it('clear() empties the durable store', async () => {
    setCollectEnabled(true);
    debugLog.event('log', { exercise: 'Bench' });
    await flush();
    await debugLog.clear();
    expect(await debugLog.snapshot()).toHaveLength(0);
  });

  it('exportJson() returns a parseable v:2 envelope', async () => {
    setCollectEnabled(true);
    debugLog.event('log', { exercise: 'a' });
    debugLog.event('skip', { from: 'Bench Press' });
    await flush();
    const json = await debugLog.exportJson();
    const parsed = JSON.parse(json) as { v: number; count: number; events: unknown[] };
    expect(parsed.v).toBe(2);
    expect(parsed.count).toBe(2);
    expect(parsed.events).toHaveLength(2);
  });
});

describe('debugLog — debug gate (tap capture, default OFF, separate from collect)', () => {
  it('debug gate defaults OFF', () => {
    expect(isDebugEnabled()).toBe(false);
  });

  it('tap is gated by the DEBUG flag, NOT the collect flag', async () => {
    // Collect ON but debug OFF → a `tap` must STILL be a no-op (tap is debug-grade).
    setCollectEnabled(true);
    setDebugEnabled(false);
    debugLog.event('tap', { testid: 'x' });
    await flush();
    expect(await debugLog.snapshot()).toHaveLength(0);
  });

  it('debug ON → tap persists', async () => {
    setDebugEnabled(true);
    debugLog.event('tap', { testid: 'btn' }, { route: '/app/antrenor' });
    await flush();
    const snap = await debugLog.snapshot();
    expect(snap).toHaveLength(1);
    expect(snap[0]!.kind).toBe('tap');
    expect(localStorage.getItem(FLAG_KEY)).toBe('true');
  });
});

// ── Universal tap capture (useDebugCapture in Layout) — gated by DEBUG flag ──
function Harness(): JSX.Element {
  useDebugCapture();
  return (
    <div>
      <button type="button" data-testid="my-button">tap me</button>
    </div>
  );
}

describe('useDebugCapture — universal tap listener', () => {
  it('debug OFF → listener not attached, tap records nothing', async () => {
    const { getByTestId } = render(<Harness />);
    fireEvent.click(getByTestId('my-button'));
    await flush();
    expect(await debugLog.snapshot()).toHaveLength(0);
  });

  it('debug ON → a tap on a testid element records route + snapshot', async () => {
    setDebugEnabled(true);
    const { getByTestId } = render(<Harness />);
    fireEvent.click(getByTestId('my-button'));
    await flush();
    const snap = await debugLog.snapshot();
    expect(snap).toHaveLength(1);
    const e = snap[0]!;
    expect(e.kind).toBe('tap');
    expect(e.payload).toEqual({ testid: 'my-button' });
    expect(typeof e.snap?.route).toBe('string');
  });
});

// ── Export scope slicing (Daniel 2026-06-11: "sa nu citesc 100 antrenamente") ──
// Rows are written straight to the IDB table (the public event() stamps its own
// Date.now(), so explicit timestamps need the direct path — same technique the
// prune test uses). Shape mirrors the REAL founder export: taps lack `session`;
// `swap` rows lack `session` but live inside the workout's time window.
describe('debugLog — exportJson scope slicing', () => {
  const S1 = 1_000_000; // older workout (sessionGroupStart)
  const S2 = 2_000_000; // newest workout

  async function seedTwoWorkouts(): Promise<void> {
    const rows = [
      // workout S1: rec + swap (no session field) + log + an in-workout tap
      { id: 't1', t: S1 + 100, kind: 'rec', session: S1, exEngine: 'Bench', payload: { recKg: 60 } },
      { id: 't2', t: S1 + 150, kind: 'swap', exEngine: 'Bench', payload: { from: 'Bench', to: 'DB Press' } },
      { id: 't3', t: S1 + 200, kind: 'log', session: S1, exEngine: 'DB Press', payload: { kg: 25 } },
      { id: 't4', t: S1 + 300, kind: 'tap', payload: { testid: 'rest-skip' } },
      // navigation noise BETWEEN workouts
      { id: 't5', t: 1_500_000, kind: 'tap', payload: { testid: 'cont-row-prefs' } },
      // workout S2
      { id: 't6', t: S2 + 100, kind: 'rec', session: S2, exEngine: 'Lat Pulldown', payload: { recKg: 60 } },
      { id: 't7', t: S2 + 150, kind: 'swap', exEngine: 'Lat Pulldown', payload: { from: 'A', to: 'B' } },
      { id: 't8', t: S2 + 200, kind: 'log', session: S2, exEngine: 'Lat Pulldown', payload: { kg: 59 } },
      { id: 't9', t: S2 + 300, kind: 'tap', payload: { testid: 'rest-skip' } },
      // trailing navigation noise
      { id: 't10', t: 2_500_000, kind: 'tap', payload: { testid: 'advanced-debug-copy' } },
    ];
    const db = getDb();
    for (const r of rows) await db.table(STORES.BEHAVIOR_TIER1).put(r);
  }

  it("default scope 'last' → ONLY the newest workout's semantic rows, zero taps", async () => {
    await seedTwoWorkouts();
    const out = JSON.parse(await debugLog.exportJson());
    expect(out.v).toBe(2);
    expect(out.scope).toBe('last');
    expect(out.sessions).toEqual([S2]);
    expect(out.events.map((e: { id: string }) => e.id)).toEqual(['t6', 't7', 't8']);
    expect(out.events.some((e: { kind: string }) => e.kind === 'tap')).toBe(false);
  });

  it("'last3' → both workouts' semantic rows (window from the oldest kept), zero taps", async () => {
    await seedTwoWorkouts();
    const out = JSON.parse(await debugLog.exportJson('last3'));
    expect(out.sessions).toEqual([S1, S2]);
    expect(out.events.map((e: { id: string }) => e.id)).toEqual(['t1', 't2', 't3', 't6', 't7', 't8']);
  });

  it("'all' → the full raw dump, taps included", async () => {
    await seedTwoWorkouts();
    const out = JSON.parse(await debugLog.exportJson('all'));
    expect(out.scope).toBe('all');
    expect(out.count).toBe(10);
    expect(out.events.some((e: { kind: string }) => e.kind === 'tap')).toBe(true);
  });

  it('empty store → parseable envelope with empty events', async () => {
    const out = JSON.parse(await debugLog.exportJson());
    expect(out.events).toEqual([]);
    expect(out.sessions).toEqual([]);
  });

  it('no workout rows yet (taps only) → slice falls back to semantic-only (empty)', async () => {
    const db = getDb();
    await db.table(STORES.BEHAVIOR_TIER1).put({ id: 'x1', t: 123, kind: 'tap', payload: { testid: 'a' } });
    const out = JSON.parse(await debugLog.exportJson());
    expect(out.events).toEqual([]);
  });

  // 2026-06-12 fix — the Copy button must NEVER return an empty slice over a
  // non-empty log. Semantic rows with NO `session` field (no workout grouping)
  // previously fell outside the session window → 'last' copied [] silently.
  it('semantic rows without a session field → slice falls back to the full semantic set', async () => {
    const db = getDb();
    await db.table(STORES.BEHAVIOR_TIER1).put({ id: 's1', t: 100, kind: 'log', payload: { kg: 60 } });
    await db.table(STORES.BEHAVIOR_TIER1).put({ id: 's2', t: 200, kind: 'swap', payload: { from: 'A', to: 'B' } });
    const out = JSON.parse(await debugLog.exportJson('last'));
    // No session field anywhere → no window → fallback keeps every non-tap row.
    expect(out.events.map((e: { id: string }) => e.id)).toEqual(['s1', 's2']);
  });
});

describe('debugLog — collection default-ON survives a simulated reload', () => {
  it('absent key after a reload (new module state) still reads ON → capture works', async () => {
    // Simulate a fresh app load / PWA-update: the collect key was never written
    // (the user never opted out). localStorage.clear() mimics the absent-key
    // boot; the global setup re-sets it OFF, so remove it to assert the real
    // prod default (durable always-on across reloads — no re-enable needed).
    localStorage.removeItem(COLLECT_KEY);
    expect(isCollectEnabled()).toBe(true);
    setCollectEnabled(true);
    debugLog.event('log', { exercise: 'Deadlift', kg: 100 }, undefined, 7, 'Deadlift');
    await flush();
    expect(await debugLog.snapshot()).toHaveLength(1);
  });
});

// ── Cross-device recent slice (debug_recent_sync_v1) — the fix for "debug log gol
// pe PC": the per-device IDB archive doesn't sync, so the last-3-session slice is
// mirrored to the 'debug-recent' SYNC_KEY and merged back on read. ──────────────
describe('debugLog — cross-device recent slice', () => {
  afterEach(() => {
    try { localStorage.removeItem('_devFlags'); } catch { /* jsdom */ }
  });

  it('mirrors the last-3-session slice, and a device with an EMPTY IDB reads it', async () => {
    setCollectEnabled(true);
    const S = 1783245600000;
    debugLog.event('rec', { recKg: 80 }, undefined, S, 'Barbell Back Squat (High Bar)');
    debugLog.event('log', { kg: 80, reps: 8 }, undefined, S, 'Barbell Back Squat (High Bar)');
    await flush();

    // (this device — the phone) mirror the recent slice to the SYNC_KEY.
    await mirrorRecent();
    const mirrored = DB.get('debug-recent') as Record<string, unknown> | null;
    expect(mirrored && typeof mirrored === 'object').toBe(true);
    expect(Object.keys(mirrored!)).toHaveLength(2); // keyed by event id

    // (other device — the PC) empty IDB (freshDb wiped it), but the synced slice
    // sits in localStorage → snapshot merges it back.
    await freshDb();
    const seen = await debugLog.snapshot(); // merges the synced slice
    expect(seen).toHaveLength(2);
    expect(seen.map((e) => e.kind).sort()).toEqual(['log', 'rec']);
  });

  it('flag OFF → snapshot returns local IDB only (the synced slice is ignored)', async () => {
    localStorage.setItem('_devFlags', JSON.stringify({ debug_recent_sync_v1: false }));
    DB.set('debug-recent', { 'x-1': { id: 'x-1', t: 1, kind: 'log', session: 1 } });
    expect(await debugLog.snapshot()).toHaveLength(0); // fresh IDB + flag off → empty
  });

  it('local IDB events win over the synced slice on an id collision (no duplicates)', async () => {
    setCollectEnabled(true);
    const S = 1783245600000;
    debugLog.event('log', { kg: 80 }, undefined, S, 'Squat');
    await flush();
    await mirrorRecent(); // debug-recent now holds this device's own event id
    // snapshot merges local IDB + synced slice, deduped by id → still one row.
    const seen = await debugLog.snapshot();
    expect(seen).toHaveLength(1);
  });

  it('keeps the last CRASH_KEEP app crashes even when they predate the last 3 workouts', async () => {
    setCollectEnabled(true);
    const base = 1783245600000;
    for (let i = 0; i < CRASH_KEEP + 3; i += 1) {
      expect(await debugLog.recordCrash(base + i, { type: 'error', msg: `m${i}` })).toBe(true);
    }
    for (let s = 1; s <= 4; s += 1) debugLog.event('log', { kg: 80 }, undefined, base + s * DAY_MS, 'Squat');
    await flush();
    await mirrorRecent();
    const rows = Object.values(DB.get('debug-recent') as Record<string, { kind: string; payload?: { msg?: string } }>);
    const crashes = rows.filter((e) => e.kind === 'crash').map((e) => e.payload?.msg);
    expect(crashes).toHaveLength(CRASH_KEEP);
    expect(crashes).not.toContain('m0');
    expect(crashes).toContain(`m${CRASH_KEEP + 2}`);
  });

  it('stores no crash row when collection is switched off', async () => {
    setCollectEnabled(false);
    expect(await debugLog.recordCrash(1, { msg: 'x' })).toBe(false);
    expect(await debugLog.snapshot()).toHaveLength(0);
  });
});

// 2026-12-22: the switch only stopped new rows; the copy already in the account stayed there
// and every push sent it again.
describe('debugLog — switching off removes the copy in the account', () => {
  let cloud: Record<string, unknown>;
  const row = { '1-a': { id: '1-a', t: 1, kind: 'log', session: 1 } };

  beforeEach(() => {
    useSettingsStore.getState().reset();
    localStorage.setItem(AUTH_STORAGE_KEYS.uid, 'uid-log');
    localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'tok');
    localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 3_600_000));
    cloud = { logs: [{ ex: 'Squat', w: 80, reps: 8, ts: 1 }], 'debug-recent': row };
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        delete cloud[/\/([^/]+)\.json/.exec(url)![1]!];
        return new Response('null', { status: 200 });
      }
      if (init?.method === 'PATCH') {
        for (const [k, v] of Object.entries(JSON.parse(String(init.body)) as Record<string, unknown>)) {
          if (v === null) delete cloud[k]; else cloud[k] = v;
        }
        return new Response('{}', { status: 200 });
      }
      return new Response(JSON.stringify(cloud), { status: 200 });
    }) as unknown as typeof fetch;
  });
  afterEach(() => { useSettingsStore.getState().reset(); vi.restoreAllMocks(); });

  it('off: nothing is sent any more and the cloud copy goes, the rest of the account stays', async () => {
    setCollectEnabled(true);
    DB.set('debug-recent', row);
    setCollectEnabled(false);
    await vi.waitFor(() => expect(cloud['debug-recent']).toBeUndefined());
    expect(localStorage.getItem('debug-recent')).toBeNull();
    DB.set('debug-recent', row); // a leftover must not travel
    await syncToFirebase();
    await mirrorRecent();
    expect(cloud['debug-recent']).toBeUndefined();
    expect(cloud.logs).toBeDefined();
  });

  it('off while offline: the next sync deletes the copy and does not bring it back', async () => {
    const online = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;
    setCollectEnabled(false);
    await flush();
    expect(cloud['debug-recent']).toBeDefined();
    globalThis.fetch = online;
    await syncFromFirebase();
    await vi.waitFor(() => expect(cloud['debug-recent']).toBeUndefined());
    expect(localStorage.getItem('debug-recent')).toBeNull();
  });

  it('a switch flipped on another device is followed here, both ways', () => {
    setCollectEnabled(true);
    useSettingsStore.setState({ activityLog: false });
    expect(isCollectEnabled()).toBe(false);
    useSettingsStore.setState({ activityLog: true });
    expect(isCollectEnabled()).toBe(true);
  });

  it('crash reporting off: no crash row is stored and the ones in the synced copy go', async () => {
    setCollectEnabled(true);
    await debugLog.recordCrash(5, { msg: 'boom' });
    debugLog.event('log', { kg: 80 }, undefined, 10, 'Squat');
    await flush();
    await mirrorRecent();
    const kinds = (): string[] => Object.values(DB.get('debug-recent') as Record<string, { kind: string }>).map((e) => e.kind).sort();
    expect(kinds()).toEqual(['crash', 'log']);
    useSettingsStore.getState().setTelemetryOptIn(false);
    expect(kinds()).toEqual(['log']);
    await mirrorRecent();
    expect(kinds()).toEqual(['log']);
    expect(await debugLog.recordCrash(6, { msg: 'boom 2' })).toBe(false);
  });
});

// 2026-12-19 (A13): each set scheduled the mirror (re-read 45 days of events, rewrite the
// ~0.7 MB slice, re-upload every synced key). While a session is under way it now waits
// and runs once when the session ends.
describe('debugLog — mirror waits for the end of the session', () => {
  function mirrorTimers(spy: { mock: { calls: unknown[][] } }): number {
    return spy.mock.calls.filter((c) => c[1] === 8000).length;
  }

  it('no per-set mirror while the gate says a session is under way; one after release', async () => {
    setCollectEnabled(true);
    let inSession = true;
    debugLog.setMirrorGate(() => inSession);
    const spy = vi.spyOn(globalThis, 'setTimeout');
    const S = 1783245600000;
    debugLog.event('log', { kg: 80, reps: 8 }, undefined, S, 'Barbell Back Squat (High Bar)');
    debugLog.event('log', { kg: 80, reps: 7 }, undefined, S, 'Barbell Back Squat (High Bar)');
    expect(mirrorTimers(spy)).toBe(0);
    inSession = false;
    debugLog.releaseMirror();
    expect(mirrorTimers(spy)).toBe(1);
    debugLog.releaseMirror(); // nothing pending any more
    expect(mirrorTimers(spy)).toBe(1);
    spy.mockRestore();
    await flush();
  });

  it('without a gate the mirror is scheduled per event as before', async () => {
    setCollectEnabled(true);
    const spy = vi.spyOn(globalThis, 'setTimeout');
    debugLog.event('log', { kg: 80, reps: 8 }, undefined, 1783245600000, 'Barbell Back Squat (High Bar)');
    expect(mirrorTimers(spy)).toBe(1);
    spy.mockRestore();
    await flush();
  });
});
