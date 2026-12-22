// 2026-12-22: the app no longer keeps illness or medication. Events of those two kinds leave
// the phone on load and the account on sync, an older phone cannot bring them back, and the
// forecasts already written stay as they are.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

const T0 = Date.parse('2026-12-07T07:00:00Z');
const ev = (kind: string, ts: number, extra = {}) => ({ id: `2026-12-01-${kind}-${ts}`, date: '2026-12-01', kind, ts, ...extra });
const KEPT = ev('creatine_start', 3);
const OLD = [ev('illness', 1), ev('medication_change', 2), KEPT, ev('illness', 4, { deletedAt: 5 })];
const forecasts = [{
  id: '2026-12-07|p1', createdAt: T0, origin: '2026-12-07', protocol: 1, model: 'v2.1', regime: 'TRANSITION',
  b2: { w0: 80.123, maintenance: 2400, path: [80.1, 80.05], shown: false },
}];
const stored = {
  'wv2-nutrition-store': JSON.stringify({ state: { dailyLog: [], metabolicEvents: OLD }, version: 0 }),
  'wv2-metabolic-store': JSON.stringify({ state: { forecasts, scores: [] }, version: 0 }),
};
type Cloud = { users: Record<string, { wv2: Record<string, { data: Record<string, unknown>; updatedAt: number }> }> };
const cloud = () => (sim.server.root as unknown as Cloud).users['uid-sim']!.wv2;
const held = () => JSON.stringify(cloud().nutrition);

it('illness and medication leave the phone and the account; the rest and the forecasts stay', async () => {
  sim = new Sim(1, T0);
  sim.install();
  const a = await sim.addDevice('a', 0, stored);
  const events = () => sim.on(a, (m) => m.n.getState().metabolicEvents);
  expect(await events()).toEqual([KEPT]);
  expect(await sim.on(a, () => localStorage.getItem('wv2-nutrition-store'))).not.toMatch(/illness|medication/);
  await sim.advance(120_000);
  expect(held()).toContain('creatine_start');
  expect(held()).not.toMatch(/illness|medication/);

  // An older phone sends them again.
  cloud().nutrition = { data: { dailyLog: [], metabolicEvents: OLD }, updatedAt: Date.now() };
  await sim.advance(900_000);
  expect(await events()).toEqual([KEPT]);
  expect(held()).not.toMatch(/illness|medication/);
  expect(await sim.on(a, () => JSON.parse(localStorage.getItem('wv2-metabolic-store')!).state.forecasts)).toEqual(forecasts);

  // Quiet afterwards: no push loop.
  const sent = sim.server.patches.length;
  await sim.advance(600_000);
  expect(sim.server.patches.length).toBe(sent);
});
