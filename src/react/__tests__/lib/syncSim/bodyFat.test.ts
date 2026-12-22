// Manual body fat: the newer edit wins on every device, and a cleared one stays cleared.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-22T07:00:00Z');
const MIN = 60_000;
const start = (seed: number): void => { sim = new Sim(seed, T0); sim.install(); };

const bf = (d: Device) => sim.on(d, (m) => m.db.get('bf-override'));
const setBf = (d: Device, v: number | null) => sim.on(d, (m) => m.db.set('bf-override', v));
const legacy = (v: number) => ({ 'bf-override': JSON.stringify(v), 'data-owner-uid': 'uid-sim' });
const OLD = { _devFlags: JSON.stringify({ sync_lww_settings_v1: false }) };

it('an edit reaches the other device, the newer one wins, a cleared one stays cleared', async () => {
  start(1);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await setBf(a, 17.5);
  await sim.advance(MIN);
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  expect(await bf(b)).toBe(17.5);
  await setBf(b, 15.8);
  await sim.advance(5 * MIN);
  expect(await bf(a)).toBe(15.8);
  await sim.setOnline(a, false);
  await setBf(a, 16.4);
  await sim.advance(MIN);
  await setBf(b, null);
  await sim.advance(MIN);
  await sim.setOnline(a, true);
  await sim.advance(5 * MIN);
  await sim.restart(a); await sim.restart(b); await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await bf(d)).toBeNull();
  const c = await sim.addDevice('c'); await sim.advance(5 * MIN);
  await sim.restart(c); await sim.advance(5 * MIN);
  expect(await bf(c)).toBeNull();
});

it('a reinstall whose first read fails gets it on the next one', async () => {
  start(2);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await setBf(a, 17.5);
  await sim.advance(MIN);
  sim.failGet = (d) => d.id === 'b';
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  sim.failGet = () => false;
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await bf(d)).toBe(17.5);
});

it('two values from before the write times: each device keeps its own, the next edit wins', async () => {
  start(3);
  const a = await sim.addDevice('a', 0, legacy(17.5)); await onboard(sim, a);
  await sim.advance(5 * MIN);
  const b = await sim.addDevice('b', 0, legacy(22.3));
  await sim.advance(10 * MIN);
  expect([await bf(a), await bf(b)]).toEqual([17.5, 22.3]);
  await setBf(a, 16.9);
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await bf(d)).toBe(16.9);
});

it('an older version alongside: it still reads the plain value, and undoes neither an edit nor a clear', async () => {
  start(4);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await setBf(a, 17.5);
  await sim.advance(MIN);
  const old = await sim.addDevice('old', 0, OLD); await sim.advance(MIN);
  expect(await bf(old)).toBe(17.5);
  await setBf(a, null);
  await sim.advance(5 * MIN);
  await sim.on(old, (m) => m.db.set('current-kcal', 2100)); // sends its whole document
  await sim.advance(5 * MIN);
  await sim.restart(a); await sim.advance(5 * MIN);
  expect(await bf(a)).toBeNull();
  expect(await bf(old)).toBe(17.5);
});

it('another account on the phone does not get it', async () => {
  start(5);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await setBf(a, 17.5);
  await sim.advance(MIN);
  await sim.on(a, (m) => m.auth.signOut());
  await sim.signIn(a, 'uid-b');
  await sim.on(a, (m) => m.p.getState().addWeightEntry({ kg: 60, date: '2026-12-22' }));
  await sim.advance(10 * MIN);
  expect(await bf(a)).toBeNull();
  expect(JSON.stringify(sim.server.get('users/uid-b'))).not.toContain('17.5');
});
