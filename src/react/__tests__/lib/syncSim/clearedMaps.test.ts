// sync_lww_maps_v1 (audit 2026-12-21): a map entry cleared on one device stays cleared.
// Object-merged both ways, a cleared pain pin / readiness score came back from the other.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-07T07:00:00Z');
const PIN = { 'Romanian Deadlift': { region: 'lower_back', intensity: 3, pinnedTs: 1, substitute: 'Leg Curl' } };

it('a pain pin cleared on A does not come back from B', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a');
  await sim.on(a, (m) => m.db.set('dp-pain-memory', PIN));
  await sim.advance(60_000);
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  expect(await sim.on(b, (m) => m.db.get('dp-pain-memory'))).toEqual(PIN);
  await sim.on(a, (m) => { const all = m.db.get('dp-pain-memory'); delete all['Romanian Deadlift']; m.db.set('dp-pain-memory', all); });
  await sim.advance(10 * 60_000);
  for (const d of [a, b]) {
    const pins = await sim.on(d, (m) => m.db.get('dp-pain-memory'));
    expect(pins?.['Romanian Deadlift']).toBeUndefined();
  }
});

it('the winners of the retired A/B experiment, cleared to null on A, do not come back from B or on a new phone', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a');
  await sim.on(a, (m) => m.db.set('dp-nof1-preference', { 'Leg Press': { arm: 'volume', decidedTs: 1, slopeA: 2, slopeB: 1 } }));
  await sim.advance(60_000);
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  expect((await sim.on(b, (m) => m.db.get('dp-nof1-preference')))?.['Leg Press']?.arm).toBe('volume');
  await sim.on(a, (m) => m.db.set('dp-nof1-preference', null));
  await sim.advance(10 * 60_000);
  const c = await sim.addDevice('c');
  await sim.advance(60_000);
  for (const d of [a, b, c]) expect(await sim.on(d, (m) => m.db.get('dp-nof1-preference'))).toBeNull();
});

it('a deleted readiness score stays deleted on both', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a');
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  await sim.on(a, (m) => m.db.set('readiness', { '2026-12-07': 3 }));
  await sim.advance(120_000);
  expect(await sim.on(b, (m) => m.db.get('readiness'))).toEqual({ '2026-12-07': 3 });
  await sim.on(a, (m) => { const r = m.db.get('readiness'); delete r['2026-12-07']; m.db.set('readiness', r); });
  await sim.advance(10 * 60_000);
  for (const d of [a, b]) expect((await sim.on(d, (m) => m.db.get('readiness')))?.['2026-12-07']).toBeUndefined();
});

it('a device whose pins predate the sync keeps them on the first adopt (union)', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a');
  await sim.on(a, (m) => m.db.set('dp-pain-memory', PIN));
  await sim.advance(60_000);
  const b = await sim.addDevice('b');
  await sim.setOnline(b, false);
  // B's own pin, written before the key synced last-write-wins (no stamp for it yet).
  await sim.on(b, (m) => {
    m.db.set('dp-pain-memory', { 'Leg Press': { region: 'knee', intensity: 2, pinnedTs: 2, substitute: null } });
    const st = { ...(m.db.get('sync-lww-ts') ?? {}) }; delete st['dp-pain-memory']; m.db.set('sync-lww-ts', st);
  });
  await sim.setOnline(b, true);
  await sim.advance(5 * 60_000);
  for (const d of [a, b]) {
    const pins = await sim.on(d, (m) => m.db.get('dp-pain-memory'));
    expect(Object.keys(pins ?? {}).sort()).toEqual(['Leg Press', 'Romanian Deadlift']);
  }
});

// sync_onboarding_fields_v1 (audit 2026-12-21): the profile merges field by field.
it('goal changed offline on A and weight on B: both survive', async () => {
  const { onboard } = await import('./ops');
  sim = new Sim(2, T0); sim.install();
  const a = await sim.addDevice('a');
  await onboard(sim, a);
  await sim.advance(60_000);
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  await sim.setOnline(a, false); await sim.setOnline(b, false);
  await sim.on(a, (m) => m.o.getState().setField('goal', 'slabire'));
  await sim.advance(60_000);
  await sim.on(b, (m) => m.o.getState().setField('weight', 80));
  await sim.advance(60_000);
  await sim.setOnline(a, true); await sim.setOnline(b, true);
  await sim.advance(10 * 60_000);
  for (const d of [a, b]) {
    const x = await sim.on(d, (m) => m.o.getState().data);
    expect({ goal: x.goal, weight: x.weight }).toEqual({ goal: 'slabire', weight: 80 });
  }
});
