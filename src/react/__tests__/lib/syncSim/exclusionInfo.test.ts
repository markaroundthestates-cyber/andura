// When and from where an exercise was excluded, across phones (founder 2026-12-22). The list
// stays a string[] for older versions; the records live in a key those never touch.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-22T07:00:00Z');
const MIN = 60_000;
const LIST = 'wv2-equipment-missing-exercises';
const INFO = 'wv2-exclusion-info';
const SLASH = 'Pec Deck / Cable Fly';
const both = (d: Device) => sim.on(d, (m) => ({ list: m.db.get(LIST) ?? [], info: Object.keys(m.db.get(INFO) ?? {}) }));

/** The list as a phone on an older version writes it: the list alone, its records untouched. */
function olderPhoneWrites(list: string[], ts: number): void {
  const path = 'users/uid-sim';
  sim.server.patch(path, { [`_lww_${LIST}`]: { ts, v: list }, [LIST]: list });
}

it('a record reaches the other phone (a name with "/" too) and goes with the exclusion', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  const b = await sim.addDevice('b');
  await sim.advance(MIN);
  await sim.on(a, (m) => { m.gear.addMissingEquipmentExercise(SLASH, 'workout'); m.gear.addMissingEquipmentExercise('Leg Press', 'library'); });
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await both(d)).toEqual({ list: [SLASH, 'Leg Press'], info: [SLASH, 'Leg Press'] });
  expect((await sim.on(b, (m) => m.gear.getExclusionInfo()))[SLASH]!.src).toBe('workout');
  await sim.on(b, (m) => m.gear.removeMissingEquipmentExercise(SLASH));
  await sim.advance(5 * MIN);
  await sim.restart(a);
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await both(d)).toEqual({ list: ['Leg Press'], info: ['Leg Press'] });
});

it('an older phone takes one off: the record goes on every phone; its own exclusion has none', async () => {
  sim = new Sim(2, T0); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.on(a, (m) => { m.gear.addMissingEquipmentExercise(SLASH, 'workout'); m.gear.addMissingEquipmentExercise('Leg Press', 'library'); });
  await sim.advance(MIN);
  const b = await sim.addDevice('b');
  await sim.advance(MIN);
  olderPhoneWrites(['Leg Press', 'Hip Thrust'], Date.now());
  await sim.advance(10 * MIN);
  for (const d of [a, b]) expect(await both(d)).toEqual({ list: ['Leg Press', 'Hip Thrust'], info: ['Leg Press'] });
  expect(JSON.stringify(sim.server.get(`users/uid-sim/_lww_${INFO}`))).not.toContain('Pec Deck');
  // Excluded there again: no date from the time before.
  olderPhoneWrites(['Leg Press', 'Hip Thrust', SLASH], Date.now());
  await sim.advance(10 * MIN);
  for (const d of [a, b]) expect(await both(d)).toEqual({ list: ['Leg Press', 'Hip Thrust', SLASH], info: ['Leg Press'] });
});

it('another account on the phone gets neither the list nor the records', async () => {
  sim = new Sim(3, T0); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.on(a, (m) => m.gear.addMissingEquipmentExercise('Leg Press', 'workout'));
  await sim.advance(MIN);
  await sim.signOut(a);
  await sim.signIn(a, 'uid-b');
  await sim.advance(10 * MIN);
  expect(await both(a)).toEqual({ list: [], info: [] });
  expect(JSON.stringify(sim.server.get('users/uid-b') ?? {})).not.toContain('Leg Press');
});
