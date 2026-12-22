// ══ DESKTOP FEED — metabolic block (D178) ════════════════════════════════
// Separate opt-in, OFF by default: OFF → the feed carries no weight at all; ON →
// dated weight + logged kcal (365 days, one per date, rounded) + today's B2
// maintenance/status; turning it OFF removes the block on the next publish, and
// OFF on another device (server value) wins over this device's cache.
// Synthetic values only.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const UID = 'kQ7vR2xYp9MzT4bN8cWd3LfH1sA6';
const DB_URL = 'https://fittracker-c34e8-default-rtdb.example.app';
const TOKEN = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';

const h = vi.hoisted(() => ({
  userPath: vi.fn<() => string | null>(),
  authState: vi.fn<() => { uid: string } | null>(),
  idToken: vi.fn<() => Promise<string | null>>(),
}));

vi.mock('../../../firebase.js', () => ({
  getUserPath: () => h.userPath(),
  FIREBASE_URL: 'https://fittracker-c34e8-default-rtdb.example.app',
}));
vi.mock('../../../auth.js', () => ({
  getAuthState: () => h.authState(),
  getIdToken: () => h.idToken(),
}));
vi.mock('../../lib/engineWrappers', () => ({
  getTodayWorkout: async () => null,
  getNutritionTargetsToday: async () => ({ kcalTarget: 2381, proteinTargetG: 173 }),
  getUserReadinessScore: () => null,
  getLaggingSignal: () => null,
  getCalibrationMaturity: () => null,
  resolveSessionTitle: () => 'Antrenament',
}));

import { buildDesktopFeed, publishDesktopFeed, setFeedMetabolic, isFeedMetabolicOn } from '../../lib/desktopFeed';
import { buildMetabolicBlock } from '../../lib/desktopFeedMetabolic';
import { useProgresStore } from '../../stores/progresStore';
import { useNutritionStore } from '../../stores/nutritionStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { localKey } from '../../lib/useSessionsByDate';
import { buildSeries, energyBand, summarize } from '../../../engine/metabolic/summary';
import { buildDashboard, readFeed } from '../../../metabolic/viewModel';

// Wed 2 Dec 2026 15:40 local.
const NOW = new Date(2026, 11, 2, 15, 40, 12).getTime();
const TODAY = '2026-12-02';

function dayIso(offset: number): string {
  return localKey(new Date(2026, 11, 2 + offset, 9, 0, 0).getTime());
}

/** 70 days of a slow synthetic cut ending today: weigh-ins most mornings, kcal every day. */
function seedHistory(): void {
  const weightLog = [];
  const dailyLog = [];
  for (let i = 69; i >= 0; i--) {
    const date = dayIso(-i);
    if (i % 4 !== 1) weightLog.push({ date, kg: 88.37 - 0.071 * (69 - i) + 0.4 * Math.sin(i * 1.7), ts: NOW - i * 86_400_000 });
    if (i > 0) dailyLog.push({ dateISO: date, kcal: 2105.6 + (i % 3) * 64, protein: 170, ts: NOW - i * 86_400_000 });
  }
  dailyLog.push({ dateISO: TODAY, kcal: 1648, protein: 120, ts: NOW });
  useProgresStore.setState({ weightLog } as never);
  useNutritionStore.setState({ dailyLog } as never);
}

function seedSignedIn(): void {
  h.userPath.mockReturnValue(`users/${UID}`);
  h.authState.mockReturnValue({ uid: UID });
  h.idToken.mockResolvedValue('id-token-abc');
  localStorage.setItem('andura-desktop-feed', JSON.stringify({ uid: UID, token: TOKEN }));
}

function cacheMetabolicOn(): void {
  localStorage.setItem('andura-desktop-feed-metabolic', JSON.stringify({ uid: UID, on: true }));
}

function okJson(body: unknown) {
  return { ok: true, json: async () => body } as Response;
}

/**
 * RTDB emulation: users/<uid>/feedMetabolic + feeds/<token>, the root multi-path
 * PATCH, and the feeds rule "a metabolic block needs feedMetabolic === true".
 */
function emulatedDb(serverOn: boolean | null, opts: { failGet?: boolean; failPatch?: number } = {}) {
  const db: { metabolic: boolean | null; feed: Record<string, unknown> | null; patches: number } = { metabolic: serverOn, feed: null, patches: 0 };
  let failPatch = opts.failPatch ?? 0;
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
    const path = String(u).replace(`${DB_URL}/`, '').split('.json')[0];
    const method = (init as RequestInit).method;
    if (path === '' && method === 'PATCH') {
      db.patches++;
      if (failPatch > 0) {
        failPatch--;
        throw new TypeError('Failed to fetch');
      }
      const body = JSON.parse((init as RequestInit).body as string) as Record<string, unknown>;
      expect(body).toEqual({ [`users/${UID}/feedMetabolic`]: null, [`feeds/${TOKEN}/metabolic`]: null });
      db.metabolic = null;
      if (db.feed) delete db.feed.metabolic;
      return okJson(null);
    }
    if (path === `users/${UID}/feedMetabolic` && method === 'GET' && opts.failGet) return { ok: false, status: 503, json: async () => null } as Response;
    if (path === `feeds/${TOKEN}` && method === 'PUT') {
      const next = JSON.parse((init as RequestInit).body as string) as Record<string, unknown>;
      if ('metabolic' in next && db.metabolic !== true) return { ok: false, status: 401, json: async () => null } as Response;
    }
    if (path === `users/${UID}/feedMetabolic`) {
      if (method === 'GET') return okJson(db.metabolic);
      db.metabolic = method === 'DELETE' ? null : JSON.parse((init as RequestInit).body as string);
      return okJson(null);
    }
    if (path === `feeds/${TOKEN}`) {
      db.feed = method === 'PUT' ? JSON.parse((init as RequestInit).body as string) : null;
      return okJson(null);
    }
    return okJson(null);
  });
  return { db, fetchSpy };
}

beforeEach(() => {
  localStorage.clear();
  useProgresStore.getState().reset();
  useNutritionStore.getState().reset();
  useWorkoutStore.setState({ sessionsHistory: [], lastSession: null } as never);
  h.userPath.mockReset().mockReturnValue(null);
  h.authState.mockReset().mockReturnValue(null);
  h.idToken.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('metabolic block — OFF (default)', () => {
  it('no metabolic key and no weight anywhere', async () => {
    seedSignedIn();
    seedHistory();
    expect(isFeedMetabolicOn()).toBe(false);
    const feed = await buildDesktopFeed(NOW);
    expect('metabolic' in feed).toBe(false);
    const json = JSON.stringify(feed);
    expect(json).not.toContain('88.4');
    expect(json).not.toMatch(/"(weights|weight|kg)":/);
  });

  it('a cached ON for another account stays OFF', async () => {
    seedSignedIn();
    seedHistory();
    localStorage.setItem('andura-desktop-feed-metabolic', JSON.stringify({ uid: 'someoneElse', on: true }));
    expect('metabolic' in (await buildDesktopFeed(NOW))).toBe(false);
  });
});

describe('metabolic block — ON', () => {
  it('shape, rounding, one entry per date, oldest first', async () => {
    seedSignedIn();
    cacheMetabolicOn();
    seedHistory();
    const feed = await buildDesktopFeed(NOW);
    const m = feed.metabolic!;
    expect(feed.v).toBe(1);
    expect(m.v).toBe(1);
    expect(m.weights[0]).toEqual([dayIso(-68), Math.round((88.37 - 0.071 + 0.4 * Math.sin(68 * 1.7)) * 10) / 10]);
    for (const [, kg] of m.weights) expect(Math.round(kg * 10) / 10).toBe(kg);
    for (const [, kcal] of m.kcal) expect(Number.isInteger(kcal)).toBe(true);
    const dates = m.weights.map(([d]) => d);
    expect([...dates].sort()).toEqual(dates);
    expect(new Set(dates).size).toBe(dates.length);
    expect(m.kcal[m.kcal.length - 1]).toEqual([TODAY, 1648]);
    expect(m.today?.kcal).toBe(1648);
    expect(m.today?.status).toMatch(/^(Provizoriu|Validat)$/);
    expect(Number.isInteger(m.today?.maintenance)).toBe(true);
    expect('energy' in m.today!).toBe(false); // today is a partial day
    expect(m.yesterday).toEqual({ kcal: 2170, energy: energyBand(2170, m.today!.maintenance!) });
  });

  it('today figures match the dashboard exactly; the engine ones, no longer on the page, match the model', () => {
    seedHistory();
    const m = buildMetabolicBlock(NOW);
    const vm = buildDashboard(NOW, { weights: m.weights, kcal: m.kcal, phase: m.phase ?? null });
    const { engine, validation } = summarize(buildSeries(m.weights, m.kcal, TODAY));
    expect(m.today?.status).toBe(vm.status);
    expect(m.today?.maintenance).toBe(Math.round(vm.maintenance!.value));
    expect(m.today?.trendKgWeek).toBe(Number(vm.trendKgWeek!.toFixed(2)));
    expect(m.today!.trendKgWeek!).toBeLessThan(0);
    expect(m.today?.engine).toBe(Math.round(engine!.tdee));
    expect(validation).not.toBeNull();
    expect(m.today?.engineVerdict).toBe(validation!.verdict);
    expect(m.today?.maintenanceRange).toBe(Math.round((vm.maintenance!.hi! - vm.maintenance!.lo!) / 2));
    expect(m.refDate).toBe(TODAY);
    expect(m.today!.maintenanceRange!).toBeGreaterThan(0);
    expect(m.today?.engineRange).toBe(Math.round((engine!.hi80 - engine!.lo80) / 2));
    const v = validation!;
    const best = Math.min(v.maeB1, v.maeB2);
    expect(m.today?.maeEngine).toBe(Number(v.maeEngine.toFixed(2)));
    expect(m.today?.maeBaseline).toBe(Number(best.toFixed(2)));
    expect(m.today?.improvementPct).toBe(Number(((1 - v.maeEngine / best) * 100).toFixed(1)));
    expect(m.yesterday).toEqual(vm.yesterday);
    // 28 days back incl. today: weigh-in on every day with i % 4 !== 1 → 21 of 28.
    expect(m.today?.weighIns28).toBe(21);
    expect(m.v).toBe(1);
  });

  it('calibrated but too short for a backtest: trend + engine, no verdict', () => {
    const weightLog = [];
    const dailyLog = [];
    for (let i = 19; i >= 0; i--) {
      weightLog.push({ date: dayIso(-i), kg: 84.2 - 0.05 * (19 - i), ts: NOW - i * 86_400_000 });
      if (i > 0) dailyLog.push({ dateISO: dayIso(-i), kcal: 2050, protein: 150, ts: NOW - i * 86_400_000 });
    }
    useProgresStore.setState({ weightLog } as never);
    useNutritionStore.setState({ dailyLog } as never);
    const m = buildMetabolicBlock(NOW);
    expect(m.today?.status).toBe('Provizoriu');
    expect(typeof m.today?.trendKgWeek).toBe('number');
    expect(Number.isInteger(m.today?.engine)).toBe(true);
    expect(m.today?.engineVerdict).toBeUndefined();
    expect(m.today?.maeEngine).toBeUndefined();
    expect(m.today?.improvementPct).toBeUndefined();
    expect(m.yesterday).toEqual({ kcal: 2050, energy: energyBand(2050, m.today!.maintenance!) });
    expect(m.today?.weighIns28).toBe(20);
  });

  it('dedup keeps the latest write of a date; the 365-day window drops older days', () => {
    h.authState.mockReturnValue({ uid: UID });
    useProgresStore.setState({
      weightLog: [
        { date: dayIso(-365), kg: 95.2, ts: NOW - 365 * 86_400_000 },
        { date: dayIso(-364), kg: 95.06, ts: NOW - 364 * 86_400_000 },
        { date: dayIso(-3), kg: 87.1, ts: NOW - 3 * 86_400_000 },
        { date: dayIso(-3), kg: 86.94, ts: NOW - 3 * 86_400_000 + 3_600_000 },
        { date: dayIso(2), kg: 86.0, ts: NOW },
      ],
    } as never);
    useNutritionStore.setState({
      dailyLog: [
        { dateISO: dayIso(-3), kcal: 2240.4, protein: null, ts: NOW - 3 * 86_400_000 },
        { dateISO: dayIso(-2), kcal: null, protein: 160, ts: NOW - 2 * 86_400_000 },
      ],
    } as never);
    const m = buildMetabolicBlock(NOW);
    expect(m.weights).toEqual([[dayIso(-364), 95.1], [dayIso(-3), 86.9]]);
    expect(m.kcal).toEqual([[dayIso(-3), 2240]]);
    expect(m.today?.status).toBe('Calibrare');
    expect(m.today?.maintenance).toBeUndefined();
    expect('energy' in m.today!).toBe(false);
    expect(m.today?.trendKgWeek).toBeUndefined();
    expect(m.today?.engine).toBeUndefined();
    expect(m.today?.engineVerdict).toBeUndefined();
    expect(m.today?.weighIns28).toBe(1);
    expect(m.today?.maintenanceRange).toBeUndefined();
    expect(m.today?.engineRange).toBeUndefined();
    expect(m.today?.maeBaseline).toBeUndefined();
    expect(m.yesterday).toBeUndefined();
  });

  it('empty logs → empty lists, Calibrare, never throws', () => {
    const m = buildMetabolicBlock(NOW);
    expect(m).toMatchObject({ v: 1, weights: [], kcal: [], today: { status: 'Calibrare', weighIns28: 0 } });
    expect(Object.keys(m.today!).sort()).toEqual(['official', 'status', 'weighIns28']);
    expect(m.yesterday).toBeUndefined();
  });

  it('private metabolic events suspend live B2 in TRANSITION and NEVER leak into the public feed', () => {
    seedHistory();
    useNutritionStore.getState().addMetabolicEvent(dayIso(-3), 'medication_change');
    useNutritionStore.getState().addMetabolicEvent(dayIso(-2), 'creatine_start');
    const m = buildMetabolicBlock(NOW);
    expect(m.today?.regime).toBe('TRANSITION');
    expect(m.today?.maintenance).toBeUndefined();
    expect(m.yesterday).toBeUndefined();
    expect(m.today?.lastStableMaintenance?.asOfDate).toBe(dayIso(-4));
    expect(Number.isInteger(m.today?.lastStableMaintenance?.value)).toBe(true);
    // Strict privacy invariant: zero event kinds, IDs, or labels in serialized public feed.
    const raw = JSON.stringify(m);
    expect(raw).not.toMatch(/creatine|medication|reverse|illness|travel_deload|metabolicEvents/i);
  });
});

describe('metabolic block — clean input + honest status (each flag on its own)', () => {
  const on = (...flags: string[]) => localStorage.setItem('_devFlags', JSON.stringify(Object.fromEntries(
    ['metabolic_clean_input_v1', 'metabolic_honest_status_v1'].map((f) => [f, flags.includes(f)]))));
  beforeEach(() => on());
  const dashboard = (m: unknown) => {
    const r = readFeed(JSON.parse(JSON.stringify({ v: 1, ts: NOW, metabolic: m })));
    if (r.kind !== 'ok') throw new Error(r.kind);
    return buildDashboard(r.ts, r.m);
  };

  it('off: no marker, a slip still goes through; on clean data the cleaning changes nothing', () => {
    seedHistory();
    const before = buildMetabolicBlock(NOW);
    expect(before.today).not.toHaveProperty('official');
    on('metabolic_clean_input_v1');
    expect(buildMetabolicBlock(NOW)).toEqual(before);
  });

  it('a slip is left out of the feed and stays in the log', () => {
    seedHistory();
    const clean = buildMetabolicBlock(NOW).today!.maintenance!;
    useProgresStore.setState((st) => ({ weightLog: st.weightLog.map((w) => (w.date === dayIso(-3) ? { ...w, kg: 93.9 } : w)) }));
    const slipped = buildMetabolicBlock(NOW).today!.maintenance;
    on('metabolic_clean_input_v1');
    const m = buildMetabolicBlock(NOW);
    expect(m.weights.some(([d]) => d === dayIso(-3))).toBe(false);
    expect(Math.abs(m.today!.maintenance! - clean)).toBeLessThan(60);
    expect(slipped).not.toBe(m.today!.maintenance);
    expect(useProgresStore.getState().weightLog.some((w) => w.kg === 93.9)).toBe(true);
  });

  it('a declared change: nothing but the hold is published, and the page shows the same', () => {
    seedHistory();
    useNutritionStore.getState().addMetabolicEvent(dayIso(-3), 'medication_change');
    on('metabolic_honest_status_v1');
    const m = buildMetabolicBlock(NOW);
    expect(m.today).toMatchObject({ official: 1, regime: 'TRANSITION' });
    for (const k of ['maintenance', 'trendKgWeek', 'engine', 'engineRange']) expect(m.today).not.toHaveProperty(k);
    expect(JSON.stringify(m)).not.toMatch(/medication|metabolicEvents/i);
    const vm = dashboard(m);
    expect(vm.hold?.lastStable).toEqual(m.today!.lastStableMaintenance);
    expect([vm.maintenance, vm.trendKgWeek, vm.yesterday]).toEqual([null, null, null]);
  });

  it('a deleted event holds nothing; page and feed agree on number and status', () => {
    seedHistory();
    useNutritionStore.getState().addMetabolicEvent(dayIso(-3), 'illness');
    useNutritionStore.getState().removeMetabolicEvent(useNutritionStore.getState().metabolicEvents![0]!.id);
    on('metabolic_honest_status_v1');
    const m = buildMetabolicBlock(NOW);
    const vm = dashboard(m);
    expect(vm.hold).toBeNull();
    expect(vm.maintenance?.value).toBe(m.today!.maintenance);
    expect(vm.status).toBe(m.today!.status);
  });
});

describe('metabolic opt-in — publish', () => {
  it('turning it ON publishes the block; turning it OFF removes it on the next publish', async () => {
    seedSignedIn();
    seedHistory();
    const { db } = emulatedDb(null);
    expect(await publishDesktopFeed()).toBe(true);
    expect(db.feed && 'metabolic' in db.feed).toBe(false);

    expect(await setFeedMetabolic(true)).toBe(true);
    expect(db.metabolic).toBe(true);
    expect(isFeedMetabolicOn()).toBe(true);
    expect((db.feed as { metabolic?: { weights: unknown[] } }).metabolic?.weights.length).toBeGreaterThan(40);

    expect(await setFeedMetabolic(false)).toBe(true);
    expect(db.metabolic).toBeNull();
    expect(isFeedMetabolicOn()).toBe(false);
    expect('metabolic' in (db.feed as object)).toBe(false);
    expect(JSON.stringify(db.feed)).not.toMatch(/"weights":/);
  });

  it('OFF on another device wins over this device cache', async () => {
    seedSignedIn();
    seedHistory();
    cacheMetabolicOn();
    const { db } = emulatedDb(null);
    expect(await publishDesktopFeed()).toBe(true);
    expect('metabolic' in (db.feed as object)).toBe(false);
    expect(isFeedMetabolicOn()).toBe(false);
  });

  it('ON on another device is picked up by this device publish', async () => {
    seedSignedIn();
    seedHistory();
    const { db } = emulatedDb(true);
    await publishDesktopFeed();
    expect((db.feed as { metabolic?: unknown }).metabolic).toBeDefined();
  });

  it('a refused setting write changes nothing', async () => {
    seedSignedIn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 401, json: async () => null } as Response);
    expect(await setFeedMetabolic(true)).toBe(false);
    expect(isFeedMetabolicOn()).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('no-op without the feed', async () => {
    h.userPath.mockReturnValue(`users/${UID}`);
    h.authState.mockReturnValue({ uid: UID });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await setFeedMetabolic(true)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('metabolic opt-in — consent failures (Codex review 12-16)', () => {
  it('a failed consent read never falls back to a cached ON', async () => {
    seedSignedIn();
    seedHistory();
    cacheMetabolicOn();
    const { db } = emulatedDb(true, { failGet: true });
    expect(await publishDesktopFeed()).toBe(true);
    expect('metabolic' in (db.feed as object)).toBe(false);
  });

  it('OFF is ONE root multi-path PATCH of consent + public block', async () => {
    seedSignedIn();
    seedHistory();
    const { db, fetchSpy } = emulatedDb(true);
    await publishDesktopFeed();
    expect((db.feed as { metabolic?: unknown }).metabolic).toBeDefined();
    fetchSpy.mockClear();
    expect(await setFeedMetabolic(false)).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toBe(`${DB_URL}/.json?auth=id-token-abc`);
    expect((init as RequestInit).method).toBe('PATCH');
    expect(db.metabolic).toBeNull();
    expect('metabolic' in (db.feed as object)).toBe(false);
    expect(localStorage.getItem('andura-desktop-feed-metabolic-revoke')).toBeNull();
  });

  it('a failed OFF is remembered, never re-publishes the block, and is retried on the next publish', async () => {
    seedSignedIn();
    seedHistory();
    cacheMetabolicOn();
    const { db } = emulatedDb(true, { failPatch: 2 });
    db.feed = { v: 1, ts: 1, metabolic: { v: 1, weights: [['2026-12-01', 84]] } };
    expect(await setFeedMetabolic(false)).toBe(false);
    expect(isFeedMetabolicOn()).toBe(false);
    expect(localStorage.getItem('andura-desktop-feed-metabolic-revoke')).not.toBeNull();
    // Retry fails again: the publish still goes out WITHOUT the block (server consent still true).
    expect(await publishDesktopFeed()).toBe(true);
    expect(db.patches).toBe(2);
    expect('metabolic' in (db.feed as object)).toBe(false);
    expect(db.metabolic).toBe(true);
    // Next publish: the revoke lands, the flag clears.
    expect(await publishDesktopFeed()).toBe(true);
    expect(db.patches).toBe(3);
    expect(db.metabolic).toBeNull();
    expect(localStorage.getItem('andura-desktop-feed-metabolic-revoke')).toBeNull();
    expect('metabolic' in (db.feed as object)).toBe(false);
  });
});
