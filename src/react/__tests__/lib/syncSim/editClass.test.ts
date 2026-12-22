// Founder 2026-12-22: a class edited on one phone reaches the other, whichever syncs last.
import { afterEach, expect, it, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

const minutes = (d: Device) => sim.on(d, (m) => m.a.getState().sessions.map((c: { minutes: number }) => c.minutes));

it('the last edit of a class wins on both phones', async () => {
  sim = new Sim(1, Date.parse('2026-12-07T07:00:00Z'));
  sim.install();
  const a = await sim.addDevice('a');
  await onboard(sim, a);
  await sim.on(a, (m) => m.a.getState().logClass({ date: '2026-12-07', type: 'zumba', minutes: 60, weightKg: 60 }));
  await sim.advance(60_000);
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  expect(await minutes(b)).toEqual([60]);
  await sim.on(b, (m) => {
    const s = m.a.getState();
    s.updateSession(s.sessions[0]!.ts, { date: '2026-12-07', type: 'zumba', minutes: 40, weightKg: 60 });
  });
  // a, which has not seen the edit yet, logs another class: it holds changes of its own.
  await sim.on(a, (m) => m.a.getState().logClass({ date: '2026-12-07', type: 'step', minutes: 20, weightKg: 60 }));
  await sim.advance(180_000);
  for (const d of [a, b]) {
    await sim.restart(d);
    await sim.advance(60_000);
  }
  expect(await minutes(a)).toEqual([40, 20]);
  expect(await minutes(b)).toEqual([40, 20]);
});
