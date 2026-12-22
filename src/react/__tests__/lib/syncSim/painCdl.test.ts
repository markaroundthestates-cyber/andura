// sync_pain_cdl_v1 (probe midweek1221): pain-cdl was device-local. A pain told on the phone
// excluded lifts there but not on the PC, and a "Nu ma mai doare" clear stayed on one device.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-17T05:30:00Z');
const PAIN = { type: 'pain', region: 'umar-drept', intensity: 2, ts: T0 - 3600e3 };
const LUMBAR = { type: 'pain', region: 'lombar', intensity: 3, ts: T0 - 7200e3 };
const CLEARED = { type: 'pain-cleared', region: 'umar-drept', ts: T0 + 60_000 };

it('reports told on two devices reach both, and a clear follows', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a');
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  await sim.on(a, (m) => m.db.set('pain-cdl', [PAIN]));
  await sim.on(b, (m) => m.db.set('pain-cdl', [LUMBAR]));
  await sim.advance(5 * 60_000);
  for (const d of [a, b]) expect(await sim.on(d, (m) => m.db.get('pain-cdl'))).toEqual([PAIN, LUMBAR]);

  await sim.on(a, (m) => m.db.set('pain-cdl', [CLEARED, ...m.db.get('pain-cdl')]));
  await sim.advance(10 * 60_000);
  for (const d of [a, b]) expect(await sim.on(d, (m) => m.db.get('pain-cdl'))).toEqual([CLEARED, PAIN, LUMBAR]);
});

it('flag off: the log stays on the device', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a');
  const b = await sim.addDevice('b');
  for (const d of [a, b]) await sim.on(d, () => localStorage.setItem('_devFlags', JSON.stringify({ sync_pain_cdl_v1: false })));
  await sim.advance(60_000);
  await sim.on(a, (m) => m.db.set('pain-cdl', [PAIN]));
  await sim.advance(5 * 60_000);
  expect(await sim.on(b, (m) => m.db.get('pain-cdl'))).toBeNull();
});

// dp_pain_clear_full_v1: pins are last-write-wins as a whole map and skips merge per exercise,
// so a phone that was offline during the clear used to bring both back.
it('a clear survives another phone that was offline and wrote its old pins later', async () => {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('a');
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  const { clearPainPin, getPainPins } = await import('../../../../engine/dp/painMemory.js');
  const { exercisePenaltyMap } = await import('../../../../engine/dp/exercisePain.js');
  const { contraindicatedGroupsFromPainCdl } = await import('../../../../engine/movementExclusion.js');
  const RDL = 'Romanian Deadlift';
  const pin = { region: 'lombar', intensity: 2, pinnedTs: T0 - 7200e3, substitute: 'Leg Curl' };
  await sim.on(a, (m) => {
    m.db.set('pain-cdl', [{ ...LUMBAR, ex: RDL }]);
    m.db.set('dp-pain-memory', { [RDL]: pin });
    m.db.set('dp-exercise-pain', { [RDL]: { skips: 3, lastSkipTs: T0 - 7200e3 } });
  });
  await sim.advance(5 * 60_000);
  await sim.setOnline(b, false);
  await sim.on(a, () => clearPainPin(RDL));
  await sim.advance(5 * 60_000);
  await sim.on(b, (m) => m.db.set('dp-pain-memory', { ...m.db.get('dp-pain-memory'), 'Leg Extension': { ...pin, region: 'genunchi-drept', pinnedTs: sim.now } }));
  await sim.setOnline(b, true);
  await sim.advance(10 * 60_000);
  for (const d of [a, b]) {
    expect(await sim.on(d, () => Object.keys(getPainPins()))).toEqual(['Leg Extension']);
    expect(await sim.on(d, () => exercisePenaltyMap(Date.now()))).toEqual({});
    expect(await sim.on(d, () => contraindicatedGroupsFromPainCdl(Date.now()))).toEqual([]);
  }
});
