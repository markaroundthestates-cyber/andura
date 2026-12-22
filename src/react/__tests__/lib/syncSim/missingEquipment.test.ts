// "Missing equipment" types (Aparate lipsa) lived only on the phone (audit 2026-12-22).
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';
import * as adapter from '../../../../engine/schedule/scheduleAdapter.js';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-22T07:00:00Z');
const MIN = 60_000;
const start = (seed: number): void => { sim = new Sim(seed, T0); sim.install(); };

const KEY = 'wv2-missing-equipment';
const list = (d: Device) => sim.on(d, (m) => m.db.get(KEY));
/** The picker: opened now, saved with `next`. */
const pick = (d: Device, next: string[]) => sim.on(d, (m) => m.gear.saveMissingEquipment(m.gear.getMissingEquipment(), next));
const legacy = (ids: string[]) => ({ [KEY]: JSON.stringify(ids), 'data-owner-uid': 'uid-sim' });
const node = () => (sim.server.get('users/uid-sim') as Record<string, { ts: number; v?: string[] }>)[`_lww_${KEY}`];

it('a reinstall brings the list back; saving the picker untouched before that changes nothing', async () => {
  start(1);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await pick(a, ['bara-halterelor', 'smith']);
  await sim.advance(MIN);
  sim.failGet = (d) => d.id === 'b';
  const b = await sim.addDevice('b');
  await pick(b, []);
  await sim.advance(MIN);
  sim.failGet = () => false;
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await list(d)).toEqual(['bara-halterelor', 'smith']);
});

it('two devices: the later change wins, and an emptied list stays empty', async () => {
  start(2);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await pick(a, ['bara-halterelor', 'smith']);
  await sim.advance(MIN);
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  await pick(b, ['smith']);
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await list(d)).toEqual(['smith']);
  await sim.setOnline(a, false);
  await pick(a, []);
  await sim.setOnline(a, true);
  await sim.advance(5 * MIN);
  await sim.restart(b); await sim.advance(5 * MIN);
  for (const d of [a, b]) expect((await list(d)) ?? []).toEqual([]);
});

it('lists from before the sync are joined on every phone; a real change then removes', async () => {
  start(3);
  const a = await sim.addDevice('a', 0, legacy(['smith'])); await onboard(sim, a);
  await sim.advance(5 * MIN);
  const b = await sim.addDevice('b', 0, legacy(['gantere']));
  const c = await sim.addDevice('c', 0, legacy(['leg-press']));
  await sim.advance(10 * MIN);
  for (const d of [a, b, c]) expect([...(await list(d))].sort()).toEqual(['gantere', 'leg-press', 'smith']);
  const sent = sim.server.patches.length;
  await sim.advance(30 * MIN);
  expect(sim.server.patches.length).toBe(sent);
  await pick(a, ['smith']);
  await sim.advance(5 * MIN);
  for (const d of [a, b, c]) expect(await list(d)).toEqual(['smith']);
});

it('a list from before the sync does not undo a real change', async () => {
  start(4);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await pick(a, ['smith']);
  await sim.advance(MIN);
  const b = await sim.addDevice('b', 0, legacy(['gantere']));
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await list(d)).toEqual(['smith']);
});

it('an older version alongside neither loses the list nor is changed by it', async () => {
  start(5);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await pick(a, ['smith']);
  await sim.advance(MIN);
  const old = await sim.addDevice('old', 0, { ...legacy(['gantere']), _devFlags: JSON.stringify({ sync_lww_settings_v1: false }) });
  await sim.on(old, (m) => m.db.set('current-kcal', 2100));
  await sim.advance(10 * MIN);
  expect(await list(old)).toEqual(['gantere']);
  expect(await list(a)).toEqual(['smith']);
  expect(node()!.v).toEqual(['smith']);
});

it('another account on the phone does not get it', async () => {
  start(6);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await pick(a, ['smith']);
  await sim.advance(MIN);
  await sim.signOut(a);
  await sim.signIn(a, 'uid-b');
  await sim.on(a, (m) => m.p.getState().addWeightEntry({ kg: 60, date: '2026-12-22' }));
  await sim.advance(10 * MIN);
  expect((await list(a)) ?? []).toEqual([]);
  expect(JSON.stringify(sim.server.get('users/uid-b'))).not.toContain('smith');
});

it('the picker saves what was changed on it, over a list that arrived meanwhile', () => {
  localStorage.clear();
  adapter.setMissingEquipment(['smith', 'gantere']); // arrived after the picker opened with ['smith']
  adapter.saveMissingEquipment(['smith'], ['leg-press']);
  expect(adapter.getMissingEquipment()).toEqual(['gantere', 'leg-press']);
});

it('types and single exercises stay two lists: clearing one leaves the other', () => {
  localStorage.clear();
  adapter.addMissingEquipmentExercise('Leg Press');
  adapter.setMissingEquipment(['leg-press']);
  adapter.saveMissingEquipment(['leg-press'], []);
  expect(adapter.getMissingEquipmentExercises()).toEqual(['Leg Press']);
});
