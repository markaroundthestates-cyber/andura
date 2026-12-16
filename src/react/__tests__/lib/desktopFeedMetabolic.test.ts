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
import { energyBand } from '../../../engine/metabolic/summary';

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

/** RTDB emulation: users/<uid>/feedMetabolic + feeds/<token>. */
function emulatedDb(serverOn: boolean | null) {
  const db: { metabolic: boolean | null; feed: Record<string, unknown> | null } = { metabolic: serverOn, feed: null };
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
    const path = String(u).replace(`${DB_URL}/`, '').split('.json')[0];
    const method = (init as RequestInit).method;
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
    expect(m.today?.energy).toBe(energyBand(1648, m.today!.maintenance!));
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
    expect(m.today?.energy).toBeUndefined();
  });

  it('empty logs → empty lists, Calibrare, never throws', () => {
    const m = buildMetabolicBlock(NOW);
    expect(m).toMatchObject({ v: 1, weights: [], kcal: [], today: { status: 'Calibrare' } });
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
