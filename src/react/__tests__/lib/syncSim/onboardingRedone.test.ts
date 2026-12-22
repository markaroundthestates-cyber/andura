// Audit 12-22: a reinstalled phone whose first read failed shows the onboarding again. Its new
// profile won whole, and the focus, the refusals and the target it never asked about were lost.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

it('onboarding redone before the first read keeps the answers it did not ask for', async () => {
  sim = new Sim(1, Date.parse('2026-12-07T07:00:00Z')); sim.install();
  const old = await sim.addDevice('old');
  await sim.on(old, (m) => {
    m.o.getState().setField('focusPreset', 'v-taper');
    m.o.getState().setField('refusedPatterns', ['lumbar']);
    m.o.getState().setField('age', 34);
  });
  const pickedAt = await sim.on(old, (m) => m.o.getState().data.focusPresetPickedAt);
  await onboard(sim, old);
  await sim.advance(60_000);
  old.online = false;
  let down = true;
  sim.failGet = (d) => down && d.id === 'new';
  const phone = await sim.addDevice('new');
  await sim.advance(10_000);
  await onboard(sim, phone);
  await sim.on(phone, (m) => m.o.setState({ data: { ...m.o.getState().data, experience: 'avansat' } }));
  down = false;
  await sim.advance(180_000);
  const next = await sim.addDevice('next');
  await sim.advance(60_000);
  for (const d of [phone, next]) {
    expect(await sim.on(d, (m) => m.o.getState().data)).toMatchObject({ focusPreset: 'v-taper', focusPresetPickedAt: pickedAt, refusedPatterns: ['lumbar'], experience: 'avansat' });
  }
});
