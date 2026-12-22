// Busy stations follow the account: the queue at his gym is the same on every phone.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const MIN = 60_000;
const KEY = 'dp-busy-stations';
const MARKS = { gym_a: { pulley: [1797900000000, 1798000000000], 'Leg Press': [1797900000000] } };

it('the marks reach the other phone, another account gets nothing', async () => {
  sim = new Sim(1, Date.parse('2026-12-22T07:00:00Z')); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  const b = await sim.addDevice('b');
  await sim.advance(MIN);
  await sim.on(a, (m) => m.db.set(KEY, MARKS));
  await sim.advance(5 * MIN);
  expect(await sim.on(b, (m) => m.db.get(KEY))).toEqual(MARKS);
  await sim.signOut(a);
  await sim.signIn(a, 'uid-b');
  await sim.advance(10 * MIN);
  expect((await sim.on(a, (m) => m.db.get(KEY))) ?? null).toBeNull();
});
