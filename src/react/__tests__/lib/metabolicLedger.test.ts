// The forecast ledger in the app: waits for the cloud, writes once, the first write wins
// on every device, follows the account out, never reaches the public feed or the plan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_STORAGE_KEYS } from '../../../auth.js';
import { isLedgerDue, ledgerProgress, runMetabolicLedger } from '../../lib/metabolicLedger';
import { buildMetabolicBlock } from '../../lib/desktopFeedMetabolic';
import { planFingerprint } from '../../lib/planCache';
import { resetInMemoryStores } from '../../lib/resetStores';
import { SYNCED_WV2_NODES, __resetStoreSyncForTest, hydrateStoresFromCloud, stopStoreSyncSubscriptions } from '../../lib/storeSync';
import { useMetabolicStore } from '../../stores/metabolicStore';
import { useNutritionStore } from '../../stores/nutritionStore';
import { useProgresStore } from '../../stores/progresStore';
import type { MetabolicForecast } from '../../../engine/metabolic';

const UID = 'ledger-uid';
const at = (iso: string, h = 9): number => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!, h).getTime();
};
const iso = (base: string, n: number): string => {
  const d = new Date(`${base}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const ORIGIN = '2026-12-21';

/** 80 days up to the origin and `after` days past it. Values shaped like a real cut. */
function seed(after = 0): void {
  const weightLog = [];
  const dailyLog = [];
  for (let i = -80; i <= after; i++) {
    const date = iso(ORIGIN, i);
    if (i % 2 === 0) weightLog.push({ date, kg: Math.round((80 - 0.06 * i + (i % 4 === 0 ? 0.3 : -0.3)) * 10) / 10, ts: at(date, 7) });
    dailyLog.push({ dateISO: date, kcal: 1400 + (i % 3) * 60, protein: null, ts: at(date, 22) });
  }
  useProgresStore.setState({ weightLog } as never);
  useNutritionStore.setState({ dailyLog, metabolicEvents: [] } as never);
}

let cloud: Record<string, unknown> = {};
let failing = new Set<string>();
beforeEach(() => {
  localStorage.clear();
  __resetStoreSyncForTest();
  resetInMemoryStores();
  cloud = {};
  failing = new Set();
  localStorage.setItem(AUTH_STORAGE_KEYS.uid, UID);
  localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'fake');
  localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 3_600_000));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const node = /wv2\/(\w+)/.exec(url)?.[1] ?? '';
    if (failing.has(node)) return { ok: false, status: 500, json: async () => null } as Response;
    return { ok: true, json: async () => cloud[node] ?? null } as Response;
  }));
});
afterEach(() => {
  stopStoreSyncSubscriptions();
  __resetStoreSyncForTest();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('writing', () => {
  it('waits for the cloud copy, then writes once', async () => {
    seed(1);
    const now = at('2026-12-22');
    expect(isLedgerDue(now)).toBe(true);
    expect(runMetabolicLedger(now)).toBe(false); // nothing read yet
    failing.add('nutrition');
    await hydrateStoresFromCloud();
    expect(runMetabolicLedger(now)).toBe(false); // the food could not be read
    failing.clear();
    await hydrateStoresFromCloud();
    expect(runMetabolicLedger(now)).toBe(true);
    const [f] = useMetabolicStore.getState().forecasts;
    expect(f).toMatchObject({ id: '2026-12-21|p1', origin: ORIGIN, regime: 'STABLE' });
    expect(f!.v2!.mean).toHaveLength(14);
    expect(runMetabolicLedger(now)).toBe(false);
    expect(ledgerProgress(now)).toEqual({ done: 0, needed: 12 });
  });

  it('uses nothing from after the origin, not even for cleaning, and is never rewritten', async () => {
    await hydrateStoresFromCloud();
    seed(0);
    runMetabolicLedger(at('2026-12-22'));
    const { createdAt: _a, ...clean } = useMetabolicStore.getState().forecasts[0]!;
    useMetabolicStore.getState().reset();
    seed(2);
    useProgresStore.setState((s) => ({ weightLog: s.weightLog.map((w) => (w.date > ORIGIN ? { ...w, kg: 60 } : w)) }));
    useNutritionStore.getState().addMetabolicEvent('2026-12-22', 'reverse_start');
    runMetabolicLedger(at('2026-12-23'));
    const { createdAt: _b, ...late } = useMetabolicStore.getState().forecasts[0]!;
    expect(late).toEqual(clean);
    const before = JSON.stringify(useMetabolicStore.getState().forecasts);
    useProgresStore.setState((s) => ({ weightLog: s.weightLog.map((w) => ({ ...w, kg: w.kg + 3 })) }));
    runMetabolicLedger(at('2026-12-23', 20));
    expect(JSON.stringify(useMetabolicStore.getState().forecasts)).toBe(before);
  });

  it('scores the window once it is closed, with the next forecast written on its own day', async () => {
    await hydrateStoresFromCloud();
    seed(0);
    runMetabolicLedger(at('2026-12-22'));
    seed(17);
    expect(isLedgerDue(at('2026-12-30'))).toBe(false);
    expect(runMetabolicLedger(at('2027-01-07'))).toBe(true);
    const { scores, forecasts } = useMetabolicStore.getState();
    expect(scores).toHaveLength(1);
    expect(scores[0]!.weighIns).toHaveLength(7);
    expect(scores[0]!.intake).toHaveLength(14);
    expect(forecasts).toHaveLength(1); // 2027-01-04 was not written in time: no late forecast
    expect(ledgerProgress(at('2027-01-07'))).toEqual({ done: 1, needed: 12 });
  });

  it('food stopped after the forecast and came back before the scoring: every weigh-in counts', async () => {
    await hydrateStoresFromCloud();
    seed(0);
    runMetabolicLedger(at('2026-12-22'));
    const written = JSON.stringify(useMetabolicStore.getState().forecasts);
    seed(17);
    useNutritionStore.setState((s) => ({ dailyLog: s.dailyLog.filter((d) => d.dateISO <= ORIGIN || d.dateISO >= '2027-01-06') }));
    expect(runMetabolicLedger(at('2027-01-07'))).toBe(true);
    const { scores, forecasts } = useMetabolicStore.getState();
    expect(scores[0]!.weighIns).toHaveLength(7);
    expect(ledgerProgress(at('2027-01-07'))).toEqual({ done: 1, needed: 12 });
    expect(JSON.stringify(forecasts)).toBe(written);
  });

  it('off, or without the rules it relies on: nothing', async () => {
    await hydrateStoresFromCloud();
    seed(0);
    for (const flag of ['metabolic_forecast_ledger_v1', 'metabolic_clean_input_v1', 'metabolic_honest_status_v1']) {
      localStorage.setItem('_devFlags', JSON.stringify({ [flag]: false }));
      expect(runMetabolicLedger(at('2026-12-22'))).toBe(false);
    }
    expect(useMetabolicStore.getState().forecasts).toEqual([]);
  });
});

describe('account and sync', () => {
  const f = (createdAt: number, w0: number): MetabolicForecast => ({
    id: '2026-12-21|p1', createdAt, origin: ORIGIN, protocol: 1, model: 'v2.1', regime: 'STABLE',
    b2: { w0, maintenance: 1800, path: [w0], shown: true },
  });
  it.each([[100, 200, 80], [200, 100, 90]])('two devices, same window: the first write wins (local %i, cloud %i)', async (mine, theirs, kept) => {
    useMetabolicStore.setState({ forecasts: [f(mine, 80)], scores: [] });
    cloud.metabolic = { updatedAt: 300, data: { forecasts: [f(theirs, 90)] } }; // RTDB drops the empty scores
    await hydrateStoresFromCloud();
    expect(useMetabolicStore.getState().forecasts.map((x) => x.b2!.w0)).toEqual([kept]);
    expect(useMetabolicStore.getState().scores).toEqual([]);
  });
  it('a score without weigh-ins survives the cloud dropping its empty lists', async () => {
    cloud.metabolic = { updatedAt: 1, data: { forecasts: { 0: f(1, 80) }, scores: { 0: { id: '2026-12-21|p1', createdAt: 2, adjusting: false } } } };
    await hydrateStoresFromCloud();
    expect(ledgerProgress(at('2027-01-10'))).toEqual({ done: 0, needed: 12 });
    expect(isLedgerDue(at('2027-01-12'))).toBe(false);
  });
  it('leaves with the account, is wiped by a reset, stays out of the feed and the plan', async () => {
    expect(SYNCED_WV2_NODES).toContain('wv2/metabolic');
    seed(0);
    const now = at('2026-12-22');
    const feed = JSON.stringify(buildMetabolicBlock(now));
    const plan = (): string | null => { useMetabolicStore.setState({ scores: [] }); return planFingerprint(); };
    const before = plan();
    useMetabolicStore.setState({ forecasts: [f(1, 80)] });
    expect(planFingerprint()).toBe(before);
    expect(JSON.stringify(buildMetabolicBlock(now))).toBe(feed);
    resetInMemoryStores();
    expect(useMetabolicStore.getState().forecasts).toEqual([]);
  });
});
