// Random use of one account on 2-3 devices over the real sync code (see sim.ts). Every
// seed is replayable: SIM_SEEDS=200 widens the search, SIM_ONLY=17 replays one seed.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, BAD_NET, CLEAN_NET } from './sim';
import { ALL_OPS, doOp, newOracle, check, onboard, type Oracle } from './ops';

vi.setConfig({ testTimeout: 600_000 });
const T0 = Date.parse('2026-12-07T07:00:00Z');
const SEEDS = process.env.SIM_ONLY ? [Number(process.env.SIM_ONLY)] : Array.from({ length: Number(process.env.SIM_SEEDS ?? 2) }, (_, i) => i + 1);

let sim: Sim;
afterEach(() => { sim?.uninstall(); });

interface Scenario { devices: number; bad: boolean; kills: boolean; skew: boolean }

async function run(seed: number, sc: Scenario): Promise<{ o: Oracle; trail: string[] }> {
  sim = new Sim(seed, T0);
  sim.install();
  const names = ['apk', 'pwa', 'pc'].slice(0, sc.devices);
  const skews = sc.skew ? [0, 7 * 60_000, -4 * 60_000] : [0, 0, 0];
  const o = newOracle();
  for (const [i, n] of names.entries()) {
    const d = await sim.addDevice(n, skews[i]);
    if (i > 0) continue;
    await onboard(sim, d);
    // One entry in every node first: a node the cloud never had is the known deferred case
    // (a first entry whose push died with the app waits for the next edit).
    for (const op of ['kcal', 'weight', 'target', 'aeroAdd', 'theme'] as const) { await doOp(sim, d, op, o); await sim.advance(1500); }
    await sim.advance(15_000);
  }
  await sim.advance(60_000);
  if (sc.bad) sim.net = BAD_NET;
  const trail: string[] = [];
  for (let i = 0; i < 40; i++) {
    const d = sim.devices[Math.floor(sim.rand() * sim.devices.length)]!;
    const x = sim.rand();
    let what: string;
    if (sc.bad && x < 0.1) { what = 'net'; await sim.setOnline(d, !d.online); }
    else if (sc.bad && x < 0.2) { what = 'visible'; await sim.setVisible(d, !d.visible); }
    else if (sc.kills && x < 0.28) { what = 'kill'; await sim.restart(d); }
    else { const op = ALL_OPS[Math.floor(sim.rand() * ALL_OPS.length)]!; what = op; await doOp(sim, d, op, o); }
    trail.push(`${sim.now - T0} ${d.id} ${what}`);
    await sim.advance(1000 + sim.rand() * (sim.rand() < 0.5 ? 8000 : 120_000));
  }
  sim.net = CLEAN_NET;
  for (const d of sim.devices) { await sim.setOnline(d, true); await sim.setVisible(d, true); }
  await sim.advance(600_000);
  return { o, trail };
}

const SCENARIOS: Array<[string, Scenario]> = [
  ['two devices, clean network', { devices: 2, bad: false, kills: false, skew: false }],
  ['two devices, lost and late answers, offline spells', { devices: 2, bad: true, kills: false, skew: false }],
  ['two devices, bad network and app kills', { devices: 2, bad: true, kills: true, skew: false }],
  ['three devices, bad network and app kills', { devices: 3, bad: true, kills: true, skew: false }],
];

describe('sync simulator', () => {
  for (const [name, sc] of SCENARIOS) {
    it(`${name}: nothing lost, doubled, resurrected or reverted; all agree; then silence`, async () => {
      for (const seed of SEEDS) {
        const { o, trail } = await run(seed, sc);
        const ctx = `seed ${seed}\n${trail.join('\n')}`;
        expect(await check(sim, o), ctx).toEqual([]);
        expect(sim.server.rejected, ctx).toEqual([]);
        const sent = sim.server.patches.length;
        await sim.advance(600_000);
        expect(sim.server.patches.slice(sent).map((p) => `${p.device} ${p.path}`), ctx).toEqual([]);
        sim.uninstall();
      }
    });
  }

  it('clocks minutes apart: the devices still agree, keep every session and fall silent', async () => {
    for (const seed of SEEDS) {
      const { o, trail } = await run(seed, { devices: 3, bad: true, kills: true, skew: true });
      const ctx = `seed ${seed}\n${trail.join('\n')}`;
      const bad = await check(sim, o);
      // Which edit of a field is "newest" is the clocks' word here; agreement and data are not.
      expect(bad.filter((b) => b.startsWith('diverged') || /^wrong (aerobic) /.test(b)), ctx).toEqual([]);
      const sent = sim.server.patches.length;
      await sim.advance(600_000);
      expect(sim.server.patches.length - sent, ctx).toBe(0);
      sim.uninstall();
    }
  });
});
