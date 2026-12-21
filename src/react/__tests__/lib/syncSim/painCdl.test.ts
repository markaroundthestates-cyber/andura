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
