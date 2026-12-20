// Sync review 12-20: on a new phone (or after signing in again) whose first read failed, the
// first write replaced the whole cloud node: one weigh-in left in place of the whole history.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cloud = (path: string) => sim.server.get(`users/uid-sim/${path}`) as any;
const weigh = (d: Device, date: string) => sim.on(d, (m) => m.p.getState().addWeightEntry({ kg: 80, date }));
const train = (d: Device) => sim.on(d, (m) => {
  const ts = Date.now();
  m.w.getState().finishSession({ title: 'S', meta: '', sets: 1, volumeKg: 400, durationMin: 5, ts, rating: 'normala',
    exercises: [{ exerciseId: 'a', exerciseName: 'A', engineName: 'Leg Press', totalVolume: 400, peakOneRM: 60, sets: [{ kg: 50, reps: 8, rating: 'potrivit', timestamp: ts - 1000 }] }] });
});

describe('the first write waits for the first read', () => {
  for (const node of ['wv2/progres', 'wv2/workout', '']) {
    it(`${node || 'the flat document'} could not be read on the new phone: the history in the cloud stays`, async () => {
      sim = new Sim(1, Date.parse('2026-12-07T07:00:00Z'));
      sim.install();
      const old = await sim.addDevice('old');
      await onboard(sim, old);
      for (let i = 1; i <= 4; i++) { await train(old); await weigh(old, `2026-12-0${i}`); await sim.advance(60_000); }
      old.online = false; // nobody else puts the history back

      sim.failGet = (dev, path) => dev.id === 'new' && path === `users/uid-sim${node && `/${node}`}`;
      const fresh = await sim.addDevice('new');
      await sim.advance(5000);
      await train(fresh);
      await weigh(fresh, '2026-12-07');
      await sim.setVisible(fresh, false);
      await sim.setVisible(fresh, true);
      await sim.advance(60_000);
      expect([cloud('wv2/progres/data/weightLog').length, cloud('wv2/workout/data/sessionsHistory').length, cloud('logs').length])
        .toEqual(node === 'wv2/progres' ? [4, 5, 5] : node === 'wv2/workout' ? [5, 4, 5] : [5, 5, 4]);

      sim.failGet = () => false;
      await sim.advance(120_000);
      expect([cloud('wv2/progres/data/weightLog').length, cloud('wv2/workout/data/sessionsHistory').length, cloud('logs').length]).toEqual([5, 5, 5]);
    });
  }
});
