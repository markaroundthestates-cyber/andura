// Review 12-22: a reinstalled phone whose first read failed, where the user recorded a pain, a
// missing machine or a gym before the next read: that one entry replaced all of the account's.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-22T07:00:00Z');
const MIN = 60_000;

type Write = Parameters<Sim['on']>[1];
/** The account holds `before`; `early` is done on a new phone that has not read it yet. */
async function reinstall(before: Write, early: Write, skew = 0): Promise<[Device, Device]> {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.on(a, before);
  await sim.advance(MIN);
  sim.failGet = (d) => d.id === 'b';
  const b = await sim.addDevice('b', skew);
  await sim.advance(5000);
  await sim.on(b, early);
  await sim.advance(5000);
  sim.failGet = () => false;
  await sim.advance(5 * MIN);
  return [a, b];
}
const pin = (ts: number) => ({ region: 'umar', pinnedTs: ts });

// A clock behind makes the phone's write the older one: the account's copy must not replace it either.
it.each([0, -3_600_000])('pains recorded in the account and on the new phone are all kept (clock %i ms off)', async (skew) => {
  const both = await reinstall((m) => m.db.set('dp-pain-memory', { 'Leg Press': pin(1) }), (m) => m.db.set('dp-pain-memory', { 'Lat Pulldown': pin(2) }), skew);
  for (const d of both) expect(await sim.on(d, (m) => m.db.get('dp-pain-memory'))).toEqual({ 'Leg Press': pin(1), 'Lat Pulldown': pin(2) });
  // Once they have met, the later write wins whole: a cleared pain stays cleared.
  await sim.on(both[1], (m) => m.db.set('dp-pain-memory', { 'Lat Pulldown': pin(2) }));
  await sim.advance(5 * MIN);
  for (const d of both) expect(await sim.on(d, (m) => m.db.get('dp-pain-memory'))).toEqual({ 'Lat Pulldown': pin(2) });
});

it('missing equipment, by type and by exercise', async () => {
  const both = await reinstall(
    (m) => { m.gear.saveMissingEquipment([], ['smith']); m.gear.addMissingEquipmentExercise('Leg Press'); },
    (m) => { m.gear.saveMissingEquipment([], ['gantere']); m.gear.addMissingEquipmentExercise('Lat Pulldown'); },
  );
  for (const d of both) {
    expect(await sim.on(d, (m) => [...m.gear.getMissingEquipment()].sort())).toEqual(['gantere', 'smith']);
    expect(await sim.on(d, (m) => [...m.gear.getMissingEquipmentExercises()].sort())).toEqual(['Lat Pulldown', 'Leg Press']);
  }
});

it('gyms with their stacks', async () => {
  const gym = (id: string, step: number) => ({ activeId: id, gyms: { [id]: { id, name: id, stacks: { cable: [step, 2 * step] } } } });
  const both = await reinstall((m) => m.db.set('dp-gyms', gym('gym_1', 5)), (m) => m.db.set('dp-gyms', gym('gym_2', 7)));
  for (const d of both) {
    expect(await sim.on(d, (m) => m.db.get('dp-gyms'))).toEqual({ activeId: 'gym_2', gyms: { ...gym('gym_1', 5).gyms, ...gym('gym_2', 7).gyms } });
  }
});

it('an item taken off after a push whose answer was lost does not come back', async () => {
  sim = new Sim(2, T0); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.advance(MIN);
  await sim.on(a, (m) => m.gear.saveMissingEquipment([], ['smith', 'gantere']));
  const net = sim.net;
  sim.net = { ...net, loseResponse: 1 };
  await sim.advance(5000);
  sim.net = net;
  await sim.on(a, (m) => m.gear.saveMissingEquipment(['smith', 'gantere'], ['smith']));
  await sim.advance(5 * MIN);
  expect(await sim.on(a, (m) => m.gear.getMissingEquipment())).toEqual(['smith']);
});
