// Sync review 12-20: the first weigh-in / meal / class of an account whose push died with the
// app stayed on the phone until the next edit, because only a missing workout node was sent.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const wv2 = () => (sim.server.get('users/uid-sim/wv2') ?? {}) as any;

it('first entries made offline, then the app is killed: they reach the cloud at the next start', async () => {
  sim = new Sim(1, Date.parse('2026-12-07T07:00:00Z'));
  sim.install();
  const d = await sim.addDevice('apk');
  d.online = false;
  await onboard(sim, d);
  await sim.on(d, (m) => {
    m.p.getState().addWeightEntry({ kg: 80, date: '2026-12-07' });
    m.n.getState().setDailyKcal('2026-12-07', 2000);
    m.a.getState().logClass({ date: '2026-12-07', type: 'zumba', minutes: 45, weightKg: 80 });
  });
  await sim.advance(10_000);
  d.online = true;
  await sim.restart(d);
  await sim.advance(60_000);
  expect([wv2().progres?.data.weightLog?.length, wv2().nutrition?.data.dailyLog?.length, wv2().aerobic?.data.sessions?.length, wv2().onboarding?.data.completed])
    .toEqual([1, 1, 1, true]);

  // Deleted with the account on another device: an open app does not write it back.
  sim.server.root = {};
  await sim.advance(300_000);
  expect(wv2()).toEqual({});
});
