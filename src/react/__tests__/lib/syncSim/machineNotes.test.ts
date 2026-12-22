// The user's machine settings follow the account, never another one.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const MIN = 60_000;
const KEY = 'dp-machine-notes';
const PRESS = { 'none|Machine Shoulder Press': { note: 'scaun 4, spatar 2' } };
const FLY = { 'none|Pec Deck / Cable Fly': { note: 'brate la 3' } };
const get = (d: Device) => sim.on(d, (m) => m.db.get(KEY));
const set = (d: Device, v: unknown) => sim.on(d, (m) => m.db.set(KEY, v));

it('a note reaches the other phone, a removed one stays removed, another account gets nothing', async () => {
  sim = new Sim(1, Date.parse('2026-12-22T07:00:00Z')); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  const b = await sim.addDevice('b');
  await sim.advance(MIN);
  await set(a, { ...PRESS, ...FLY });
  await sim.advance(5 * MIN);
  expect(await get(b)).toEqual({ ...PRESS, ...FLY });
  await set(b, PRESS);
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await get(d)).toEqual(PRESS);
  await sim.signOut(a);
  await sim.signIn(a, 'uid-b');
  await sim.advance(10 * MIN);
  expect((await get(a)) ?? null).toBeNull();
});
