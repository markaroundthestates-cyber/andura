// Audit 12-22: a reinstalled phone whose first read failed trained one session; what it learned
// from it was stamped newer than the account's and replaced everything learned before.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-07T07:00:00Z');
const lift = (mu: number, n: number) => ({ mu, sigma: 3, lastObsTs: T0, n });

it('what the account learned survives a phone that learned before its first read', async () => {
  sim = new Sim(1, T0); sim.install();
  const old = await sim.addDevice('old');
  await sim.advance(10_000);
  await sim.on(old, (m) => {
    m.db.set('dp-strength-posterior', { 'Lat Pulldown': lift(60, 30), 'Leg Press': lift(180, 25) });
    m.db.set('dp-learned-volume', { Chest: { mev: 8, mav: 14, n: 6 } });
  });
  await sim.advance(60_000);
  old.online = false;
  let down = true;
  sim.failGet = (d) => down && d.id === 'new';
  const phone = await sim.addDevice('new');
  await sim.advance(10_000);
  await sim.on(phone, (m) => {
    m.db.set('dp-strength-posterior', { 'Lat Pulldown': lift(40, 1), 'Pec Deck / Cable Fly': lift(30, 1) });
    m.db.set('dp-learned-volume', { Back: { mev: 9, mav: 15, n: 1 } });
  });
  down = false;
  await sim.advance(180_000);
  const next = await sim.addDevice('next');
  await sim.advance(60_000);
  for (const d of [phone, next]) {
    expect(await sim.on(d, (m) => [m.db.get('dp-strength-posterior'), m.db.get('dp-learned-volume')])).toEqual([
      { 'Lat Pulldown': lift(60, 30), 'Leg Press': lift(180, 25), 'Pec Deck / Cable Fly': lift(30, 1) },
      { Chest: { mev: 8, mav: 14, n: 6 }, Back: { mev: 9, mav: 15, n: 1 } },
    ]);
  }
  // From then on the newest whole copy wins again: what this phone forgets stays forgotten.
  await sim.on(phone, (m) => m.db.set('dp-learned-volume', { Back: { mev: 9, mav: 16, n: 2 } }));
  await sim.advance(180_000);
  for (const d of [phone, next]) expect(await sim.on(d, (m) => m.db.get('dp-learned-volume'))).toEqual({ Back: { mev: 9, mav: 16, n: 2 } });
});
