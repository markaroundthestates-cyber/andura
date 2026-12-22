// The answers to lift proposals follow the account: asked and answered once, not per phone.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const MIN = 60_000;
const KEY = 'dp-lift-proposals';
const YES = { swaps: [{ from: 'Overhead Triceps', to: 'Pec Deck / Cable Fly', at: 1797900000000 }], refused: [], refusals: 0, lastAt: 1797900000000 };
const NO = { ...YES, refused: ['Hammer Curl'], refusals: 1, lastAt: 1797900600000 };
const get = (d: Device) => sim.on(d, (m) => m.db.get(KEY));

it('an answer reaches the other phone, the later one wins, another account gets nothing', async () => {
  sim = new Sim(1, Date.parse('2026-12-22T07:00:00Z')); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  const b = await sim.addDevice('b');
  await sim.advance(MIN);
  await sim.on(a, (m) => m.db.set(KEY, YES));
  await sim.advance(5 * MIN);
  expect(await get(b)).toMatchObject({ swaps: YES.swaps });
  await sim.on(b, (m) => m.db.set(KEY, NO));
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await get(d)).toMatchObject({ refusals: 1, refused: ['Hammer Curl'] });
  await sim.signOut(a);
  await sim.signIn(a, 'uid-b');
  await sim.advance(10 * MIN);
  expect((await get(a)) ?? null).toBeNull();
});
