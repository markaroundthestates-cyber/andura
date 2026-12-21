// The gym with no signal, replayed every run (the random simulator only meets it by
// chance): the phone logs a whole session offline, the app is killed while still
// offline, comes back offline, logs more, and only then finds the network — with a
// second device editing meanwhile. Nothing may be lost, doubled, resurrected or
// reverted, both devices agree, and the sync then falls silent.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, CLEAN_NET } from './sim';
import { doOp, newOracle, check, onboard } from './ops';

vi.setConfig({ testTimeout: 300_000 });
const T0 = Date.parse('2026-12-21T16:00:00Z');

let sim: Sim;
afterEach(() => { sim?.uninstall(); });

describe('gym with no signal', () => {
  it('a session logged offline, a kill while offline, then the network: all of it lands once', async () => {
    sim = new Sim(1221, T0);
    sim.install();
    const o = newOracle();
    const apk = await sim.addDevice('apk');
    await onboard(sim, apk);
    for (const op of ['kcal', 'weight', 'target', 'aeroAdd', 'theme'] as const) { await doOp(sim, apk, op, o); await sim.advance(1500); }
    const pwa = await sim.addDevice('pwa');
    await sim.advance(60_000);

    await sim.setOnline(apk, false);
    for (let i = 0; i < 3; i++) { await doOp(sim, apk, 'log', o); await sim.advance(90_000); }
    await doOp(sim, apk, 'edit', o);
    await doOp(sim, apk, 'readiness', o);
    await sim.advance(30_000);
    await sim.restart(apk); // killed in the locker room, still no signal
    await sim.advance(20_000);
    await doOp(sim, apk, 'log', o);
    await sim.advance(45_000);
    await doOp(sim, pwa, 'kcal', o); // home device keeps living meanwhile
    await sim.advance(5_000);
    await doOp(sim, pwa, 'log', o);
    await sim.advance(120_000);

    sim.net = CLEAN_NET;
    await sim.setOnline(apk, true);
    await sim.advance(600_000);

    expect(await check(sim, o)).toEqual([]);
    expect(sim.server.rejected).toEqual([]);
    const sent = sim.server.patches.length;
    await sim.advance(600_000);
    expect(sim.server.patches.slice(sent).map((p) => `${p.device} ${p.path}`)).toEqual([]);
  });
});
